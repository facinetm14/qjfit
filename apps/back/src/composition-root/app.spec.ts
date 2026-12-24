import { createHash } from "node:crypto";
import request from "supertest";
import pino from "pino";
import { createApp, type AppDependencies } from "./app.js";
import { CreateMatchRequestUseCase } from "@match/application/usecases/create-match-request.usecase.js";
import { GetMatchTicketUseCase } from "@match/application/usecases/get-match-ticket.usecase.js";
import { PreviewCvTextUseCase } from "@cv/application/usecases/preview-cv-text.usecase.js";
import type { MatchAttemptDecision, RateLimiterPort } from "@rate-limiting/application/ports/rate-limiter.port.js";
import type { CvUploadRateLimiterPort } from "@rate-limiting/application/ports/cv-upload-rate-limiter.port.js";
import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";
import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import type { MatchRequestClaim, MatchTicketStorePort } from "@match/application/ports/match-ticket-store.port.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { MatchTicket } from "@match/domain/match-ticket.entity.js";
import type { MatchScoringResult, ScoredJob } from "@scoring/domain/scored-job.entity.js";
import {
  ScoreMatchCandidatesUseCase,
  type ScoreMatchCandidatesInput,
  type ScoreMatchCandidatesPort,
} from "@scoring/application/usecases/score-match-candidates.usecase.js";
import type { ScoringProviderPort } from "@scoring/application/ports/scoring-provider.port.js";
import { computeRelevanceScore } from "@scoring/domain/relevance-filter.js";
import { StubScoringProviderAdapter } from "@scoring/infrastructure/adapters/output/stub-scoring-provider.adapter.js";
import type {
  EnsureFreshJobPoolForSignatureInput,
  EnsureFreshJobPoolForSignaturePort,
} from "@fetch-runs/application/usecases/ensure-fresh-job-pool-for-signature.usecase.js";
import { StubEmbeddingProviderAdapter } from "@scoring/infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";
import {
  MAX_MATCH_REQUESTS_PER_DAY,
  MAX_CV_UPLOADS_PER_MINUTE,
  type CvUploadPurpose,
} from "@rate-limiting/domain/rate-limit-policy.js";

const canBindLocalPort = process.env.ALLOW_LOCAL_BIND === "1";
const maybeIt = canBindLocalPort ? it : it.skip;
const incrementalIt = canBindLocalPort || process.env.GITHUB_ACTIONS === "true" ? it : it.skip;

class FakeRateLimiter implements RateLimiterPort {
  private readonly countsByIp = new Map<string, number>();
  calls: string[] = [];

  async reserve(ip: string): Promise<MatchAttemptDecision> {
    this.calls.push(ip);
    const count = (this.countsByIp.get(ip) ?? 0) + 1;
    const resetAt = new Date("2026-07-25T00:00:00.000Z");
    if (count > MAX_MATCH_REQUESTS_PER_DAY) return { allowed: false, remaining: 0, resetAt };

    this.countsByIp.set(ip, count);
    return {
      allowed: true,
      remaining: MAX_MATCH_REQUESTS_PER_DAY - count,
      resetAt,
      refund: async () => {
        const updated = (this.countsByIp.get(ip) ?? 0) - 1;
        this.countsByIp.set(ip, updated);
        return MAX_MATCH_REQUESTS_PER_DAY - updated;
      },
    };
  }
}

class FakeCvUploadRateLimiter implements CvUploadRateLimiterPort {
  calls: CvUploadPurpose[] = [];

  constructor(
    private readonly allowed = true,
    private readonly resetAt = new Date("2026-07-24T10:01:00.000Z"),
  ) {}

  async consume(purpose: CvUploadPurpose): Promise<RateLimitDecision> {
    this.calls.push(purpose);
    return {
      allowed: this.allowed,
      remaining: this.allowed ? MAX_CV_UPLOADS_PER_MINUTE - 1 : 0,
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

  private readonly claims = new Map<string, { ticketId: string; fingerprint: string }>();

  async createPending(id: string, createdAt: Date): Promise<void> {
    this.tickets.set(id, { id, status: "pending", createdAt });
  }

  async claimRequest(requestId: string, ticketId: string, fingerprint: string, createdAt: Date): Promise<MatchRequestClaim> {
    const claim = this.claims.get(requestId);
    if (claim) {
      return claim.fingerprint === fingerprint ? { kind: "replay", ticketId: claim.ticketId } : { kind: "conflict" };
    }
    this.claims.set(requestId, { ticketId, fingerprint });
    await this.createPending(ticketId, createdAt);
    return { kind: "created", ticketId };
  }

  async discardClaim(requestId: string, ticketId: string, fingerprint: string, createdAt: Date): Promise<void> {
    const claim = this.claims.get(requestId);
    const ticket = this.tickets.get(ticketId);
    if (claim?.ticketId === ticketId && claim.fingerprint === fingerprint
      && ticket?.status === "pending" && ticket.createdAt.getTime() === createdAt.getTime()) {
      this.claims.delete(requestId);
      this.tickets.delete(ticketId);
    }
  }

  async markCompleted(id: string, scoring: MatchScoringResult, remaining?: number): Promise<void> {
    const existing = this.tickets.get(id);
    if (!existing) return;
    this.tickets.set(id, {
      id,
      status: "completed",
      createdAt: existing.createdAt,
      ...scoring,
      ...(remaining === undefined ? {} : { remaining }),
    });
  }

  async markFailed(id: string, error: string, remaining?: number): Promise<void> {
    const existing = this.tickets.get(id);
    if (!existing) return;
    this.tickets.set(id, {
      id,
      status: "failed",
      createdAt: existing.createdAt,
      error,
      ...(remaining === undefined ? {} : { remaining }),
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

  async execute(input: ScoreMatchCandidatesInput): Promise<MatchScoringResult> {
    this.calls.push(input);
    const results: readonly ScoredJob[] = input.jobs.map((job) => ({
      job,
      score: 80,
      summary: "Good match",
      matchReasons: [],
      missingSkills: [],
      seniorityFit: "good",
      redFlags: [],
      rankingScore: 80,
    }));
    return {
      results,
      report: { eligible: input.jobs.length, sent: input.jobs.length, evaluated: results.length },
    };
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
  cvUploadRateLimiter?: CvUploadRateLimiterPort;
  jobs?: readonly Job[];
  matchTicketStore?: MatchTicketStorePort;
  scoreMatchCandidates?: ScoreMatchCandidatesPort;
  cvTextExtractor?: CvTextExtractorPort;
  ensureFreshJobPool?: EnsureFreshJobPoolForSignaturePort;
} = {}): AppDependencies {
  const rateLimiter = overrides.rateLimiter ?? new FakeRateLimiter();
  const cvUploadRateLimiter =
    overrides.cvUploadRateLimiter ?? new FakeCvUploadRateLimiter();
  const matchTicketStore = overrides.matchTicketStore ?? new FakeMatchTicketStore();
  const jobsRepository = new FakeJobsRepository(overrides.jobs ?? [buildJob()]);
  const cvTextExtractor = overrides.cvTextExtractor ?? new FakeCvTextExtractor();

  return {
    createMatchRequestUseCase: new CreateMatchRequestUseCase(
      rateLimiter,
      cvTextExtractor,
      matchTicketStore,
      jobsRepository,
      overrides.ensureFreshJobPool ?? new FakeEnsureFreshJobPoolForSignature(),
      overrides.scoreMatchCandidates ?? new FakeScoreMatchCandidates(),
      new FakeLogger(),
    ),
    previewCvTextUseCase: new PreviewCvTextUseCase(cvTextExtractor),
    cvUploadRateLimiter,
    getMatchTicketUseCase: new GetMatchTicketUseCase(matchTicketStore),
  };
}

describe("createApp", () => {
  incrementalIt("blocks CV parsing and scoring without a configured source, even with unlimited quotas", async () => {
    const rateLimiter = new FakeRateLimiter();
    const cvUploadRateLimiter = new FakeCvUploadRateLimiter();
    const cvTextExtractor = new FakeCvTextExtractor();
    const scoreMatchCandidates = new FakeScoreMatchCandidates();
    const inspect = jest.fn(async () => ({ status: "available" as const }));
    const app = createApp(pino({ enabled: false }), {
      ...buildDeps({ rateLimiter, cvUploadRateLimiter, cvTextExtractor, scoreMatchCandidates }),
      scoringAvailability: { inspect },
      scoringAvailabilityPolicy: { enforced: false, ipQuotaEnabled: false, jobSourcesConfigured: false },
    });
    const availability = await request(app).get("/api/scoring/availability");
    expect(availability.body).toMatchObject({ status: "source-unavailable", jobSourcesConfigured: false });
    for (const route of ["/api/match/preview", "/api/match"]) {
      const response = await request(app).post(route).attach("cv", Buffer.from("%PDF-1.4 fixture"), { filename: "fictional.pdf", contentType: "application/pdf" });
      expect(response.status).toBe(503);
    }
    expect(inspect).not.toHaveBeenCalled();
    expect(cvTextExtractor.calls).toEqual([]);
    expect(cvUploadRateLimiter.calls).toEqual([]);
    expect(rateLimiter.calls).toEqual([]);
    expect(scoreMatchCandidates.calls).toEqual([]);
  });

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

  incrementalIt("looks up public offer availability through a bounded no-store POST", async () => {
    const readAvailability = jest.fn(async () => new Map<string, import("@jobs/domain/source-occurrence.js").OfferAvailability>([
      ["open-1", { status: "active", source: "wttj-rss", url: "https://www.welcometothejungle.com/fr/companies/demo/jobs/backend", observedAt: 12 }],
      ["closed-1", { status: "closed" }],
    ]));
    const deps = { ...buildDeps(), offerAvailability: { readAvailability } };
    const app = createApp(pino({ enabled: false }), deps);
    const good = await request(app).post("/api/jobs/availability").send({ ids: ["open-1", "closed-1", "absent", "open-1"] });
    expect(good.status).toBe(200);
    expect(good.headers["cache-control"]).toBe("no-store");
    expect(good.body.offers).toEqual([
      { id: "open-1", status: "active", source: "wttj-rss", url: "https://www.welcometothejungle.com/fr/companies/demo/jobs/backend" },
      { id: "closed-1", status: "closed" },
      { id: "absent", status: "unverified" },
    ]);
    expect(readAvailability).toHaveBeenCalledTimes(1);
    expect(readAvailability).toHaveBeenCalledWith(["open-1", "closed-1", "absent"], expect.any(Number));
    for (const body of [
      { ids: ["https://example.invalid/job"] }, { ids: [] }, { ids: ["open-1"], url: "https://example.invalid" },
      { ids: Array.from({ length: 101 }, (_, n) => `id-${n}`) },
    ]) {
      const bad = await request(app).post("/api/jobs/availability").send(body);
      expect(bad.status).toBe(400);
      expect(bad.headers["cache-control"]).toBe("no-store");
    }
    expect(readAvailability).toHaveBeenCalledTimes(1);
  });

  describe("POST /api/match + GET /api/match/:id", () => {
    incrementalIt("reuses only exact evaluated job versions for the same ranking revision before scoring", async () => {
      const fixture = Array.from({ length: 13 }, (_, index) => buildJob({
        id: `offer-${index}`, conditionsVersion: "a".repeat(64),
      }));
      const jobs = fixture.slice(0, 10);
      const scorer = new FakeScoreMatchCandidates();
      const revision = "b".repeat(64);
      const app = createApp(pino({ enabled: false }), {
        ...buildDeps({ jobs, scoreMatchCandidates: scorer }), rankingRevision: revision,
      });
      const metadata = await request(app).get("/api/match/ranking-context");
      expect(metadata.body).toEqual({ revision });
      expect(metadata.headers["cache-control"]).toBe("no-store");
      const invalid = await request(app).post("/api/match").send({
        cvMarkdown: "Backend Developer, Paris, CDI, Node.js.",
        incremental: { expectedRevision: revision, evaluatedOfferDigests: ["wrong digest"] },
      });
      expect(invalid.status).toBe(400);
      expect(scorer.calls).toHaveLength(0);
      const offers = (items: readonly Job[]) => items.map(({ id, conditionsVersion }) =>
        createHash("sha256").update(JSON.stringify([id, conditionsVersion])).digest("hex"));
      const run = async (attempt: number, evaluatedOfferDigests?: readonly string[], expectedRevision = revision) => {
        let submission = request(app).post("/api/match")
          .set("X-Forwarded-For", `203.0.113.${attempt}`)
          .field("cvMarkdown", "Backend Developer, Paris, CDI, Node.js.");
        if (evaluatedOfferDigests) submission = submission.field("incremental", JSON.stringify({ expectedRevision, evaluatedOfferDigests }));
        const accepted = await submission;
        expect(accepted.status).toBe(202);
        await flushMicrotasks();
        const response = await request(app).get(`/api/match/${accepted.body.ticketId}`);
        expect(response.status).toBe(200);
        expect(response.body.status).toBe("completed");
        return response.body;
      };

      expect((await run(1)).results).toHaveLength(10);
      jobs.push(...fixture.slice(10));
      const next = await run(2, offers(fixture.slice(0, 10)));
      expect(next.results).toHaveLength(3);
      expect(next.report).toMatchObject({ rankingRevision: revision, analysisMode: "new-only", alreadyEvaluated: 10 });
      expect(scorer.calls[1]?.jobs.map(({ id }) => id)).toEqual(fixture.slice(10).map(({ id }) => id));
      const none = await run(3, offers(fixture));
      expect(none.results).toEqual([]);
      expect(none.remaining).toBe(MAX_MATCH_REQUESTS_PER_DAY);
      expect(scorer.calls).toHaveLength(2);

      jobs.splice(0, 1, buildJob({ id: "offer-0", conditionsVersion: "c".repeat(64) }));
      jobs.splice(1, 1, buildJob({ id: "offer-1" }));
      expect((await run(4, offers(fixture))).results).toHaveLength(2);
      expect(scorer.calls[2]?.jobs.map(({ id }) => id)).toEqual(["offer-0", "offer-1"]);

      const changed = await run(5, offers(fixture), "d".repeat(64));
      expect(changed.results).toHaveLength(13);
      expect(changed.report).toMatchObject({ analysisMode: "full", alreadyEvaluated: 0 });
      expect((await run(6)).results).toHaveLength(13);
    });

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

    maybeIt.each([
      {
        jobs: [],
        expected: { status: "completed", report: { eligible: 0, sent: 0, evaluated: 0 } },
      },
      {
        jobs: [buildJob()],
        expected: {
          status: "failed",
          error: "The scoring provider is unavailable. Please try again.",
        },
      },
    ])("returns an attempt on a $expected.status ticket without results", async ({ jobs, expected }) => {
      const scoreMatchCandidates: ScoreMatchCandidatesPort = {
        async execute() {
          return {
            results: [],
            report: { eligible: jobs.length, sent: jobs.length, evaluated: 0 },
          };
        },
      };
      const app = createApp(pino({ enabled: false }), buildDeps({ jobs, scoreMatchCandidates }));
      const upload = () =>
        request(app)
          .post("/api/match")
          .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
            filename: "cv.pdf",
            contentType: "application/pdf",
          });

      const first = await upload();
      expect(first.status).toBe(202);
      await flushMicrotasks();
      const ticket = await request(app).get(`/api/match/${first.body.ticketId}`);
      expect(ticket.body).toMatchObject({ ...expected, remaining: MAX_MATCH_REQUESTS_PER_DAY });

      const next = await upload();
      expect(next.status).toBe(202);
      expect(next.body.remaining).toBe(first.body.remaining);
    });

    maybeIt("replays a lost match response without recapturing quota or running another pipeline", async () => {
      const rateLimiter = new FakeRateLimiter();
      const scoreMatchCandidates = new FakeScoreMatchCandidates();
      const app = createApp(pino({ enabled: false }), buildDeps({ rateLimiter, scoreMatchCandidates }));
      const id = "eaf24479-7335-4efa-bb78-c22e8228f85a";
      const post = () => request(app).post("/api/match")
        .set("Idempotency-Key", id).set("Content-Type", "text/plain")
        .send("Backend Developer, Paris, CDI, 5 years of experience");
      const [a, b] = await Promise.all([post(), post()]);
      expect([a.status, b.status]).toEqual([202, 202]);
      const ticketId: string = a.body.ticketId;
      expect(ticketId).not.toBe(id);
      expect(b.body.ticketId).toBe(ticketId);
      const retry = await post();
      expect(retry.status).toBe(202);
      expect(retry.body.ticketId).toBe(ticketId);
      const changed = await request(app).post("/api/match").set("Idempotency-Key", id)
        .set("Content-Type", "text/plain").send("Data Analyst, Lyon, CDI");
      expect(changed.status).toBe(409);
      expect(changed.body.ticketId).toBeUndefined();
      const differentCriteria = await request(app).post("/api/match").set("Idempotency-Key", id)
        .field("cvMarkdown", "Backend Developer, Paris, CDI, 5 years of experience")
        .field("targetRole", "Product Engineer");
      expect(differentCriteria.status).toBe(409);
      expect(differentCriteria.body.ticketId).toBeUndefined();
      const ticket = await request(app).get(`/api/match/${ticketId}`);
      expect(ticket.headers["cache-control"]).toBe("no-store");
      expect(ticket.body.status).toBe("completed");
      expect(rateLimiter.calls).toHaveLength(1);
      expect(scoreMatchCandidates.calls).toHaveLength(1);
    });

    maybeIt("rejects a non-random request identifier before the daily quota", async () => {
      const rateLimiter = new FakeRateLimiter();
      const app = createApp(pino({ enabled: false }), buildDeps({ rateLimiter }));
      const response = await request(app).post("/api/match").set("Idempotency-Key", "123")
        .set("Content-Type", "text/plain").send("Backend Developer, Paris");
      expect(response.status).toBe(400);
      expect(rateLimiter.calls).toHaveLength(0);
    });

    incrementalIt("scores the exact visible LF text even when browser multipart sends CRLF", async () => {
      const scorer = new FakeScoreMatchCandidates();
      const app = createApp(pino({ enabled: false }), buildDeps({ scoreMatchCandidates: scorer }));
      const visible = "# Backend Developer\n\nNode.js et RabbitMQ.  \n";
      const wire = visible.replace(/\n/g, "\r\n");
      const idempotencyKey = "93ad3191-4291-4ad8-bfa8-1959ba3bdb15";
      const send = () => request(app).post("/api/match")
        .set("Idempotency-Key", idempotencyKey)
        .field("targetRole", "Backend Developer")
        .field("cvMarkdown", wire);
      const accepted = await send();
      expect(accepted.status).toBe(202);
      await flushMicrotasks();
      expect(scorer.calls[0]?.cvMarkdown).toBe(visible);
      const replay = await send();
      expect(replay.status).toBe(202);
      expect(replay.body.ticketId).toBe(accepted.body.ticketId);
      expect(scorer.calls).toHaveLength(1);
    });

    maybeIt("uses multipart search preferences before scoring and returns the qualifying offer", async () => {
      const current = new Date(Date.now() - 3_600_000);
      const jobs = [
        buildJob({ id: "qualified", location: "59 - LILLE", description: "Télétravail intégral depuis toute la France.", publishedAt: current, salaryMax: 45000 }),
        buildJob({ id: "excluded-residence", location: "69 - LYON", description: "Télétravail intégral réservé aux résidents de Bretagne.", publishedAt: current, salaryMax: 47000 }),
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
        .field("cvMarkdown", "# Backend Developer\n\nLyon, CDI");

      expect(submitted.status).toBe(202);
      await flushMicrotasks();

      expect(scoreMatchCandidates.calls[0]).toMatchObject({
        cvContext: { targetRole: "Data Engineer", salaryFloor: 45000, location: null },
        preferences: { targetRole: "Data Engineer", minimumSalary: 45000 },
        jobs: [{ id: "qualified" }],
      });
      const ticket = await request(app).get(`/api/match/${submitted.body.ticketId}`);
      expect(ticket.body).toMatchObject({
        status: "completed",
        results: [{ job: { id: "qualified", publishedAt: current.toISOString(), salaryMax: 45000 } }],
      });
    });

    // The local editor sandbox may disallow listen(2), but the hosted CI runner
    // supports an ephemeral loopback socket. Run the transport regression there.
    (process.env.GITHUB_ACTIONS === "true" ? it : maybeIt)(
      "uses the corrected role in collection and in deterministic pre-scoring for the same mixed-duty job",
      async () => {
        const cvMarkdown = "# Backend Engineer\n\nDévelopper des API en TypeScript et PostgreSQL.";
        const job = buildJob({
          id: "backend-with-limited-data-duties",
          title: "Backend Engineer",
          description: "Missions : Développer des API en TypeScript. Maintenir les services backend et PostgreSQL. " +
            "Piloter ponctuellement un export data.",
        });
        const embedding = new StubEmbeddingProviderAdapter();
        const provider = new StubScoringProviderAdapter();
        const scoreBatch = jest.spyOn(provider, "scoreBatch");
        const ensureFreshJobPool = new FakeEnsureFreshJobPoolForSignature();
        const realScorer = new ScoreMatchCandidatesUseCase(
          provider, embedding, new FakeLogger(),
          { candidateLimit: 10, decayDays: 14, roleSimilarityThreshold: 0.25, batchSize: 4 },
        );
        const input = jest.spyOn(realScorer, "execute");
        const app = createApp(pino({ enabled: false }), buildDeps({
          jobs: [job], ensureFreshJobPool, scoreMatchCandidates: realScorer,
        }));

        async function submitRole(targetRole: string) {
          const submitted = await request(app).post("/api/match")
            .field("targetRole", targetRole)
            .field("cvMarkdown", cvMarkdown);
          expect(submitted.status).toBe(202);
          await flushMicrotasks();
          return request(app).get("/api/match/" + submitted.body.ticketId);
        }

        const backend = await submitRole("Backend Engineer");
        const data = await submitRole("Data Engineer");
        const expectedRoles = ["Backend Engineer", "Data Engineer"];
        expect(ensureFreshJobPool.calls.map(call => call.querySignature)).toEqual([
          "sources-v2:title:backend-engineer", "sources-v2:title:data-engineer",
        ]);
        expect(ensureFreshJobPool.calls.map(call => call.query.targetRole)).toEqual(expectedRoles);
        expect(input.mock.calls.map(([call]) => call.cvContext.targetRole)).toEqual(expectedRoles);
        expect(scoreBatch.mock.calls).toEqual(expectedRoles.map(targetRole => [
          cvMarkdown, [job], { targetRole },
        ]));

        const [backendInput, dataInput] = input.mock.calls.map(([call]) => call.cvContext);
        const backendRelevance = await computeRelevanceScore(backendInput!, job, embedding, 0.25);
        const dataRelevance = await computeRelevanceScore(dataInput!, job, embedding, 0.25);
        expect(backendRelevance).toBeGreaterThan(dataRelevance);
        expect(dataRelevance).toBeGreaterThan(0);

        expect(backend.body).toMatchObject({ status: "completed", report: { eligible: 1, sent: 1, evaluated: 1 } });
        expect(data.body).toMatchObject({ status: "completed", report: { eligible: 1, sent: 1, evaluated: 1 } });
        expect(backend.body.results[0].job.id).toBe(job.id);
        expect(data.body.results[0].job.id).toBe(job.id);
        // The real offline stub hashes the job ID; it intentionally cannot
        // support any claim about preference-aware *final* model scores.
        expect(backend.body.results[0].score).toBe(data.body.results[0].score);
      },
    );

    it("previews the exact provider markdown without consuming a daily attempt", async () => {
      const logger = pino({ enabled: false });
      const rateLimiter = new FakeRateLimiter();
      const cvUploadRateLimiter = new FakeCvUploadRateLimiter();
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
          cvUploadRateLimiter,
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
      expect(cvUploadRateLimiter.calls).toEqual(["preview"]);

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

    maybeIt.each([
      { preference: "", location: null, signature: "sources-v2:title:backend-developer", eligible: ["paris", "lyon"] },
      { preference: "Mobilité : Lyon", location: "Lyon", signature: "sources-v2:title:backend-developer|mobility:lyon", eligible: ["lyon"] },
    ])("uses the visible CV for matching with mobility $location", async ({ preference, location, signature, eligible }) => {
      const jobs = ["Paris", "Lyon"].map((city) =>
        buildJob({ id: city.toLowerCase(), title: "Backend Developer", location: city, description: "Build and maintain APIs." }),
      );
      const cvTextExtractor = new FakeCvTextExtractor(`Backend Developer\n12 rue Exemple, Paris\n${preference}`);
      const ensureFreshJobPool = new FakeEnsureFreshJobPoolForSignature();
      const scoreBatch = jest.fn(async (_markdown: string, _jobs: readonly Job[]) => []);
      const scoreMatchCandidates = new ScoreMatchCandidatesUseCase(
        { scoreBatch },
        new StubEmbeddingProviderAdapter(),
        new FakeLogger(),
        { candidateLimit: 10, decayDays: 14, roleSimilarityThreshold: 0.25, batchSize: 4 },
      );
      const app = createApp(pino({ enabled: false }), buildDeps({
        jobs, cvTextExtractor, ensureFreshJobPool, scoreMatchCandidates,
      }));

      const preview = await request(app)
        .post("/api/match/preview")
        .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
          filename: "cv.pdf",
          contentType: "application/pdf",
        });
      expect(preview.body.markdown).toContain("12 rue Exemple, Paris");

      const visible = `Backend Developer\n\n${preference}\n`;
      const response = await request(app).post("/api/match").type("text/plain").send(visible);

      expect(response.status).toBe(202);
      await flushMicrotasks();
      expect(cvTextExtractor.calls).toHaveLength(1);
      expect(ensureFreshJobPool.calls).toEqual([
        expect.objectContaining({ querySignature: signature, query: expect.objectContaining({ location }) }),
      ]);
      expect(scoreBatch).toHaveBeenCalledTimes(1);
      expect(scoreBatch).toHaveBeenCalledWith(
        visible,
        eligible.map((id) => expect.objectContaining({ id })),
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
      const cvUploadRateLimiter = new FakeCvUploadRateLimiter(
        false,
        new Date("2026-07-24T10:01:00.000Z"),
      );
      const cvTextExtractor = new FakeCvTextExtractor();
      const app = createApp(
        logger,
        buildDeps({ rateLimiter, cvUploadRateLimiter, cvTextExtractor }),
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
      expect(cvUploadRateLimiter.calls).toEqual(["preview"]);
      expect(rateLimiter.calls).toHaveLength(0);
      expect(cvTextExtractor.calls).toHaveLength(0);
    });

    maybeIt("throttles match uploads before reading the CV or reserving a daily attempt", async () => {
      const rateLimiter = new FakeRateLimiter();
      const uploadRateLimiter = new FakeCvUploadRateLimiter(false);
      const cvTextExtractor = new FakeCvTextExtractor();
      const app = createApp(pino({ enabled: false }), buildDeps({
        rateLimiter,
        cvUploadRateLimiter: uploadRateLimiter,
        cvTextExtractor,
      }));

      const response = await request(app)
        .post("/api/match")
        .attach("cv", Buffer.from("not a CV"), {
          filename: "cv.exe",
          contentType: "application/x-msdownload",
        });

      expect(response.status).toBe(429);
      expect(response.body).toEqual({
        error: "Too many CV uploads. Please try again shortly.",
        resetAt: "2026-07-24T10:01:00.000Z",
        code: "MATCH_UPLOAD_RATE_LIMIT",
      });
      expect(uploadRateLimiter.calls).toEqual(["match"]);
      expect(rateLimiter.calls).toHaveLength(0);
      expect(cvTextExtractor.calls).toHaveLength(0);
    });

    maybeIt("reports eligible, sent and evaluated offers through the real batched pipeline", async () => {
      const logger = pino({ enabled: false });
      const jobs = Array.from({ length: 12 }, (_, i) =>
        buildJob({
          id: `job-${i}`,
          title: "Backend Developer",
          location: "Paris",
          description: "Build and maintain APIs.",
        }),
      );
      const batchesReceived: string[][] = [];
      const scoreOffer = (job: Job) => ({
        jobId: job.id,
        score: 70,
        summary: "Good match",
        matchReasons: ["Backend"],
        missingSkills: [],
        seniorityFit: "good",
        redFlags: [],
        rawResponse: null,
      });
      const scoringProvider: ScoringProviderPort = {
        scoreBatch: async (_cvMarkdown, batch) => {
          batchesReceived.push(batch.map((job) => job.id));
          return batch.flatMap<unknown>((job) => {
            if (job.id === "job-8") return [];
            if (job.id === "job-9") return [{ jobId: job.id, score: "invalid" }];
            if (job.id === "job-0") return [scoreOffer(job), scoreOffer(job)];
            return [scoreOffer(job)];
          });
        },
      };
      // The real use case (not FakeScoreMatchCandidates) — exercises the
      // actual relevance filter, chunking, and bounded-concurrency batching
      // (#16) through the full HTTP request lifecycle.
      const scoreMatchCandidates = new ScoreMatchCandidatesUseCase(
        scoringProvider,
        new StubEmbeddingProviderAdapter(),
        new FakeLogger(),
        { candidateLimit: 10, decayDays: 14, roleSimilarityThreshold: 0.25, batchSize: 4 },
      );
      const app = createApp(logger, buildDeps({ jobs, scoreMatchCandidates }));

      const upload = () =>
        request(app)
          .post("/api/match")
          .attach("cv", Buffer.from("%PDF-1.4 fake cv"), {
            filename: "cv.pdf",
            contentType: "application/pdf",
          });
      const postResponse = await upload();

      await flushMicrotasks();

      const getResponse = await request(app).get(
        `/api/match/${postResponse.body.ticketId}`,
      );

      expect(getResponse.status).toBe(200);
      expect(getResponse.body.status).toBe("completed");
      expect(getResponse.body.report).toEqual({ eligible: 12, sent: 10, evaluated: 8 });
      expect(getResponse.body.results).toHaveLength(8);
      expect(getResponse.body.results.map((result: ScoredJob) => result.job.id)).toEqual(
        jobs.slice(0, 8).map((job) => job.id),
      );
      expect(
        (getResponse.body.results as Array<{ score: number }>).every((r) => r.score === 70),
      ).toBe(true);

      expect(batchesReceived.map((batch) => batch.length)).toEqual([4, 4, 2]);

      const next = await upload();
      expect(next.status).toBe(202);
      expect(next.body.remaining).toBe(MAX_MATCH_REQUESTS_PER_DAY - 2);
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
