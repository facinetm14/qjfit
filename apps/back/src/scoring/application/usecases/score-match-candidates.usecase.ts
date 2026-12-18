import { hasVerifiedSkillMention } from "./verify-skill-evidence.js";
import { applyQualificationScoring } from "./apply-qualification-scoring.js";
import { buildJobDescriptionContext } from "../../domain/job-description-context.js";
import { assessExperience, OFFER_LEVEL_UNSPECIFIED } from "../../domain/assess-role-experience.js";
import { evaluateCvRoleExperience } from "@cv/domain/extract-role-experience.js";
import { explicitJobMinimumExperienceMonths } from "@jobs/domain/job-minimum-experience.js";
import { randomUUID } from "node:crypto";
import { inject, injectable, optional } from "inversify";
import { ScoringProviderOverloadedError, type ScoringPreferences, type ScoringProviderPort } from "../ports/scoring-provider.port.js";
import type { ScoringCapacityPort } from "../ports/scoring-availability.port.js";
import type { EmbeddingProviderPort } from "../ports/embedding-provider.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import type { CvContext } from "@cv/domain/cv-context.entity.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { MatchScoringResult, ScoredJob } from "../../domain/scored-job.entity.js";
import type { SkillEvidence } from "../../domain/score.entity.js";
import { filterRelevantJobs } from "../../domain/relevance-filter.js";
import { selectRecentCandidates } from "../../domain/recency-tiebreak.js";
import { computeRankingScore, daysSince } from "../../domain/ranking.js";
import { mapWithConcurrency } from "./map-with-concurrency.js";
import { chunk } from "./chunk.js";
import { buildCvPassageRedactor } from "./redact-cv-passages.js";
import { parseScoreResult } from "./validate-score-result.js";
import { PORT_TYPES } from "@shared/application/tokens.js";

// PRD §3.4: max 5 concurrent LLM calls per match request — applies across
// scoring batches (issue #16), not individual jobs.
const MAX_CONCURRENT_SCORING_CALLS = 5;

export interface ScoreMatchCandidatesInput {
  readonly cvContext: CvContext;
  readonly cvMarkdown: string;
  readonly jobs: readonly Job[];
  readonly now: Date;
  readonly preferences?: ScoringPreferences;
}

export interface ScoreMatchCandidatesOptions {
  readonly candidateLimit: number;
  readonly decayDays: number;
  readonly roleSimilarityThreshold: number;
  readonly batchSize: number;
  readonly enforceCapacity?: boolean;
}

export interface ScoreMatchCandidatesOutput extends MatchScoringResult {
  readonly capacityBlocked?: true;
  readonly skillEvidenceByJob?: ReadonlyMap<string, readonly SkillEvidence[]>;
}

export interface ScoreMatchCandidatesPort {
  execute(input: ScoreMatchCandidatesInput): Promise<ScoreMatchCandidatesOutput>;
}

@injectable()
export class ScoreMatchCandidatesUseCase implements ScoreMatchCandidatesPort {
  constructor(
    @inject(PORT_TYPES.ScoringProvider)
    private readonly scoringProvider: ScoringProviderPort,
    @inject(PORT_TYPES.EmbeddingProvider)
    private readonly embeddingProvider: EmbeddingProviderPort,
    @inject(PORT_TYPES.Logger)
    private readonly logger: LoggerPort,
    @inject(PORT_TYPES.ScoreMatchCandidatesOptions)
    private readonly options: ScoreMatchCandidatesOptions,
    @inject(PORT_TYPES.ScoringCapacity) @optional()
    private readonly capacity?: ScoringCapacityPort,
  ) {}

  async execute(input: ScoreMatchCandidatesInput): Promise<ScoreMatchCandidatesOutput> {
    const relevant = await filterRelevantJobs(
      input.cvContext,
      input.jobs,
      this.embeddingProvider,
      this.options.roleSimilarityThreshold,
    );
    const candidates = selectRecentCandidates(relevant, this.options.candidateLimit);
    const batches = chunk(candidates, this.options.batchSize);

    const target = input.preferences?.targetRole ?? input.cvContext.targetRole;
    const experience = evaluateCvRoleExperience(input.cvMarkdown, target, input.now);
    const hasExperienceEvidence = experience.directMonths !== null || experience.adjacentMonths !== null ||
      experience.hasPersonalProjectEvidence;
    const providerPreferences: ScoringPreferences | undefined = hasExperienceEvidence
      ? { ...input.preferences, targetRole: target ?? undefined, documentedExperience: experience }
      : input.preferences;
    const capacity = this.options.enforceCapacity ? this.capacity : undefined;
    let capacityBlocked = false;
    let sent = 0;
    const entries = await mapWithConcurrency(
      batches,
      MAX_CONCURRENT_SCORING_CALLS,
      async (batch): Promise<{ readonly scores: readonly unknown[]; readonly probeId?: string }> => {
        let probeId: string | undefined;
        if (this.options.enforceCapacity) {
          const admission = await capacity?.acquire({ requestId: randomUUID(), hasOffers: true }).catch(() => undefined);
          if (!admission?.allowed) {
            capacityBlocked = true;
            return { scores: [] };
          }
          probeId = admission.probeId;
        }
        sent += batch.length;
        try {
          const scores = await (providerPreferences
            ? this.scoringProvider.scoreBatch(input.cvMarkdown, batch, providerPreferences)
            : this.scoringProvider.scoreBatch(input.cvMarkdown, batch));
          return { scores, ...(probeId ? { probeId } : {}) };
        } catch (error) {
          if (capacity && error instanceof ScoringProviderOverloadedError) {
            await (probeId ? capacity.overload(error.retryAfter, probeId)
              : capacity.overload(error.retryAfter)).catch(() => false);
          } else if (capacity && probeId) {
            await capacity.finishProbe(probeId, 0).catch(() => false);
          }
          throw error;
        }
      },
    );

    const scoredJobs = new Map<string, ScoredJob>();
    const skillEvidenceByJob = new Map<string, readonly SkillEvidence[]>();
    const excerpts = new Set<string>();
    for (const entry of entries) {
      const jobIds = entry.item.map((job) => job.id);
      if (entry.result.status === "rejected") {
        this.logger.error(
          { code: "scoring_batch_failed", jobIds },
          "Scoring failed for a batch; dropping every job in it from the result set",
        );
        continue;
      }

      const jobsById = new Map(entry.item.map((job) => [job.id, job]));
      const accepted = new Map<string, NonNullable<ReturnType<typeof parseScoreResult>>>();
      for (const rawResult of entry.result.value.scores) {
        const scoreResult = parseScoreResult(rawResult);
        if (!scoreResult) {
          this.logger.error(
            { code: "malformed_score", jobIds },
            "Dropping a malformed score result from a batch response",
          );
          continue;
        }

        const job = jobsById.get(scoreResult.jobId);
        if (!job) {
          this.logger.error(
            { code: "score_job_mismatch", jobIds },
            "Dropping a score result whose jobId doesn't match any job in its batch",
          );
          continue;
        }

        if (!scoredJobs.has(job.id) && !accepted.has(job.id)) accepted.set(job.id, scoreResult);
      }

      if (capacity && entry.result.value.probeId) {
        const acceptedProbe = await capacity.finishProbe(entry.result.value.probeId, accepted.size).catch(() => false);
        if (!acceptedProbe) continue;
      }

      for (const [jobId, scoreResult] of accepted) {
        const job = jobsById.get(jobId)!;
        const skillEvidence = scoreResult.skillEvidence?.filter((evidence) =>
          hasVerifiedSkillMention(input.cvMarkdown, evidence),
        );
        const minimumExperience = explicitJobMinimumExperienceMonths(job.description);
        const experienceAssessment = assessExperience(experience, minimumExperience, scoreResult.score,
          scoreResult.adjacentExperienceBonus ?? 0);
        const experienceNotes = target ? [
          minimumExperience === null
            ? "Expérience demandée : " + OFFER_LEVEL_UNSPECIFIED + "."
            : `Expérience minimale annoncée : ${minimumExperience} mois.`,
          experience.directMonths !== null
            ? `Expérience professionnelle directe documentée : ${experience.directMonths} mois.`
            : minimumExperience !== null ? "Durée d’expérience directe non confirmée dans le CV." : null,
          experienceAssessment.adjacentBonus > 0
            ? `Expérience voisine documentée : +${experienceAssessment.adjacentBonus} points avant plafonnement.` : null,
          experience.hasPersonalProjectEvidence ? "Projet personnel valorisable sans ancienneté professionnelle." : null,
        ].filter((note): note is string => note !== null) : [];
        const seniorityFit = target
          ? experienceAssessment.requirementFit === "meets-minimum" ? "good"
            : experienceAssessment.requirementFit === "below-minimum" ? "under-qualified" : "unknown"
          : scoreResult.seniorityFit;
        const qualificationScoring = applyQualificationScoring({
          cvMarkdown: input.cvMarkdown,
          context: buildJobDescriptionContext(job.description),
          score: experienceAssessment.scoreBeforeRequirementCap,
          missingSkills: scoreResult.missingSkills,
          ...(scoreResult.knockoutGaps ? { knockoutGaps: scoreResult.knockoutGaps } : {}),
          ...(scoreResult.optionalQualifications ? { optionalQualifications: scoreResult.optionalQualifications } : {}),
          ...(skillEvidence?.length ? { verifiedSkills: skillEvidence } : {}),
        });
        const rankingScore = computeRankingScore(
          qualificationScoring.score,
          daysSince(job.fetchedAt, input.now),
          this.options.decayDays,
        );

        scoredJobs.set(job.id, {
          job,
          score: qualificationScoring.score,
          summary: [scoreResult.summary, ...experienceNotes].join(" "),
          matchReasons: scoreResult.matchReasons,
          missingSkills: qualificationScoring.missingSkills,
          seniorityFit,
          redFlags: scoreResult.redFlags,
          rankingScore,
        });

        scoreResult.declaredExcerpts?.forEach((excerpt) => excerpts.add(excerpt));
        if (skillEvidence?.length) {
          skillEvidenceByJob.set(job.id, skillEvidence);
        }
      }
    }

    // The provider can repeat evidence in explanations for any offer in the batch.
    const redact = buildCvPassageRedactor(input.cvMarkdown, excerpts);
    const redactList = (values: readonly string[]) =>
      values.flatMap((value) => {
        const redacted = redact(value);
        return redacted !== value && redacted.trim() === "…" ? [] : [redacted];
      });

    return {
      results: [...scoredJobs.values()].sort((a, b) =>
        b.rankingScore - a.rankingScore ||
        b.score - a.score ||
        Math.min(input.now.getTime(), b.job.fetchedAt.getTime()) - Math.min(input.now.getTime(), a.job.fetchedAt.getTime()) ||
        a.job.id.localeCompare(b.job.id)
      ).map((result) => ({
        ...result,
        summary: redact(result.summary),
        matchReasons: redactList(result.matchReasons),
        missingSkills: redactList(result.missingSkills),
        seniorityFit: redact(result.seniorityFit),
        redFlags: redactList(result.redFlags),
      })),
      report: { eligible: relevant.length, sent, evaluated: scoredJobs.size },
      ...(capacityBlocked ? { capacityBlocked: true as const } : {}),
      ...(skillEvidenceByJob.size ? { skillEvidenceByJob } : {}),
    };
  }
}
