import { Router, text, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { ZodError } from "zod";
import { parseIncrementalMatch } from "./parse-incremental-match.js";
import { parseSearchCriteria } from "../../../../domain/match-criteria.js";
import { MatchRequestConflictError, type CreateMatchRequestUseCase } from "../../../../application/usecases/create-match-request.usecase.js";
import type { GetMatchTicketUseCase } from "../../../../application/usecases/get-match-ticket.usecase.js";
import type { PreviewCvTextUseCase } from "@cv/application/usecases/preview-cv-text.usecase.js";
import type { CvUploadRateLimiterPort } from "@rate-limiting/application/ports/cv-upload-rate-limiter.port.js";
import { CvUploadRateLimitExceededError } from "@rate-limiting/domain/errors/cv-upload-rate-limit-exceeded.error.js";
import type { CvUploadPurpose } from "@rate-limiting/domain/rate-limit-policy.js";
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
  readonly rankingRevision?: string;
  readonly createMatchRequestUseCase: CreateMatchRequestUseCase;
  readonly previewCvTextUseCase: PreviewCvTextUseCase;
  readonly cvUploadRateLimiter: CvUploadRateLimiterPort;
  readonly getMatchTicketUseCase: GetMatchTicketUseCase;
}

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

  // Reject bursts before Multer reads the body or a daily attempt is reserved.
  function throttleCvUpload(purpose: CvUploadPurpose) {
    return async (req: Request, _res: Response, next: NextFunction) => {
      try {
        const decision = await deps.cvUploadRateLimiter.consume(
          purpose,
          req.ip ?? "unknown",
          new Date(),
        );
        if (!decision.allowed) {
          throw new CvUploadRateLimitExceededError(purpose, decision.resetAt);
        }
        next();
      } catch (error) {
        next(error);
      }
    };
  }

  router.post(
    "/preview",
    throttleCvUpload("preview"),
    upload.single("cv"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: "A CV file is required." });
          return;
        }

        const preview = await deps.previewCvTextUseCase.execute({
          cvFile: { buffer: req.file.buffer, mimeType: req.file.mimetype },
        });

        res.setHeader("Cache-Control", "no-store");
        res.status(200).json(preview);
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/",
    throttleCvUpload("match"),
    text({ limit: CV_MAX_FILE_SIZE_BYTES }),
    upload.single("cv"),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const legacyText = req.is("text/plain");
        const editedCv = !legacyText && typeof req.body?.cvMarkdown === "string" ? req.body.cvMarkdown : undefined;
        const cvInput = legacyText
          ? { cvMarkdown: typeof req.body === "string" ? req.body : "" }
          : editedCv !== undefined ? {
            cvMarkdown: editedCv,
            ...(req.is("multipart/form-data") ? { restoreReviewedLineEndings: true as const } : {}),
          }
          : req.file && { cvFile: { buffer: req.file.buffer, mimeType: req.file.mimetype } };
        if (!cvInput) {
          res.status(400).json({ error: "A CV file is required." });
          return;
        }

        const requestId = req.get("Idempotency-Key");
        if (requestId !== undefined && !REQUEST_ID.test(requestId)) {
          res.status(400).json({ error: "Invalid match request identifier." });
          return;
        }

        const incremental = parseIncrementalMatch(editedCv !== undefined ? req.body?.incremental : undefined);
        const { ticketId, remaining } = await deps.createMatchRequestUseCase.execute({
          ...(incremental ? { incremental } : {}),
          ...(deps.rankingRevision ? { rankingRevision: deps.rankingRevision } : {}),
          ...(requestId ? { requestId } : {}),
          ...cvInput,
          ip: req.ip ?? "unknown",
          now: new Date(),
          criteria: parseSearchCriteria(legacyText ? {} : req.body ?? {}),
        });

        res.setHeader("Cache-Control", "no-store");
        res.status(202).json({ ticketId, remaining });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/ranking-context", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ revision: deps.rankingRevision ?? null });
  });

  router.get(
    "/:id",
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        res.setHeader("Cache-Control", "no-store");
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
        res.setHeader("Cache-Control", "no-store");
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
  if (error instanceof MatchRequestConflictError) {
    res.setHeader("Cache-Control", "no-store");
    res.status(409).json({ error: error.message });
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: "Les critères de recherche sont invalides." });
    return;
  }
  if (
    error instanceof UnsupportedCvFileTypeError ||
    error instanceof CvFileTooLargeError ||
    error instanceof CvTitleSignalMissingError ||
    error instanceof EmptyCvTextError
  ) {
    res.status(400).json({ error: error.message });
    return;
  }

  if (error instanceof CvUploadRateLimitExceededError) {
    res.status(429).json({
      error: error.message,
      resetAt: error.resetAt.toISOString(),
      ...(error.purpose === "match" ? { code: "MATCH_UPLOAD_RATE_LIMIT" } : {}),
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
