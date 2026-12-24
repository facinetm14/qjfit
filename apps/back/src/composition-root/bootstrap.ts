import type { OfferAvailabilityReader } from "@jobs/application/ports/offer-availability-reader.port.js";
import { createHash } from "node:crypto";
import { createApp } from "./app.js";
import { scoringCapacityIsEnforced, scoringIpQuotaIsEnabled } from "./config.js";
import {
  createSchedulerFromEnv,
  type CreateSchedulerFromEnvDeps,
} from "./create-scheduler-from-env.js";
import { TYPES } from "./container/types.js";
import type { ScoringAvailabilityReader } from "@scoring/application/ports/scoring-availability.port.js";
import type { CreateMatchRequestUseCase } from "@match/application/usecases/create-match-request.usecase.js";
import type { GetMatchTicketUseCase } from "@match/application/usecases/get-match-ticket.usecase.js";
import type { PreviewCvTextUseCase } from "@cv/application/usecases/preview-cv-text.usecase.js";
import type { CvUploadRateLimiterPort } from "@rate-limiting/application/ports/cv-upload-rate-limiter.port.js";

// ADR 0021 §1: the job pool refresh is no longer fired on a fixed interval —
// it's triggered per query signature from inside a match request instead
// (EnsureFreshJobPoolForSignatureUseCase). `FetchRunScheduler` stays wired
// only for the manual `yarn run-jobs` ops trigger (see run-jobs.ts).
export function bootstrap(deps: CreateSchedulerFromEnvDeps = {}): void {
  const boot = createSchedulerFromEnv(deps);
  if (!boot) {
    process.exit(1);
    return;
  }
  const { config, logger, container } = boot;

  // Bump this contract revision when the prompt, scoring, redaction or rules
  // change. Router aliases that choose a different model per call cannot reuse scores.
  const rankingRevision = ["openrouter/free", "openrouter/auto"].includes(config.OPENROUTER_MODEL)
    ? undefined
    : createHash("sha256").update(JSON.stringify([
      "qjfit-ranking-contract-3", config.OPENROUTER_MODEL, config.OPENROUTER_BASE_URL,
      config.SCORING_CANDIDATE_LIMIT, config.SCORING_DECAY_DAYS, config.ROLE_SIMILARITY_THRESHOLD,
      config.SCORING_BATCH_SIZE, config.SCORING_SINGLE_BATCH,
    ])).digest("hex");
  const app = createApp(logger, {
    offerAvailability: container.get<OfferAvailabilityReader>(TYPES.JobsRepository),
    ...(rankingRevision ? { rankingRevision } : {}),
    scoringAvailability: container.get<ScoringAvailabilityReader>(TYPES.ScoringCapacity),
    scoringAvailabilityPolicy: {
      enforced: scoringCapacityIsEnforced(config),
      ipQuotaEnabled: scoringIpQuotaIsEnabled(config),
      jobSourcesConfigured: container.isBound(TYPES.FetchSource),
    },
    createMatchRequestUseCase: container.get<CreateMatchRequestUseCase>(
      TYPES.CreateMatchRequestUseCase,
    ),
    previewCvTextUseCase: container.get<PreviewCvTextUseCase>(
      TYPES.PreviewCvTextUseCase,
    ),
    cvUploadRateLimiter: container.get<CvUploadRateLimiterPort>(
      TYPES.CvUploadRateLimiter,
    ),
    getMatchTicketUseCase: container.get<GetMatchTicketUseCase>(
      TYPES.GetMatchTicketUseCase,
    ),
  });
  app.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, "API listening");
  });
}
