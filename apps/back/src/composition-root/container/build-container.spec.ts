import type { Logger } from "pino";
import { buildContainer } from "./build-container.js";
import { ExecuteFetchRunLifecycleUseCase } from "@fetch-runs/application/usecases/execute-fetch-run-lifecycle.usecase.js";
import { ScoreMatchCandidatesUseCase } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import { FetchRunScheduler } from "@fetch-runs/infrastructure/adapters/input/scheduler/fetch-run-scheduler.js";
import { PreviewCvTextUseCase } from "@cv/application/usecases/preview-cv-text.usecase.js";
import { RedisCvUploadRateLimiterAdapter } from "@rate-limiting/infrastructure/adapters/output/redis-cv-upload-rate-limiter.adapter.js";
import type { RateLimiterPort } from "@rate-limiting/application/ports/rate-limiter.port.js";
import type { FetchRunsRepositoryPort } from "@fetch-runs/application/ports/fetch-runs-repository.port.js";
import type { FetchSourcePort } from "@fetch-runs/application/ports/fetch-source.port.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { ScoringProviderPort } from "@scoring/application/ports/scoring-provider.port.js";
import { loadConfig, type AppConfig } from "../config.js";
import { TYPES } from "./types.js";

function buildConfig(): AppConfig {
  return {
    DATABASE_URL: "postgresql://QJFit:password@db:5432/QJFit",
    REDIS_URL: "redis://localhost:6379",
    NODE_ENV: "test",
    PORT: 3000,
    CORS_ORIGIN: "http://localhost:5173",
    WTTJ_RSS_ENABLED: true,
    WTTJ_RSS_FEED_URL: "https://wttj.example/rss",
    SCORING_CANDIDATE_LIMIT: 50,
    SCORING_DECAY_DAYS: 14,
    ROLE_SIMILARITY_THRESHOLD: 0.25,
    SCORING_BATCH_SIZE: 50,
    SCORING_SINGLE_BATCH: false,
    SCORING_CAPACITY_MODE: "legacy",
    SCORING_CAPACITY_AFTERNOON_RESERVE: false,
    SCORING_CAPACITY_IP_QUOTA: false,
    OPENROUTER_API_KEY: "test-key",
    OPENROUTER_MODEL: "minimax/minimax-m3:free",
    OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
  };
}

function buildLogger() {
  return {
    error: jest.fn(),
    info: jest.fn(),
  } as unknown as Logger;
}

describe("buildContainer", () => {
  it("sends the first 50 of 80 eligible offers in one call on the public deployment", async () => {
    const config = loadConfig({
      DATABASE_URL: "postgresql://QJFit:password@db:5432/QJFit",
      REDIS_URL: "redis://localhost:6379",
      PORT: "3000",
      CORS_ORIGIN: "http://localhost:5173",
      OPENROUTER_API_KEY: "test-key",
      SCORING_CANDIDATE_LIMIT: "80",
      SCORING_BATCH_SIZE: "50",
      SCORING_SINGLE_BATCH: "true",
    });
    const jobs: readonly Job[] = Array.from({ length: 80 }, (_, index) => ({
      id: `job-${index}`,
      title: "Backend Engineer",
      company: "Acme",
      location: "Paris",
      contractType: "CDI",
      remotePolicy: "Full",
      description: "Build APIs using TypeScript.",
      url: `https://example.com/job-${index}`,
      source: "wttj-rss",
      sourceJobId: `FT-${index}`,
      dedupKey: `dedup-${index}`,
      fetchedAt: new Date(Date.UTC(2026, 6, 1, 0, index)),
    }));
    const scoreBatch = jest.fn(async (_cvMarkdown: string, _jobs: readonly Job[]) => []);
    const container = buildContainer(config, buildLogger());
    container.rebind<ScoringProviderPort>(TYPES.ScoringProvider).toConstantValue({ scoreBatch });

    const scoring = await container.get<ScoreMatchCandidatesUseCase>(TYPES.ScoreMatchCandidatesUseCase).execute({
      cvContext: {
        targetRole: null,
        techStack: ["TypeScript"],
        seniority: null,
        location: null,
        excludedKeywords: [],
        contractTypes: [],
        salaryFloor: null,
      },
      cvMarkdown: "## EXPERIENCE",
      jobs,
      now: new Date("2026-07-24T00:00:00.000Z"),
    });

    expect(scoring.report).toEqual({ eligible: 80, sent: 50, evaluated: 0 });
    expect(scoreBatch).toHaveBeenCalledTimes(1);
    expect(scoreBatch.mock.calls[0]?.[1]).toEqual([...jobs].reverse().slice(0, 50));
  });

  it("never binds France Travail even when legacy credentials are present", () => {
    const container = buildContainer(loadConfig({
      DATABASE_URL: "postgresql://QJFit:password@db:5432/QJFit",
      REDIS_URL: "redis://localhost:6379", PORT: "3000", CORS_ORIGIN: "http://localhost:5173",
      OPENROUTER_API_KEY: "test-key", FRANCE_TRAVAIL_CLIENT_ID: "legacy-id",
      FRANCE_TRAVAIL_CLIENT_SECRET: "legacy-placeholder", WTTJ_RSS_ENABLED: "true", WTTJ_RSS_FEED_URL: "https://wttj.example/rss",
    }), buildLogger());
    expect(container.getAll<FetchSourcePort>(TYPES.FetchSource).map(source => source.source)).toEqual(["wttj-rss"]);
  });

  it("starts with no live feed configured and keeps its dependency graph resolvable", () => {
    const container = buildContainer({ ...buildConfig(), WTTJ_RSS_ENABLED: false }, buildLogger());
    expect(container.isBound(TYPES.FetchSource)).toBe(false);
    expect(container.get(TYPES.ExecuteFetchRunLifecycleUseCase)).toBeInstanceOf(ExecuteFetchRunLifecycleUseCase);
  });

  it("wires the fetch-run scheduler with its full dependency graph", () => {
    const container = buildContainer(buildConfig(), buildLogger());

    const scheduler = container.get(TYPES.FetchRunScheduler);

    expect(scheduler).toBeInstanceOf(FetchRunScheduler);
    expect(
      container.get(TYPES.ExecuteFetchRunLifecycleUseCase),
    ).toBeInstanceOf(ExecuteFetchRunLifecycleUseCase);
    expect(container.getAll<FetchSourcePort>(TYPES.FetchSource)).toHaveLength(
      1,
    );
    expect(
      container.get(TYPES.ScoreMatchCandidatesUseCase),
    ).toBeInstanceOf(ScoreMatchCandidatesUseCase);
    expect(container.get(TYPES.PreviewCvTextUseCase)).toBeInstanceOf(
      PreviewCvTextUseCase,
    );
    expect(container.get(TYPES.CvUploadRateLimiter)).toBeInstanceOf(
      RedisCvUploadRateLimiterAdapter,
    );
  });

  it("keeps the existing quota unless self-hosted runtime is explicitly selected", async () => {
    const legacy = buildContainer(buildConfig(), buildLogger());
    const unlimited = buildContainer({
      ...buildConfig(), SCORING_CAPACITY_MODE: "self-hosted",
    }, buildLogger());
    const activeQuota = buildContainer({
      ...buildConfig(), SCORING_CAPACITY_MODE: "self-hosted", SCORING_CAPACITY_IP_QUOTA: true,
    }, buildLogger());
    const limiter = unlimited.get<RateLimiterPort>(TYPES.RateLimiter);
    expect(legacy.get<RateLimiterPort>(TYPES.RateLimiter).constructor).toBe(activeQuota.get<RateLimiterPort>(TYPES.RateLimiter).constructor);
    expect(limiter.constructor).not.toBe(legacy.get<RateLimiterPort>(TYPES.RateLimiter).constructor);

    const now = new Date();
    const decision = await limiter.reserve("192.0.2.1", now);
    expect(decision.allowed).toBe(true);
    expect(decision.remaining).toBeUndefined();
    if (decision.allowed) await expect(decision.refund(now)).resolves.toBeUndefined();
    expect(unlimited.get(TYPES.CvUploadRateLimiter)).toBeInstanceOf(RedisCvUploadRateLimiterAdapter);
  });

  it("resolves every dependency as a singleton across the graph", () => {
    const container = buildContainer(buildConfig(), buildLogger());

    expect(
      container.get<FetchRunsRepositoryPort>(TYPES.FetchRunsRepository),
    ).toBe(container.get<FetchRunsRepositoryPort>(TYPES.FetchRunsRepository));
    const capacity = container.get(TYPES.ScoringCapacity);
    expect(capacity).toMatchObject({ inspect: expect.any(Function) });
    expect(container.get(TYPES.ScoringCapacity)).toBe(capacity);
    expect(container.get(TYPES.FetchRunScheduler)).toBe(
      container.get(TYPES.FetchRunScheduler),
    );
  });
});
