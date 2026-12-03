import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import type { CreateMatchRequestUseCase } from "../../../../application/usecases/create-match-request.usecase.js";
import type { GetMatchTicketUseCase } from "../../../../application/usecases/get-match-ticket.usecase.js";
import type { PreviewCvTextUseCase } from "@cv/application/usecases/preview-cv-text.usecase.js";
import type { PreviewRateLimiterPort } from "@rate-limiting/application/ports/preview-rate-limiter.port.js";
import { PreviewRateLimitExceededError } from "@rate-limiting/domain/errors/preview-rate-limit-exceeded.error.js";
import { EmptyCvTextError } from "@cv/domain/errors/empty-cv-text.error.js";
import {
  CV_MAX_FILE_SIZE_BYTES,
  isCvMimeType,
} from "@cv/domain/cv-upload.entity.js";
import { UnsupportedCvFileTypeError } from "@cv/domain/errors/unsupported-cv-file-type.error.js";
import { CvFileTooLargeError } from "@cv/domain/errors/cv-file-too-large.error.js";
import { CvTitleSignalMissingError } from "@cv/domain/errors/cv-title-signal-missing.error.js";
import { MatchRateLimitExceededError } from "@rate-limiting/domain/errors/match-rate-limit-exceeded.error.js";

export interface MatchControllerDependencies {
  readonly createMatchRequestUseCase: CreateMatchRequestUseCase;
  readonly previewCvTextUseCase: PreviewCvTextUseCase;
  readonly previewRateLimiter: PreviewRateLimiterPort;
  readonly getMatchTicketUseCase: GetMatchTicketUseCase;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CV_MAX_FILE_SIZE_BYTES, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (!isCvMimeType(file.mimetype)) {
      callback(new UnsupportedCvFileTypeError(file.mimetype));
      return;
    }
    callback(null, true);
  },
});

export function createMatchRouter(deps: MatchControllerDependencies): Router {
  const router = Router();

  router.post(
    "/preview",
    async (req: Request, _res: Response, next: NextFunction) => {
      try {
        // Throttle before multer parses the upload: this bounds the cost of
        // repeated PDF/DOCX extraction without touching the daily match quota.
        const decision = await deps.previewRateLimiter.consume(
          req.ip ?? "unknown",
          new Date(),
        );
        if (!decision.allowed) {
          throw new PreviewRateLimitExceededError(decision.resetAt);
        }
        next();
      } catch (error) {
        next(error);
      }
    },
    upload.single("cv"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: "A CV file is required." });
          return;
        }

        const { markdown } = await deps.previewCvTextUseCase.execute({
          cvFile: { buffer: req.file.buffer, mimeType: req.file.mimetype },
        });

        res.setHeader("Cache-Control", "no-store");
        res.status(200).json({ markdown });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/",
    upload.single("cv"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: "A CV file is required." });
          return;
        }

        const { ticketId, remaining } = await deps.createMatchRequestUseCase.execute({
          cvFile: { buffer: req.file.buffer, mimeType: req.file.mimetype },
          ip: req.ip ?? "unknown",
          now: new Date(),                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  
        });

        res.status(202).json({ ticketId, remaining });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const ticketId = req.params.id;
        if (!ticketId) {
          res.status(404).json({ error: "Match ticket not found." });
          return;
        }

        const ticket = await deps.getMatchTicketUseCase.execute(ticketId);
        if (!ticket) {
          res.status(404).json({ error: "Match ticket not found." });
          return;
        }
        res.status(200).json(ticket);
      } catch (error) {
        next(error);
      }
    },
  );

  router.use(matchErrorHandler);

  return router;
}

function matchErrorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (
    error instanceof UnsupportedCvFileTypeError ||
    error instanceof CvFileTooLargeError ||
    error instanceof CvTitleSignalMissingError ||
    error instanceof EmptyCvTextError
  ) {
    res.status(400).json({ error: error.message });
    return;
  }

  if (error instanceof PreviewRateLimitExceededError) {
    res.status(429).json({
      error: error.message,
      resetAt: error.resetAt.toISOString(),
    });
    return;
  }

  if (error instanceof MatchRateLimitExceededError) {
    res.status(429).json({
      error: error.message,
      resetAt: error.resetAt.toISOString(),
    });
    return;
  }

  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    res.status(400).json({
      error: `CV file exceeds the ${CV_MAX_FILE_SIZE_BYTES} byte limit.`,
    });
    return;
  }

  next(error);
}
