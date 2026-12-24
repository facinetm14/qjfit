import { createHash, randomUUID } from "node:crypto";
import { applyIncrementalMatch, type IncrementalMatch } from "../../domain/incremental-match.js";
import { matchesSearchCriteria, type MatchCriteria } from "../../domain/match-criteria.js";
import { inject, injectable } from "inversify";
import type {
  RateLimiterPort,
  RefundMatchAttempt,
} from "@rate-limiting/application/ports/rate-limiter.port.js";
import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import type { MatchTicketStorePort } from "../ports/match-ticket-store.port.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import { validateCvUpload } from "@cv/domain/validate-cv-upload.js";
import { CV_MAX_FILE_SIZE_BYTES } from "@cv/domain/cv-upload.entity.js";
import { CvFileTooLargeError } from "@cv/domain/errors/cv-file-too-large.error.js";
import { EmptyCvTextError } from "@cv/domain/errors/empty-cv-text.error.js";
import { extractCvContext } from "@cv/domain/extract-cv-context.js";
import { evaluateCvRoleExperience } from "@cv/domain/extract-role-experience.js";
import { assertCvHasTitleSignal } from "@cv/domain/assert-cv-title-signal.js";
import {
  buildAnonymizedMarkdownCv,
  stripCvContactDetails,
} from "@cv/domain/convert-cv-to-markdown.js";
import type { CvContext } from "@cv/domain/cv-context.entity.js";
import { MatchRateLimitExceededError } from "@rate-limiting/domain/errors/match-rate-limit-exceeded.error.js";
import type {
  ScoreMatchCandidatesOutput,
  ScoreMatchCandidatesPort,
} from "@scoring/application/usecases/score-match-candidates.usecase.js";
import { buildQuerySignature } from "@fetch-runs/domain/query-signature.js";
import type { EnsureFreshJobPoolForSignaturePort } from "@fetch-runs/application/usecases/ensure-fresh-job-pool-for-signature.usecase.js";
import { PORT_TYPES } from "@shared/application/tokens.js";

export type CreateMatchRequestInput = {
  readonly ip: string;
  readonly now: Date;
  readonly criteria?: MatchCriteria;
  readonly requestId?: string;
  readonly incremental?: IncrementalMatch;
  readonly rankingRevision?: string;
} & (
  | { readonly cvFile: CvFile; readonly cvMarkdown?: never }
  | { readonly cvMarkdown: string; readonly cvFile?: never; readonly restoreReviewedLineEndings?: true }
);

export interface CreateMatchRequestOutput {
  readonly ticketId: string;
  readonly remaining?: number;
}

export class MatchRequestConflictError extends Error {
  constructor() {
    super("This request identifier has already been used for a different submission.");
  }
}

function matchFingerprint(input: CreateMatchRequestInput, requestId: string): string {
  const criteria = input.criteria;
  return createHash("sha256")
    .update(JSON.stringify([
      requestId, input.cvFile?.mimeType ?? "text",
      criteria?.targetRole ?? null, criteria?.publishedWithinHours ?? null,
      criteria?.remotePolicy ?? null, criteria?.minimumSalary ?? null,
      input.incremental ?? null,
    ]))
    .update(input.cvFile?.buffer ?? input.cvMarkdown ?? "")
    .digest("hex");
}

@injectable()
export class CreateMatchRequestUseCase {
  constructor(
    @inject(PORT_TYPES.RateLimiter)
    private readonly rateLimiter: RateLimiterPort,
    @inject(PORT_TYPES.CvTextExtractor)
    private readonly cvTextExtractor: CvTextExtractorPort,
    @inject(PORT_TYPES.MatchTicketStore)
    private readonly matchTicketStore: MatchTicketStorePort,
    @inject(PORT_TYPES.JobsRepository)
    private readonly jobsRepository: JobsRepositoryPort,
    @inject(PORT_TYPES.EnsureFreshJobPoolForSignatureUseCase)
    private readonly ensureFreshJobPoolForSignature: EnsureFreshJobPoolForSignaturePort,
    @inject(PORT_TYPES.ScoreMatchCandidatesUseCase)
    private readonly scoreMatchCandidatesUseCase: ScoreMatchCandidatesPort,
    @inject(PORT_TYPES.Logger)
    private readonly logger: LoggerPort,
  ) {}

  async execute(
    input: CreateMatchRequestInput,
  ): Promise<CreateMatchRequestOutput> {
    if (input.cvFile) {
      validateCvUpload({
        mimeType: input.cvFile.mimeType,
        sizeBytes: input.cvFile.buffer.length,
      });
    } else {
      const sizeBytes = Buffer.byteLength(input.cvMarkdown);
      if (sizeBytes > CV_MAX_FILE_SIZE_BYTES) {
        throw new CvFileTooLargeError(sizeBytes, CV_MAX_FILE_SIZE_BYTES);
      }
      if (!input.cvMarkdown.trim()) {
        throw new EmptyCvTextError();
      }
    }

    const ticketId = randomUUID();
    const fingerprint = input.requestId ? matchFingerprint(input, input.requestId) : undefined;
    if (input.requestId && fingerprint) {
      // Claim before charging. A replay returns the opaque server ticket only for the same payload.
      const claim = await this.matchTicketStore.claimRequest(input.requestId, ticketId, fingerprint, input.now);
      if (claim.kind === "conflict") throw new MatchRequestConflictError();
      if (claim.kind === "replay") return { ticketId: claim.ticketId };
    }

    let refund: RefundMatchAttempt | undefined;
    try {
      const decision = await this.rateLimiter.reserve(input.ip, input.now);
      if (!decision.allowed) {
        throw new MatchRateLimitExceededError(decision.resetAt);
      }
      refund = decision.refund;
      await this.startMatch(ticketId, input, refund);
      return { ticketId, ...(decision.remaining === undefined ? {} : { remaining: decision.remaining }) };
    } catch (error) {
      if (refund) await this.refundAttempt(refund);
      if (input.requestId && fingerprint) {
        try {
          await this.matchTicketStore.discardClaim(input.requestId, ticketId, fingerprint, input.now);
        } catch {
          this.logger.error({}, "Could not release a pending match claim");
        }
      }
      throw error;
    }
  }

  private async startMatch(
    ticketId: string,
    input: CreateMatchRequestInput,
    refund: RefundMatchAttempt,
  ): Promise<void> {
    // Browser FormData rewrites textarea LF to CRLF on the wire. Restore the
    // displayed text for matching, but keep the raw payload for idempotent replays.
    const text = input.cvFile
      ? await this.cvTextExtractor.extract(input.cvFile)
      : input.restoreReviewedLineEndings ? input.cvMarkdown.replace(/\r\n?/g, "\n") : input.cvMarkdown;
    const detected = extractCvContext(text);
    const criteria = input.criteria ?? {};
    const cvContext: CvContext = { ...detected, targetRole: criteria.targetRole ?? detected.targetRole, salaryFloor: criteria.minimumSalary ?? detected.salaryFloor };
    assertCvHasTitleSignal(cvContext);
    const cvMarkdown = input.cvFile
      ? buildAnonymizedMarkdownCv(text)
      : stripCvContactDetails(text);
    const documentedExperience = evaluateCvRoleExperience(cvMarkdown, cvContext.targetRole, input.now);
    const signatureCvContext = {
      ...cvContext,
      seniority: documentedExperience.directMonths === null
        ? null
        : { minYears: documentedExperience.directMonths / 12, maxYears: null },
    };
    if (!input.requestId) await this.matchTicketStore.createPending(ticketId, input.now);

    queueMicrotask(() => {
      this.runMatchPipeline(ticketId, signatureCvContext, cvMarkdown, input.now, refund, criteria, input.incremental, input.rankingRevision).catch(() => {
        this.logger.error({ code: "match_pipeline_failed" }, "Match pipeline failed");
      });
    });
  }

  private async runMatchPipeline(
    ticketId: string,
    cvContext: CvContext & { targetRole: string },
    cvMarkdown: string,
    now: Date,
    refund: RefundMatchAttempt,
    criteria: MatchCriteria,
    incremental: IncrementalMatch | undefined,
    rankingRevision: string | undefined,
  ): Promise<void> {
    const scopedLocation = criteria.remotePolicy === "Full" ? null : cvContext.location;
    let scoring: ScoreMatchCandidatesOutput;
    let mode: "full" | "new-only" = "full";
    let skipped = 0;
    try {
      await this.ensureFreshJobPoolForSignature.execute({
        querySignature: `sources-v2:${buildQuerySignature({ ...cvContext, location: scopedLocation })}`,
        now,
        query: {
          targetRole: cvContext.targetRole,
          location: scopedLocation,
          contractTypes: cvContext.contractTypes,
        },
      });
      const jobs = await this.jobsRepository.findMany();
      const eligible = jobs.filter((job) => matchesSearchCriteria(job, criteria, now, cvContext.location));
      const plan = applyIncrementalMatch(eligible, incremental, rankingRevision);
      mode = plan.mode;
      skipped = plan.skipped;
      // Explicit full remote uses the advertised residence rule above rather
      // than the downstream geographic gate on the offer's office address.
      scoring = plan.mode === "new-only" && plan.jobs.length === 0
        ? { results: [], report: { eligible: 0, sent: 0, evaluated: 0 } }
        : await this.scoreMatchCandidatesUseCase.execute({
          cvContext: { ...cvContext, location: scopedLocation },
          cvMarkdown,
          jobs: plan.jobs,
          now,
          ...(criteria.targetRole || criteria.minimumSalary !== undefined
            ? { preferences: { targetRole: criteria.targetRole, minimumSalary: criteria.minimumSalary } }
            : {}),
        });
    } catch (error) {
      const remaining = await this.refundAttempt(refund);
      await this.matchTicketStore.markFailed(ticketId, "Match processing failed. Please try again.", remaining);
      throw error;
    }

    const { results, report, skillEvidenceByJob } = scoring;
    const { sent, evaluated } = report;
    const remaining = evaluated === 0 ? await this.refundAttempt(refund) : undefined;
    if ((sent > 0 || scoring.capacityBlocked) && evaluated === 0) {
      await this.matchTicketStore.markFailed(
        ticketId,
        "The scoring provider is unavailable. Please try again.",
        remaining,
      );
      return;
    }
    const completedReport = {
      ...report,
      ...(criteria.minimumSalary === undefined ? {} : { appliedMinimumSalary: criteria.minimumSalary }),
      ...(rankingRevision ? { rankingRevision, analysisMode: mode, alreadyEvaluated: skipped } : {}),
    };
    await this.matchTicketStore.markCompleted(
      ticketId,
      { results, report: completedReport },
      remaining,
      skillEvidenceByJob,
    );
  }

  private async refundAttempt(
    refund: RefundMatchAttempt,
  ): Promise<number | undefined> {
    try {
      return await refund(new Date());
    } catch {
      this.logger.error({ code: "match_refund_failed" }, "Could not return the match attempt");
      return undefined;
    }
  }
}
