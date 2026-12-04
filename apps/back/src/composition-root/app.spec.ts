import request from "supertest";
import pino from "pino";
import { createApp, type AppDependencies } from "./app.js";
import { CreateMatchRequestUseCase } from "@match/application/usecases/create-match-request.usecase.js";
import { GetMatchTicketUseCase } from "@match/application/usecases/get-match-ticket.usecase.js";
import { PreviewCvTextUseCase } from "@cv/application/usecases/preview-cv-text.usecase.js";
import type { RateLimiterPort } from "@rate-limiting/application/ports/rate-limiter.port.js";
import type { PreviewRateLimiterPort } from "@rate-limiting/application/ports/preview-rate-limiter.port.js";
import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";
import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import type { MatchTicketStorePort } from "@match/application/ports/match-ticket-store.port.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { MatchTicket } from "@match/domain/match-ticket.entity.js";
import type { ScoredJob } from "@scoring/domain/scored-job.entity.js";
import {
  ScoreMatchCandidatesUseCase,
  type ScoreMatchCandidatesInput,
  type ScoreMatchCandidatesPort,
} from "@scoring/application/usecases/score-match-candidates.usecase.js";
import type { ScoringProviderPort } from "@scoring/application/ports/scoring-provider.port.js";
import type {
  EnsureFreshJobPoolForSignatureInput,
  EnsureFreshJobPoolForSignaturePort,
} from "@fetch-runs/application/usecases/ensure-fresh-job-pool-for-signature.usecase.js";
import { StubEmbeddingProviderAdapter } from "@scoring/infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";
import {
  MAX_MATCH_REQUESTS_PER_DAY,
  MAX_PREVIEW_REQUESTS_PER_MINUTE,
} from "@rate-limiting/domain/rate-limit-policy.js";

const canBindLocalPort = process.env.ALLOW_LOCAL_BIND === "1";
const maybeIt = canBindLocalPort ? it : it.skip;

class FakeRateLimiter implements RateLimiterPort {
  private readonly countsByIp = new Map<string, number>();
  calls: string[] = [];

  async consume(ip: string): Promise<RateLimitDecision> {
    this.calls.push(ip);
    const count = (this.countsByIp.get(ip) ?? 0) + 1;
    this.countsByIp.set(ip, count);
    return {
      allowed: count <= MAX_MATCH_REQUESTS_PER_DAY,
      remaining: Math.max(0, MAX_MATCH_REQUESTS_PER_DAY - count),
      resetAt: new Date("2026-07-25T00:00:00.000Z"),
    };
  }
}

class FakePreviewRateLimiter implements PreviewRateLimiterPort {
  calls: string[] = [];

  constructor(
    private readonly allowed = true,
    private readonly resetAt = new Date("2026-07-24T10:01:00.000Z"),
  ) {}

  async consume(ip: string): Promise<RateLimitDecision> {
    this.calls.push(ip);
    return {
      allowed: this.allowed,
      remaining: this.allowed ? MAX_PREVIEW_REQUESTS_PER_MINUTE - 1 : 0,
      resetAt: this.resetAt,
    };
  }
}

class FakeCvTextExtractor implements CvTextExtractorPort {
  calls: CvFile[] = [];

  constructor(
    private readonly text = "Backend Developer, Paris, CDI, 5 years of experience",
  ) {}

  async extract(file: CvFile): Promise<string> {
    this.calls.push(file);
    return this.text;
  }
}

class FakeMatchTicketStore implements MatchTicketStorePort {
  private readonly tickets = new Map<string, MatchTicket>();

  async createPending(id: string, createdAt: Date): Promise<void> {
    this.tickets.set(id, { id, status: "pending", createdAt });
  }

  async markCompleted(id: string, results: readonly ScoredJob[]): Promise<void> {
    const existing = this.tickets.get(id);
    if (!existing) return;
    this.tickets.set(id, {
      id,
      status: "completed",
      createdAt: existing.createdAt,
      results,
    });
  }

  async markFailed(id: string, error: string): Promise<void> {
    const existing = this.tickets.get(id);
    if (!existing) return;
    this.tickets.set(id, {
      id,
      status: "failed",
      createdAt: existing.createdAt,
      error,
    });
  }

  async get(id: string): Promise<MatchTicket | null> {
    return this.tickets.get(id) ?? null;
  }
}

class FakeJobsRepository implements JobsRepositoryPort {
  constructor(private readonly jobs: readonly Job[]) {}

  async createIfNotExists(): Promise<Job | null> {
    return null;
  }

  async findMany(): Promise<readonly Job[]> {
    return this.jobs;
  }
}

class FakeScoreMatchCandidates implements ScoreMatchCandidatesPort {
  calls: ScoreMatchCandidatesInput[] = [];

  async execute(input: ScoreMatchCandidatesInput): Promise<readonly ScoredJob[]> {
    this.calls.push(input);
    return input.jobs.map((job) => ({
      job,
      score: 80,
      summary: "Good match",
      matchReasons: [],
      missingSkills: [],
      seniorityFit: "good",
      redFlags: [],
      rankingScore: 80,
    }));
  }
}

class FakeLogger implements LoggerPort {
  error(): void {}
}

class FakeEnsureFreshJobPoolForSignature
  implements EnsureFreshJobPoolForSignaturePort
{
  calls: EnsureFreshJobPoolForSignatureInput[] = [];

  async execute(input: EnsureFreshJobPoolForSignatureInput): Promise<void> {
    this.calls.push(input);
  }
}

function buildJob(overrides: Partial<Job> = {}): Job {
  return {
    id: "job-1",
    title: "Backend Engineer",
    company: "Acme",
    location: "Paris",
    contractType: "CDI",
    remotePolicy: "Full",
    description: "desc",
    url: "https://example.com/job-1",
    source: "france-travail",
    sourceJobId: "FT-1",
    dedupKey: "dedup-1",
    fetchedAt: new Date("2026-07-20T00:00:00.000Z"),
    ...overrides,
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function buildDeps(overrides: {
  rateLimiter?: RateLimiterPort;
  previewRateLimiter?: PreviewRateLimiterPort;
  jobs?: readonly Job[];
  matchTicketStore?: MatchTicketStorePort;
  scoreMatchCandidates?: ScoreMatchCandidatesPort;
  cvTextExtractor?: CvTextExtractorPort;
} = {}): AppDependencies {
  const rateLimiter = overrides.rateLimiter ?? new FakeRateLimiter();
  const previewRateLimiter =
    overrides.previewRateLimiter ?? new FakePreviewRateLimiter();
  const matchTicketStore = overrides.matchTicketStore ?? new FakeMatchTicketStore();
  const jobsRepository = new FakeJobsRepository(overrides.jobs ?? [buildJob()]);
  const cvTextExtractor = overrides.cvTextExtractor ?? new FakeCvTextExtractor();

  return {
    createMatchRequestUseCase: new CreateMatchRequestUseCase(
      rateLimiter,
      cvTextExtractor,
      matchTicketStore,
      jobsRepository,
      new FakeEnsureFreshJobPoolForSignature(),
      overrides.scoreMatchCandidates ?? new FakeScoreMatchCandidates(),
      new FakeLogger(),
    ),
    previewCvTextUseCase: new PreviewCvTextUseCase(cvTextExtractor),
    previewRateLimiter,
    getMatchTicketUseCase: new GetMatchTicketUseCase(matchTicketStore),
  };
}

describe("createApp", () => {
  maybeIt("returns 200 for health endpoint", async () => {
    const logger = pino({ enabled: false });
    const app = createApp(logger, buildDeps());

    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  maybeIt("returns 404 for the retired profile routes", async () => {
    const logger = pino({ enabled: false });
    const app = createApp(logger, buildDeps());

    const getResponse = await request(app).get("/api/profile");
    const putResponse = await request(app).put("/api/profile").send({});

    expect(getResponse.status).toBe(404);
    expect(putResponse.status).toBe(404);
  });

  maybeIt("returns 404 for the retired fetch-trigger route", async () => {
    const logger = pino({ enabled: false });
    const app = createApp(logger, buildDeps());

    const response = await request(app).post("/api/fetch").send({});

    expect(response.status).toBe(404);
  });

  describe("POST /api/match + GET /api/match/:id", () => {
    maybeIt("uploads a CV, returns 202, and the ticket eventually completes with scored results", async () => {
      const logger = pino({ enabled: false });
      const jobs = [buildJob()];
      const scoreMatchCandidates = new FakeScoreMatchCandidates();
      const app = createApp(logger, buildDeps({ jobs, scoreMatchCandidates }));

      const postResponse = await request(app)
        .post("/api/match")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      expect(postResponse.status).toBe(202);
      expect(typeof postResponse.body.ticketId).toBe("string");
      expect(postResponse.body.remaining).toBe(MAX_MATCH_REQUESTS_PER_DAY - 1);

      await flushMicrotasks();

      const getResponse = await request(app).get(
        `/api/match/${postResponse.body.ticketId}`,
      );

      expect(getResponse.status).toBe(200);
      expect(getResponse.body.status).toBe("completed");
      expect(getResponse.body.results).toHaveLength(1);
      expect(getResponse.body.results[0].job).toMatchObject({ id: jobs[0]?.id });
      expect(getResponse.body.results[0]).toMatchObject({ score: 80 });

      // The scoring pipeline is invoked with the anonymized markdown CV
      // derived from the extracted text, not just the raw job pool (#15).
      expect(scoreMatchCandidates.calls).toHaveLength(1);
      expect(scoreMatchCandidates.calls[0]?.cvMarkdown).toBe(
        "Backend Developer, Paris, CDI, 5 years of experience",
      );
    });

    maybeIt("uses multipart search preferences before scoring and returns the qualifying offer", async () => {
      const current = new Date(Date.now() - 3_600_000);
      const jobs = [
        buildJob({ id: "qualified", publishedAt: current, salaryMax: 45000 }),
        buildJob({ id: "unknown-publication", publishedAt: null, salaryMax: 47000 }),
        buildJob({ id: "lower-salary", publishedAt: current, salaryMax: 44000 }),
        buildJob({ id: "hybrid", publishedAt: current, salaryMax: 47000, remotePolicy: "Hybrid" }),
      ];
      const scoreMatchCandidates = new FakeScoreMatchCandidates();
      const app = createApp(pino({ enabled: false }), buildDeps({ jobs, scoreMatchCandidates }));
      const submitted = await request(app)
        .post("/api/match")
        .field("targetRole", "Data Engineer")
        .field("publishedWithinHours", "48")
        .field("remotePolicy", "Full")
        .field("minimumSalary", "45000")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      expect(submitted.status).toBe(202);
      await flushMicrotasks();

      expect(scoreMatchCandidates.calls[0]).toMatchObject({
        cvContext: { targetRole: "Data Engineer", salaryFloor: 45000 },
        preferences: { targetRole: "Data Engineer", minimumSalary: 45000 },
        jobs: [{ id: "qualified" }],
      });
      const ticket = await request(app).get(`/api/match/${submitted.body.ticketId}`);
      expect(ticket.body).toMatchObject({
        status: "completed",
        results: [{ job: { id: "qualified", publishedAt: current.toISOString(), salaryMax: 45000 } }],
      });
    });

    it("previews the exact provider markdown without consuming a daily attempt", async () => {
      const logger = pino({ enabled: false });
      const rateLimiter = new FakeRateLimiter();
      const previewRateLimiter = new FakePreviewRateLimiter();
      const cvTextExtractor = new FakeCvTextExtractor(
        [
          "Jean Dupont",
          "jean.dupont@example.com | 06 12 34 56 78 | https://linkedin.com/in/jeandupont",
          "",
          "EXPERIENCE",
          "",
          "Backend Engineer at Acme",
        ].join("\n"),
      );
      const scoreMatchCandidates = new FakeScoreMatchCandidates();
      const app = createApp(
        logger,
        buildDeps({
          rateLimiter,
          previewRateLimiter,
          cvTextExtractor,
          scoreMatchCandidates,
        }),
      );

      const previewResponse = await request(app)
        .post("/api/match/preview")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      expect(previewResponse.status).toBe(200);
      expect(previewResponse.headers["cache-control"]).toBe("no-store");
      expect(previewResponse.body).toMatchObject({
        markdown: [
          "Jean Dupont",
          "",
          "## EXPERIENCE",
          "",
          "Backend Engineer at Acme",
        ].join("\n"),
      });
      // Opening/closing the preview is not an analysis: no daily match quota
      // is consumed, and the CV itself is never persisted.
      expect(rateLimiter.calls).toHaveLength(0);
      expect(previewRateLimiter.calls).toHaveLength(1);

      await request(app)
        .post("/api/match")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });
      await flushMicrotasks();

      // Whatever the visitor previewed is byte-for-byte what the scoring
      // provider receives, whether or not the preview was ever opened.
      expect(scoreMatchCandidates.calls[0]?.cvMarkdown).toBe(
        previewResponse.body.markdown,
      );
    });

    it("rejects an unsupported preview upload without parsing it", async () => {
      const logger = pino({ enabled: false });
      const cvTextExtractor = new FakeCvTextExtractor();
      const app = createApp(logger, buildDeps({ cvTextExtractor }));

      const response = await request(app)
        .post("/api/match/preview")
        .attach("cv", Buffer.from("not a cv"), {
          filename: "cv.exe",
          contentType: "application/x-msdownload",
        });

      expect(response.status).toBe(400);
      expect(cvTextExtractor.calls).toHaveLength(0);
    });

    it("returns a clear 400 when no readable text can be extracted", async () => {
      const logger = pino({ enabled: false });
      const cvTextExtractor = new FakeCvTextExtractor("  \n\t ");
      const app = createApp(logger, buildDeps({ cvTextExtractor }));

      const response = await request(app)
        .post("/api/match/preview")
        .attach("cv", Buffer.from("%PDF-1.4 empty cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: "No readable text was found in this CV.",
      });
    });

    it("throttles repeated previews independently of the daily match quota", async () => {
      const logger = pino({ enabled: false });
      const rateLimiter = new FakeRateLimiter();
      const previewRateLimiter = new FakePreviewRateLimiter(
        false,
        new Date("2026-07-24T10:01:00.000Z"),
      );
      const cvTextExtractor = new FakeCvTextExtractor();
      const app = createApp(
        logger,
        buildDeps({ rateLimiter, previewRateLimiter, cvTextExtractor }),
      );

      const response = await request(app)
        .post("/api/match/preview")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      expect(response.status).toBe(429);
      expect(response.body).toEqual({
        error: "Too many CV preview requests. Please try again shortly.",
        resetAt: "2026-07-24T10:01:00.000Z",
      });
      expect(previewRateLimiter.calls).toHaveLength(1);
      expect(rateLimiter.calls).toHaveLength(0);
      expect(cvTextExtractor.calls).toHaveLength(0);
    });

    maybeIt("scores through the real batched pipeline, sending multiple jobs per scoring call", async () => {
      const logger = pino({ enabled: false });
      const jobs = Array.from({ length: 5 }, (_, i) =>
        buildJob({
          id: `job-${i}`,
          title: "Backend Developer",
          location: "Paris",
          description: "Build and maintain APIs.",
        }),
      );
      const batchesReceived: string[][] = [];
      const scoringProvider: ScoringProviderPort = {
        scoreBatch: async (_cvMarkdown, batch) => {
          batchesReceived.push(batch.map((job) => job.id));
          return batch.map((job) => ({
            jobId: job.id,
            score: 70,
            summary: "Good match",
            matchReasons: ["Backend"],
            missingSkills: [],
            seniorityFit: "good",
            redFlags: [],
            rawResponse: null,
          }));
        },
      };
      // The real use case (not FakeScoreMatchCandidates) — exercises the
      // actual relevance filter, chunking, and bounded-concurrency batching
      // (#16) through the full HTTP request lifecycle.
      const scoreMatchCandidates = new ScoreMatchCandidatesUseCase(
        scoringProvider,
        new StubEmbeddingProviderAdapter(),
        new FakeLogger(),
        { candidateLimit: 50, decayDays: 14, roleSimilarityThreshold: 0.25, batchSize: 2 },
      );
      const app = createApp(logger, buildDeps({ jobs, scoreMatchCandidates }));

      const postResponse = await request(app)
        .post("/api/match")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      await flushMicrotasks();

      const getResponse = await request(app).get(
        `/api/match/${postResponse.body.ticketId}`,
      );

      expect(getResponse.status).toBe(200);
      expect(getResponse.body.status).toBe("completed");
      expect(getResponse.body.results).toHaveLength(5);
      expect(
        (getResponse.body.results as Array<{ score: number }>).every((r) => r.score === 70),
      ).toBe(true);

      // 5 jobs at batch size 2 means 3 calls of sizes [2, 2, 1] — never one
      // call per job.
      expect(batchesReceived).toHaveLength(3);
      expect(batchesReceived.every((batch) => batch.length <= 2)).toBe(true);
      expect(batchesReceived.some((batch) => batch.length > 1)).toBe(true);
    });

    maybeIt("returns 404 when polling an unknown ticket id", async () => {
      const logger = pino({ enabled: false });
      const app = createApp(logger, buildDeps());

      const response = await request(app).get("/api/match/unknown-ticket");

      expect(response.status).toBe(404);
    });

    maybeIt("rejects a non-PDF/DOCX upload with 400 before parsing", async () => {
      const logger = pino({ enabled: false });
      const app = createApp(logger, buildDeps());

      const response = await request(app)
        .post("/api/match")
        .attach("cv", Buffer.from("not a cv"), {
          filename: "cv.exe",
          contentType: "application/x-msdownload",
        });

      expect(response.status).toBe(400);
    });

    maybeIt("rejects an oversized upload with 400", async () => {
      const logger = pino({ enabled: false });
      const app = createApp(logger, buildDeps());

      const response = await request(app)
        .post("/api/match")
        .attach("cv", Buffer.alloc(6 * 1024 * 1024), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });

      expect(response.status).toBe(400);
    });

    maybeIt("returns 429 with a reset time on the 3rd request from the same IP", async () => {
      const logger = pino({ enabled: false });
      const rateLimiter = new FakeRateLimiter();
      const app = createApp(logger, buildDeps({ rateLimiter }));
      const upload = () =>
        request(app)
          .post("/api/match")
          .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
            filename: "cv.pdf",
            contentType: "application/pdf",
          });

      await upload();
      await upload();
      const thirdResponse = await upload();

      expect(thirdResponse.status).toBe(429);
      expect(thirdResponse.body.resetAt).toBe("2026-07-25T00:00:00.000Z");
    });

    maybeIt("does not count polling against the rate limit", async () => {
      const logger = pino({ enabled: false });
      const rateLimiter = new FakeRateLimiter();
      const app = createApp(logger, buildDeps({ rateLimiter }));

      await request(app).get("/api/match/some-ticket");
      await request(app).get("/api/match/some-ticket");
      await request(app).get("/api/match/some-ticket");

      expect(rateLimiter.calls).toHaveLength(0);
    });
  });
});
