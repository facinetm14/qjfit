import { CreateMatchRequestUseCase } from "./create-match-request.usecase.js";
import { GetMatchTicketUseCase } from "./get-match-ticket.usecase.js";
import { Redis } from "ioredis";
import { RedisMatchTicketStoreAdapter } from "../../infrastructure/adapters/output/match-ticket/redis-match-ticket-store.adapter.js";
import type { MatchAttemptDecision, RateLimiterPort } from "@rate-limiting/application/ports/rate-limiter.port.js";
import type { RateLimitDecision } from "@rate-limiting/domain/rate-limit-decision.entity.js";
import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import type { MatchRequestClaim, MatchTicketStorePort } from "../ports/match-ticket-store.port.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { MatchTicket } from "../../domain/match-ticket.entity.js";
import { deserializeMatchTicket, serializeMatchTicket } from "../../infrastructure/adapters/output/match-ticket/match-ticket.mapper.js";
import type { MatchScoringResult, ScoredJob } from "@scoring/domain/scored-job.entity.js";
import { ScoreMatchCandidatesUseCase } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import type {
  ScoreMatchCandidatesInput,
  ScoreMatchCandidatesPort,
} from "@scoring/application/usecases/score-match-candidates.usecase.js";
import type {
  EnsureFreshJobPoolForSignatureInput,
  EnsureFreshJobPoolForSignaturePort,
} from "@fetch-runs/application/usecases/ensure-fresh-job-pool-for-signature.usecase.js";
import { CV_MAX_FILE_SIZE_BYTES } from "@cv/domain/cv-upload.entity.js";
import { UnsupportedCvFileTypeError } from "@cv/domain/errors/unsupported-cv-file-type.error.js";
import { CvFileTooLargeError } from "@cv/domain/errors/cv-file-too-large.error.js";
import { CvTitleSignalMissingError } from "@cv/domain/errors/cv-title-signal-missing.error.js";
import { MatchRateLimitExceededError } from "@rate-limiting/domain/errors/match-rate-limit-exceeded.error.js";

class FakeRateLimiter implements RateLimiterPort {
  constructor(private readonly decision: RateLimitDecision) {}
  calls: Array<{ ip: string; now: Date }> = [];
  readonly refund = jest.fn(async () => this.decision.remaining + 1);

  async reserve(ip: string, now: Date): Promise<MatchAttemptDecision> {
    this.calls.push({ ip, now });
    return this.decision.allowed
      ? { ...this.decision, allowed: true, refund: this.refund }
      : { ...this.decision, allowed: false };
  }
}

class FakeCvTextExtractor implements CvTextExtractorPort {
  calls: CvFile[] = [];
  constructor(private readonly text = "Backend Developer, Paris, CDI") {}

  async extract(file: CvFile): Promise<string> {
    this.calls.push(file);
    return this.text;
  }
}

class FakeMatchTicketStore implements MatchTicketStorePort {
  tickets = new Map<string, MatchTicket>();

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
  constructor(
    private readonly jobs: readonly Job[] = [],
    private readonly failure?: Error,
  ) {}

  async createIfNotExists(): Promise<Job | null> {
    return null;
  }

  async findMany(): Promise<readonly Job[]> {
    if (this.failure) {
      throw this.failure;
    }
    return this.jobs;
  }
}

class FakeEnsureFreshJobPoolForSignature
  implements EnsureFreshJobPoolForSignaturePort
{
  calls: EnsureFreshJobPoolForSignatureInput[] = [];
  constructor(private readonly failure?: Error) {}

  async execute(input: EnsureFreshJobPoolForSignatureInput): Promise<void> {
    this.calls.push(input);
    if (this.failure) {
      throw this.failure;
    }
  }
}

class FakeScoreMatchCandidates implements ScoreMatchCandidatesPort {
  calls: ScoreMatchCandidatesInput[] = [];
  constructor(private readonly failure?: Error) {}

  async execute(input: ScoreMatchCandidatesInput): Promise<MatchScoringResult> {
    this.calls.push(input);
    if (this.failure) {
      throw this.failure;
    }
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
  errors: Array<{ context: Record<string, unknown>; message: string }> = [];

  error(context: Record<string, unknown>, message: string): void {
    this.errors.push({ context, message });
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

function allowedDecision(): RateLimitDecision {
  return {
    allowed: true,
    remaining: 1,
    resetAt: new Date("2026-07-25T00:00:00.000Z"),
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("CreateMatchRequestUseCase", () => {

  it("uses a single quota reservation and scorer call for concurrent submissions and a replay", async () => {
    const tickets = new FakeMatchTicketStore();
    const limiter = new FakeRateLimiter(allowedDecision());
    const extractor = new FakeCvTextExtractor();
    const scorer = new FakeScoreMatchCandidates();
    const useCase = new CreateMatchRequestUseCase(
      limiter, extractor, tickets, new FakeJobsRepository([buildJob()]),
      new FakeEnsureFreshJobPoolForSignature(), scorer, new FakeLogger(),
    );
    const requestId = "eaf24479-7335-4efa-bb78-c22e8228f85a";
    const input = {
      requestId,
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    } as const;

    const responses = await Promise.all([useCase.execute(input), useCase.execute(input)]);
    await flushMicrotasks();
    const ticketId = responses[0].ticketId;
    expect(ticketId).not.toBe(requestId);
    await expect(useCase.execute(input)).resolves.toEqual({ ticketId });
    await expect(useCase.execute({ ...input, cvFile: { ...input.cvFile, buffer: Buffer.from("another CV") } })).rejects.toThrow("different submission");
    await expect(useCase.execute({ ...input, criteria: { targetRole: "Data Engineer" } })).rejects.toThrow("different submission");
    expect(responses.map((response) => response.ticketId)).toEqual([ticketId, ticketId]);
    expect(limiter.calls).toHaveLength(1);
    expect(extractor.calls).toHaveLength(1);
    expect(scorer.calls).toHaveLength(1);
    expect(await tickets.get(ticketId)).toMatchObject({ status: "completed" });
  });
  it.each([true, false])("reopens scores and skills without saving CV excerpts (verified evidence: %s)", async (hasEvidence) => {
    const redis = new Redis({ lazyConnect: true });
    const records = new Map<string, string>();
    jest.spyOn(redis, "get").mockImplementation(async (key) => records.get(String(key)) ?? null);
    jest.spyOn(redis, "set").mockImplementation(async (key, value) => {
      records.set(String(key), String(value));
      return "OK";
    });
    const tickets = new RedisMatchTicketStoreAdapter(redis);
    const job = buildJob({ description: "Build APIs with TypeScript." });
    const excerpt = "Maintenu trois API en TypeScript.";
    const verified = { skill: "TypeScript", level: "Confirmé", excerpt };
    const scores = new ScoreMatchCandidatesUseCase(
      { scoreBatch: async () => [{
        jobId: job.id,
        score: 80,
        summary: `Expérience en développement d'API. « ${excerpt} »`,
        matchReasons: ["TypeScript", excerpt],
        missingSkills: ["Kubernetes", excerpt],
        seniorityFit: `good: ${excerpt}`,
        redFlags: [excerpt],
        skillEvidence: hasEvidence ? [verified] : [],
      }] },
      { embed: async () => [1] },
      new FakeLogger(),
      { candidateLimit: 1, decayDays: 14, roleSimilarityThreshold: 0.25, batchSize: 1 },
    );
    const create = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      tickets,
      new FakeJobsRepository([job]),
      new FakeEnsureFreshJobPoolForSignature(),
      scores,
      new FakeLogger(),
    );

    const { ticketId } = await create.execute({
      cvMarkdown: `Backend Developer\n${excerpt}`,
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });
    await flushMicrotasks();

    const live = await new GetMatchTicketUseCase(tickets).execute(ticketId);
    expect(live).toMatchObject({
      status: "completed",
      results: [{ job: { id: job.id }, score: 80 }],
    });
    expect(live).toHaveProperty("skillEvidenceByJob", hasEvidence ? { [job.id]: [verified] } : {});
    expect(JSON.parse(records.get(`match-ticket:v2:${ticketId}`)!)).not.toHaveProperty("skillEvidenceByJob");
    expect(records.get(`match-ticket:v2:${ticketId}`)).not.toContain(excerpt);
    const reopened = await new GetMatchTicketUseCase(new RedisMatchTicketStoreAdapter(redis)).execute(ticketId);
    expect(reopened).toMatchObject({
      status: "completed",
      results: [{
        score: 80,
        summary: expect.stringContaining("Expérience en développement d'API."),
        matchReasons: expect.arrayContaining(["TypeScript"]),
        missingSkills: expect.arrayContaining(["Kubernetes"]),
      }],
    });
    expect(reopened).not.toHaveProperty("skillEvidenceByJob");
  });

  it.each([
    { sent: 0, capacityBlocked: false, expected: { status: "completed", results: [], remaining: 2 } },
    { sent: 0, capacityBlocked: true, expected: {
      status: "failed",
      error: "The scoring provider is unavailable. Please try again.",
      remaining: 2,
    } },
    { sent: 1, capacityBlocked: false, expected: {
      status: "failed",
      error: "The scoring provider is unavailable. Please try again.",
      remaining: 2,
    } },
  ])("returns an attempt when no scores are usable and $sent offers were sent (capacity refusal: $capacityBlocked)", async ({ sent, capacityBlocked, expected }) => {
    const tickets = new FakeMatchTicketStore();
    const rateLimiter = new FakeRateLimiter(allowedDecision());
    const useCase = new CreateMatchRequestUseCase(
      rateLimiter,
      new FakeCvTextExtractor(),
      tickets,
      new FakeJobsRepository(),
      new FakeEnsureFreshJobPoolForSignature(),
      { execute: async () => ({ results: [], report: { eligible: sent, sent, evaluated: 0 }, ...(capacityBlocked ? { capacityBlocked: true as const } : {}) }) },
      new FakeLogger(),
    );

    const { ticketId } = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });

    await flushMicrotasks();
    expect(await tickets.get(ticketId)).toMatchObject(expected);
    expect(rateLimiter.refund).toHaveBeenCalledTimes(1);
  });

  it("uses documented direct months for the local signature of the corrected role", async () => {
    const ensureFreshJobPool = new FakeEnsureFreshJobPoolForSignature();
    const scorer = new FakeScoreMatchCandidates();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      new FakeMatchTicketStore(),
      new FakeJobsRepository([buildJob()]),
      ensureFreshJobPool, scorer, new FakeLogger(),
    );
    const cvMarkdown = [
      "Backend Engineer",
      "## Expériences professionnelles",
      "### Backend Engineer, 2024-01 – 2024-12",
      "### Data Engineer, 2016-01 – 2023-12",
    ].join("\n");
    const now = new Date("2026-07-24T10:00:00.000Z");
    for (const targetRole of ["Backend Engineer", "Data Engineer"]) {
      await useCase.execute({ cvMarkdown, criteria: { targetRole }, ip: "203.0.113.5", now });
      await flushMicrotasks();
    }
    expect(ensureFreshJobPool.calls.map(call => call.querySignature)).toEqual([
      "sources-v2:title:backend-engineer|exp:junior",
      "sources-v2:title:data-engineer|exp:senior",
    ]);
    expect(ensureFreshJobPool.calls.map(call => call.query)).toEqual([
      { targetRole: "Backend Engineer", location: null, contractTypes: [] },
      { targetRole: "Data Engineer", location: null, contractTypes: [] },
    ]);
    expect(scorer.calls.map(call => call.cvContext.seniority)).toEqual([
      { minYears: 1, maxYears: null },
      { minYears: 8, maxYears: null },
    ]);
  });

  it("uses the submitted fixed minimum over the CV and keeps it in restored results", async () => {
    const tickets = new FakeMatchTicketStore();
    const scorer = new FakeScoreMatchCandidates();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      tickets,
      new FakeJobsRepository([
        buildJob({ id: "published-range", salaryMin: 40000, salaryMax: 47000 }),
        buildJob({ id: "below-minimum", salaryMin: 42000, salaryMax: 42000 }),
        buildJob({ id: "unpublished-salary" }),
      ]),
      new FakeEnsureFreshJobPoolForSignature(),
      scorer,
      new FakeLogger(),
    );

    const { ticketId } = await useCase.execute({
      cvMarkdown: "Backend Developer, Paris, CDI\nSalaire souhaité : 50 k€",
      criteria: { minimumSalary: 45000 },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });

    await flushMicrotasks();
    expect(scorer.calls).toHaveLength(1);
    expect(scorer.calls[0]).toMatchObject({
      cvContext: { salaryFloor: 45000 },
      preferences: { minimumSalary: 45000 },
      jobs: [{ id: "published-range", salaryMin: 40000, salaryMax: 47000 }],
    });
    const completed = await tickets.get(ticketId);
    expect(completed?.status).toBe("completed");
    expect(deserializeMatchTicket(serializeMatchTicket(completed!))).toMatchObject({
      report: { eligible: 1, appliedMinimumSalary: 45000 },
      results: [{ job: { id: "published-range" } }],
    });
  });

  it("returns a ticket id immediately without waiting for the candidate lookup", async () => {
    const matchTicketStore = new FakeMatchTicketStore();
    const jobsRepository = new FakeJobsRepository([buildJob()]);
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      matchTicketStore,
      jobsRepository,
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );

    const result = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });

    expect(typeof result.ticketId).toBe("string");
    const ticket = await matchTicketStore.get(result.ticketId);
    expect(ticket?.status).toBe("pending");
  });

  it("returns the rate limiter's post-consumption remaining count", async () => {
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter({
        allowed: true,
        remaining: 1,
        resetAt: new Date("2026-07-25T00:00:00.000Z"),
      }),
      new FakeCvTextExtractor(),
      new FakeMatchTicketStore(),
      new FakeJobsRepository([buildJob()]),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );

    const result = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });

    expect(result.remaining).toBe(1);
  });

  it("eventually completes the ticket with scored results from the pool, using the parsed CV context", async () => {
    const matchTicketStore = new FakeMatchTicketStore();
    const jobs = [buildJob()];
    const scoreMatchCandidates = new FakeScoreMatchCandidates();
    const ensureFreshJobPoolForSignature = new FakeEnsureFreshJobPoolForSignature();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor("Backend Developer, Paris, CDI"),
      matchTicketStore,
      new FakeJobsRepository(jobs),
      ensureFreshJobPoolForSignature,
      scoreMatchCandidates,
      new FakeLogger(),
    );

    const { ticketId } = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });
    await flushMicrotasks();

    const ticket = await matchTicketStore.get(ticketId);
    expect(ticket).toMatchObject({
      status: "completed",
      results: [{ job: jobs[0], score: 80 }],
    });
    expect(scoreMatchCandidates.calls[0]?.jobs).toEqual(jobs);
    expect(scoreMatchCandidates.calls[0]?.cvContext).toMatchObject({
      targetRole: "Backend Developer",
      location: "Paris",
      contractTypes: ["CDI"],
    });
    expect(scoreMatchCandidates.calls[0]?.cvMarkdown).toBe("Backend Developer, Paris, CDI");
    expect(ensureFreshJobPoolForSignature.calls).toEqual([
      {
        querySignature: "sources-v2:title:backend-developer|mobility:paris|contract:cdi",
        now: new Date("2026-07-24T10:00:00.000Z"),
        query: {
          targetRole: "Backend Developer",
          location: "Paris",
          contractTypes: ["CDI"],
        },
      },
    ]);
  });

  const reviewedCv = "Backend Developer\r\n\r\n  Skills: ASP.NET  and Node.js\r\n";

  it.each([
    {
      details: "contact details",
      contacts: "visitor@example.com  +33 (0)6 12 34 56 78  https://example.com/cv  portfolio.dev",
      expected: "      ",
    },
    { details: "no contact details", contacts: "", expected: "" },
  ])("preserves reviewed CV formatting while handling $details for scoring", async ({ contacts, expected }) => {
    const scoreMatchCandidates = new FakeScoreMatchCandidates();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      new FakeMatchTicketStore(),
      new FakeJobsRepository([buildJob()]),
      new FakeEnsureFreshJobPoolForSignature(),
      scoreMatchCandidates,
      new FakeLogger(),
    );

    await useCase.execute({
      cvMarkdown: reviewedCv + contacts,
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });

    await flushMicrotasks();
    expect(scoreMatchCandidates.calls[0]?.cvMarkdown).toBe(reviewedCv + expected);
  });

  it("rejects oversized reviewed text before reserving a match attempt", async () => {
    const rateLimiter = new FakeRateLimiter({
      ...allowedDecision(),
      allowed: false,
    });
    const useCase = new CreateMatchRequestUseCase(
      rateLimiter,
      new FakeCvTextExtractor(),
      new FakeMatchTicketStore(),
      new FakeJobsRepository(),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );
    const paragraph = "Backend Developer\nBuilt internal tools for the support team.\n\n";
    const reviewedCv = paragraph.repeat(Math.ceil((CV_MAX_FILE_SIZE_BYTES + 1) / paragraph.length));

    await expect(
      useCase.execute({
        cvMarkdown: reviewedCv,
        ip: "203.0.113.5",
        now: new Date("2026-07-24T10:00:00.000Z"),
      }),
    ).rejects.toThrow(CvFileTooLargeError);

    expect(rateLimiter.calls).toHaveLength(0);
  });

  it("marks the ticket failed when ensuring the job pool is fresh throws", async () => {
    const matchTicketStore = new FakeMatchTicketStore();
    const logger = new FakeLogger();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      matchTicketStore,
      new FakeJobsRepository([buildJob()]),
      new FakeEnsureFreshJobPoolForSignature(new Error("fetch failed, no cache")),
      new FakeScoreMatchCandidates(),
      logger,
    );

    const { ticketId } = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });
    await flushMicrotasks();

    const ticket = await matchTicketStore.get(ticketId);
    expect(ticket).toMatchObject({
      status: "failed",
      error: "Match processing failed. Please try again.",
    });
  });

  it("marks the ticket failed when the candidate lookup throws", async () => {
    const matchTicketStore = new FakeMatchTicketStore();
    const logger = new FakeLogger();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      matchTicketStore,
      new FakeJobsRepository([], new Error("pool unavailable")),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      logger,
    );

    const { ticketId } = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });
    await flushMicrotasks();

    const ticket = await matchTicketStore.get(ticketId);
    expect(ticket).toMatchObject({
      status: "failed",
      error: "Match processing failed. Please try again.",
    });
    expect(logger.errors).toHaveLength(1);
  });

  it("marks the ticket failed when scoring itself throws", async () => {
    const matchTicketStore = new FakeMatchTicketStore();
    const logger = new FakeLogger();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(allowedDecision()),
      new FakeCvTextExtractor(),
      matchTicketStore,
      new FakeJobsRepository([buildJob()]),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(new Error("scoring provider unavailable")),
      logger,
    );

    const { ticketId } = await useCase.execute({
      cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
      ip: "203.0.113.5",
      now: new Date("2026-07-24T10:00:00.000Z"),
    });
    await flushMicrotasks();

    const ticket = await matchTicketStore.get(ticketId);
    expect(ticket).toMatchObject({
      status: "failed",
      error: "Match processing failed. Please try again.",
    });
  });

  it("rejects an oversized file before consuming the rate limit or extracting text", async () => {
    const rateLimiter = new FakeRateLimiter(allowedDecision());
    const cvTextExtractor = new FakeCvTextExtractor();
    const useCase = new CreateMatchRequestUseCase(
      rateLimiter,
      cvTextExtractor,
      new FakeMatchTicketStore(),
      new FakeJobsRepository(),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );

    await expect(
      useCase.execute({
        cvFile: {
          buffer: Buffer.alloc(CV_MAX_FILE_SIZE_BYTES + 1),
          mimeType: "application/pdf",
        },
        ip: "203.0.113.5",
        now: new Date("2026-07-24T10:00:00.000Z"),
      }),
    ).rejects.toThrow(CvFileTooLargeError);

    expect(rateLimiter.calls).toHaveLength(0);
    expect(cvTextExtractor.calls).toHaveLength(0);
  });

  it("rejects an unsupported file type before consuming the rate limit", async () => {
    const rateLimiter = new FakeRateLimiter(allowedDecision());
    const useCase = new CreateMatchRequestUseCase(
      rateLimiter,
      new FakeCvTextExtractor(),
      new FakeMatchTicketStore(),
      new FakeJobsRepository(),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );

    await expect(
      useCase.execute({
        cvFile: { buffer: Buffer.from("data"), mimeType: "image/png" },
        ip: "203.0.113.5",
        now: new Date("2026-07-24T10:00:00.000Z"),
      }),
    ).rejects.toThrow(UnsupportedCvFileTypeError);

    expect(rateLimiter.calls).toHaveLength(0);
  });

  it("rejects a CV with no title phrase and no tech-stack keywords, without creating a ticket", async () => {
    const rateLimiter = new FakeRateLimiter(allowedDecision());
    const matchTicketStore = new FakeMatchTicketStore();
    const useCase = new CreateMatchRequestUseCase(
      rateLimiter,
      new FakeCvTextExtractor("Lorem ipsum dolor sit amet."),
      matchTicketStore,
      new FakeJobsRepository(),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );

    await expect(
      useCase.execute({
        cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
        ip: "203.0.113.5",
        now: new Date("2026-07-24T10:00:00.000Z"),
      }),
    ).rejects.toThrow(CvTitleSignalMissingError);

    expect(matchTicketStore.tickets.size).toBe(0);
  });

  it("throws when the daily rate limit is exceeded, without creating a ticket", async () => {
    const deniedDecision: RateLimitDecision = {
      allowed: false,
      remaining: 0,
      resetAt: new Date("2026-07-25T00:00:00.000Z"),
    };
    const cvTextExtractor = new FakeCvTextExtractor();
    const matchTicketStore = new FakeMatchTicketStore();
    const useCase = new CreateMatchRequestUseCase(
      new FakeRateLimiter(deniedDecision),
      cvTextExtractor,
      matchTicketStore,
      new FakeJobsRepository(),
      new FakeEnsureFreshJobPoolForSignature(),
      new FakeScoreMatchCandidates(),
      new FakeLogger(),
    );

    await expect(
      useCase.execute({
        cvFile: { buffer: Buffer.from("cv"), mimeType: "application/pdf" },
        ip: "203.0.113.5",
        now: new Date("2026-07-24T10:00:00.000Z"),
      }),
    ).rejects.toThrow(MatchRateLimitExceededError);

    expect(cvTextExtractor.calls).toHaveLength(0);
    expect(matchTicketStore.tickets.size).toBe(0);
  });
});
