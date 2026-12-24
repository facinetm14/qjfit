import express from 'express';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import type { CreateMatchRequestUseCase } from '@match/application/usecases/create-match-request.usecase.js';
import type { GetMatchTicketUseCase } from '@match/application/usecases/get-match-ticket.usecase.js';
import type { PreviewCvTextUseCase } from '@cv/application/usecases/preview-cv-text.usecase.js';
import type { CvUploadRateLimiterPort } from '@rate-limiting/application/ports/cv-upload-rate-limiter.port.js';
import { createMatchRouter } from '@match/infrastructure/adapters/input/rest/match.controller.js';
import type { ScoringAvailabilityReader } from '@scoring/application/ports/scoring-availability.port.js';
import { createScoringAvailabilityRouter, type ScoringAvailabilityPolicy } from '@scoring/infrastructure/adapters/input/rest/scoring-availability.controller.js';

import type { OfferAvailabilityReader } from '@jobs/application/ports/offer-availability-reader.port.js';
import { createOfferAvailabilityRouter } from '@jobs/infrastructure/adapters/input/rest/offer-availability.controller.js';

export interface AppDependencies {
  readonly offerAvailability?: OfferAvailabilityReader;
  readonly rankingRevision?: string;
  readonly scoringAvailability?: ScoringAvailabilityReader;
  readonly scoringAvailabilityPolicy?: ScoringAvailabilityPolicy;
  readonly createMatchRequestUseCase: CreateMatchRequestUseCase;
  readonly previewCvTextUseCase: PreviewCvTextUseCase;
  readonly cvUploadRateLimiter: CvUploadRateLimiterPort;
  readonly getMatchTicketUseCase: GetMatchTicketUseCase;
}

export function createApp(logger: Logger, deps: AppDependencies) {
  const app = express();

  // Trust exactly one hop (Caddy locally, Traefik in production) so req.ip
  // reflects the client IP from X-Forwarded-For's trusted entry only — a
  // client-supplied header can never spoof the rate limiter this way.
  app.set('trust proxy', 1);

  app.use('/api/jobs/availability', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json());
  app.use(pinoHttp({
    logger,
    serializers: {
      req(req: { url?: string; headers?: Record<string, unknown> }) {
        const headers = { ...req.headers };
        delete headers['idempotency-key'];
        // Ticket IDs grant access to results and must not enter request logs.
        const url = req.url?.replace(/(\/api\/match\/)[0-9a-f-]{36}(?=\?|$)/i, '$1[redacted]');
        return { ...req, url, headers };
      },
    },
  }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  if (deps.scoringAvailability) {
    app.use('/api/scoring/availability', createScoringAvailabilityRouter(deps.scoringAvailability, deps.scoringAvailabilityPolicy));
  }
  if (deps.offerAvailability) {
    app.use('/api/jobs/availability', createOfferAvailabilityRouter(deps.offerAvailability));
  }
  if (deps.scoringAvailabilityPolicy?.jobSourcesConfigured === false) {
    app.post('/api/match/preview', (_req, res) => res.status(503).json({ error: "Aucune source d’offres disponible actuellement." }));
    app.post('/api/match', (_req, res) => res.status(503).json({ error: "Aucune source d’offres disponible actuellement." }));
  }
  app.use('/api/match', createMatchRouter(deps));

  return app;
}
