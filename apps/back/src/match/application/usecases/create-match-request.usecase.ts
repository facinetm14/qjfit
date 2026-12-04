import { randomUUID } from "node:crypto";
import { matchesSearchCriteria, type MatchCriteria } from "../../domain/match-criteria.js";
import { inject, injectable } from "inversify";
import type { RateLimiterPort } from "@rate-limiting/application/ports/rate-limiter.port.js";
import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import type { MatchTicketStorePort } from "../ports/match-ticket-store.port.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import { validateCvUpload } from "@cv/domain/validate-cv-upload.js";
import { extractCvContext } from "@cv/domain/extract-cv-context.js";
import { assertCvHasTitleSignal } from "@cv/domain/assert-cv-title-signal.js";
import { buildAnonymizedMarkdownCv } from "@cv/domain/convert-cv-to-markdown.js";
import type { CvContext } from "@cv/domain/cv-context.entity.js";
import { MatchRateLimitExceededError } from "@rate-limiting/domain/errors/match-rate-limit-exceeded.error.js";
import type { ScoreMatchCandidatesPort } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import { buildQuerySignature } from "@fetch-runs/domain/query-signature.js";
import type { EnsureFreshJobPoolForSignaturePort } from "@fetch-runs/application/usecases/ensure-fresh-job-pool-for-signature.usecase.js";
import type { FetchSourceQuery } from "@fetch-runs/application/ports/fetch-source.port.js";
import { PORT_TYPES } from "@shared/application/tokens.js";

export interface CreateMatchRequestInput {
  readonly cvFile: CvFile;
  readonly ip: string;
  readonly now: Date;
  readonly criteria?: MatchCriteria;
}

export interface CreateMatchRequestOutput {
  readonly ticketId: string;
  readonly remaining: number;
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "Unknown error";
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
    validateCvUpload({
      mimeType: input.cvFile.mimeType,
      sizeBytes: input.cvFile.buffer.length,
    });

    const decision = await this.rateLimiter.consume(input.ip, input.now);
    if (!decision.allowed) {
      throw new MatchRateLimitExceededError(decision.resetAt);
    }

    const text = await this.cvTextExtractor.extract(input.cvFile);
    const detected = extractCvContext(text);
    const criteria = input.criteria ?? {};
    const cvContext: CvContext = {
      ...detected,
      targetRole: criteria.targetRole ?? detected.targetRole,
      salaryFloor: criteria.minimumSalary ?? detected.salaryFloor,
    };
    assertCvHasTitleSignal(cvContext);
    const cvMarkdown = buildAnonymizedMarkdownCv(text);
    const scopedLocation = criteria.remotePolicy === "Full" ? null : cvContext.location;
    const querySignature = buildQuerySignature({ ...cvContext, location: scopedLocation });
    const fetchSourceQuery: FetchSourceQuery = {
      targetRole: cvContext.targetRole,
      location: scopedLocation,
      contractTypes: cvContext.contractTypes,
    };

    const ticketId = randomUUID();
    await this.matchTicketStore.createPending(ticketId, input.now);

    queueMicrotask(() => {
      this.runMatchPipeline(
        ticketId,
        cvContext,
        cvMarkdown,
        querySignature,
        fetchSourceQuery,
        input.now,
        criteria,
      ).catch((error) => {
        this.logger.error({ ticketId, err: error }, "Match pipeline failed");
      });
    });

    return { ticketId, remaining: decision.remaining };
  }

  private async runMatchPipeline(
    ticketId: string,
    cvContext: CvContext,
    cvMarkdown: string,
    querySignature: string,
    query: FetchSourceQuery,
    now: Date,
    criteria: MatchCriteria,
  ): Promise<void> {
    try {
      await this.ensureFreshJobPoolForSignature.execute({ querySignature, now, query });
      const jobs = await this.jobsRepository.findMany();
      const results = await this.scoreMatchCandidatesUseCase.execute({
        cvContext,
        cvMarkdown,
        jobs: jobs.filter((job) => matchesSearchCriteria(job, criteria, now)),
        now,
        ...(criteria.targetRole || criteria.minimumSalary !== undefined
          ? { preferences: { targetRole: criteria.targetRole, minimumSalary: criteria.minimumSalary } }
          : {}),
      });
      await this.matchTicketStore.markCompleted(ticketId, results);
    } catch (error) {
      await this.matchTicketStore.markFailed(ticketId, toErrorMessage(error));
      throw error;
    }
  }
}
