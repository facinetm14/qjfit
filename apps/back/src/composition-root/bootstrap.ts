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

  const app = createApp(logger, {
    scoringAvailability: container.get<ScoringAvailabilityReader>(TYPES.ScoringCapacity),
    scoringAvailabilityPolicy: {
      enforced: scoringCapacityIsEnforced(config),
      ipQuotaEnabled: scoringIpQuotaIsEnabled(config),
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
