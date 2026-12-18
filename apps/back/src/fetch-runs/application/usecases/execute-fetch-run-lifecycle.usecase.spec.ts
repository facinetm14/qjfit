import { FranceTravailConnector } from "../../infrastructure/adapters/output/connectors/france-travail/france-travail.connector.js";
import type { FranceTravailAuthClient } from "../../infrastructure/adapters/output/connectors/france-travail/france-travail-auth.client.js";
import { ExecuteFetchRunLifecycleUseCase } from "./execute-fetch-run-lifecycle.usecase.js";
import { NormalizeAndPersistJobsUseCase } from "@jobs/application/usecases/normalize-and-persist-jobs.usecase.js";
import type { FetchRunsRepositoryPort } from "../ports/fetch-runs-repository.port.js";
import type {
  CreateFetchLogInput,
  FetchLogsRepositoryPort,
} from "../ports/fetch-logs-repository.port.js";
import type { JobsRepositoryPort } from "@jobs/application/ports/jobs-repository.port.js";
import type {
  FetchSourcePort,
  FetchSourceResult,
} from "../ports/fetch-source.port.js";
import type { LoggerPort } from "@shared/application/ports/logger.port.js";
import type {
  FetchLog,
  FetchRun,
} from "../../domain/fetch-run.entity.js";
import type { Job } from "@jobs/domain/job.entity.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import type { RawJob } from "@shared/domain/raw-job.entity.js";

class FakeFetchRunsRepository implements FetchRunsRepositoryPort {
  public run: FetchRun;

  constructor() {
    const now = new Date("2026-05-23T12:00:00.000Z");
    this.run = {
      id: "run-1",
      status: "pending",
      querySignature: null,
      startedAt: null,
      endedAt: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  async createPending(querySignature: string | null): Promise<FetchRun> {
    this.run = { ...this.run, querySignature };
    return this.run;
  }

  async findMostRecentCompleted(): Promise<FetchRun | null> {
    return null;
  }

  async markRunning(runId: string, startedAt: Date): Promise<FetchRun> {
    this.run = { ...this.run, id: runId, status: "running", startedAt };
    return this.run;
  }

  async markCompleted(runId: string, endedAt: Date): Promise<FetchRun> {
    this.run = { ...this.run, id: runId, status: "completed", endedAt };
    return this.run;
  }

  async markFailed(runId: string, endedAt: Date): Promise<FetchRun> {
    this.run = { ...this.run, id: runId, status: "failed", endedAt };
    return this.run;
  }
}

class FakeFetchLogsRepository implements FetchLogsRepositoryPort {
  public readonly logs: CreateFetchLogInput[] = [];

  async create(input: CreateFetchLogInput): Promise<FetchLog> {
    this.logs.push(input);
    return { id: `log-${this.logs.length}`, createdAt: new Date(), ...input };
  }
}

class FakeJobsRepository implements JobsRepositoryPort {
  private readonly dedupKeys = new Set<string>();
  public readonly created: NormalizedJobInput[] = [];

  async createIfNotExists(input: NormalizedJobInput): Promise<Job | null> {
    if (this.dedupKeys.has(input.dedupKey)) {
      return null;
    }

    this.dedupKeys.add(input.dedupKey);
    this.created.push(input);
    return {
      id: `job-${this.created.length}`,
      title: input.title,
      company: input.company,
      location: input.location,
      contractType: input.contractType,
      remotePolicy: input.remotePolicy,
      description: input.description,
      url: input.url,
      source: input.source,
      sourceJobId: input.sourceJobId,
      dedupKey: input.dedupKey,
      fetchedAt: input.fetchedAt,
    };
  }

  async findMany(): Promise<readonly Job[]> {
    return [];
  }
}

function buildRawJob(overrides: Partial<RawJob> = {}): RawJob {
  return {
    source: "fake-source",
    sourceJobId: "job-1",
    title: "Backend Engineer",
    company: "Acme",
    location: "Paris",
    description: "desc",
    url: "https://example.com/job-1",
    publishedAt: new Date("2026-05-01T00:00:00.000Z"),
    raw: {},
    ...overrides,
  };
}

class SucceedingFetchSource implements FetchSourcePort {
  readonly source = "succeeding-source";

  async fetch(): Promise<FetchSourceResult> {
    return {
      jobs: [
        buildRawJob({
          source: this.source,
          sourceJobId: "job-1",
          url: "https://example.com/job-1",
        }),
        // Same title/company/location as above -> deduped by NormalizeAndPersistJobsUseCase.
        buildRawJob({
          source: this.source,
          sourceJobId: "job-1-dup",
          url: "https://example.com/job-1-dup",
        }),
      ],
    };
  }
}

class FailingFetchSource implements FetchSourcePort {
  readonly source = "failing-source";

  async fetch(): Promise<FetchSourceResult> {
    throw new Error("connector unreachable");
  }
}

class FakeLogger implements LoggerPort {
  public readonly errors: Array<{
    context: Record<string, unknown>;
    message: string;
  }> = [];

  error(context: Record<string, unknown>, message: string): void {
    this.errors.push({ context, message });
  }
}

describe("ExecuteFetchRunLifecycleUseCase (integration)", () => {
  it("persists and dedups jobs from a succeeding source while isolating a failing source's error", async () => {
    const fetchRunsRepository = new FakeFetchRunsRepository();
    const fetchLogsRepository = new FakeFetchLogsRepository();
    const jobsRepository = new FakeJobsRepository();
    const logger = new FakeLogger();
    const normalizeAndPersistJobs = new NormalizeAndPersistJobsUseCase(
      jobsRepository,
    );
    const lifecycle = new ExecuteFetchRunLifecycleUseCase(
      fetchRunsRepository,
      fetchLogsRepository,
      [new SucceedingFetchSource(), new FailingFetchSource()],
      normalizeAndPersistJobs,
      logger,
    );

    await lifecycle.execute();

    expect(jobsRepository.created).toHaveLength(1);
    expect(fetchRunsRepository.run.status).toBe("completed");

    const successLog = fetchLogsRepository.logs.find(
      (log) => log.source === "succeeding-source",
    );
    const failureLog = fetchLogsRepository.logs.find(
      (log) => log.source === "failing-source",
    );

    expect(successLog).toMatchObject({ status: "success", fetched: 2 });
    expect(failureLog).toMatchObject({
      status: "failed",
      message: "connector unreachable",
    });

    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0]?.message).toBe("Fetch source failed");
    expect(logger.errors[0]?.context).toMatchObject({
      runId: fetchRunsRepository.run.id,
      source: "failing-source",
    });
  });

  it.each(["http", "network", "json"] as const)(
    "discards France Travail's partial batch and logs a later %s failure without stopping other sources",
    async (failure) => {
      const fetchRunsRepository = new FakeFetchRunsRepository();
      const fetchLogsRepository = new FakeFetchLogsRepository();
      const jobsRepository = new FakeJobsRepository();
      const logger = new FakeLogger();
      const networkError = new TypeError("fetch failed: ECONNRESET");
      const jsonError = new SyntaxError("invalid page JSON");
      const expectedMessage = {
        http: "France Travail request failed with status 503",
        network: networkError.message,
        json: jsonError.message,
      }[failure];
      const requestedRanges: Array<string | null> = [];
      const connector = new FranceTravailConnector(
        {
          baseUrl: "https://api.test",
          pageSize: 1,
          maxRetries: 3,
          sleep: async () => {},
          fetcher: async (url) => {
            const range = new URL(url).searchParams.get("range");
            requestedRanges.push(range);
            if (range === "0-0") {
              return {
                ok: true,
                status: 206,
                headers: {
                  get: (name) =>
                    name === "Content-Range" ? "offres 0-0/2" : null,
                },
                json: async () => ({
                  resultats: [{
                    id: "ft-first-page",
                    intitule: "Unrelated France Travail offer",
                    origineOffre: { urlOrigine: "https://example.com/ft-first" },
                  }],
                }),
              };
            }
            if (failure === "network") {
              throw networkError;
            }
            return {
              ok: failure === "json",
              status: failure === "json" ? 206 : 503,
              headers: { get: () => null },
              json: async () => { throw jsonError; },
            };
          },
        },
        { getAccessToken: async () => "fake-token" } as FranceTravailAuthClient,
      );
      const lifecycle = new ExecuteFetchRunLifecycleUseCase(
        fetchRunsRepository,
        fetchLogsRepository,
        [connector, new SucceedingFetchSource()],
        new NormalizeAndPersistJobsUseCase(jobsRepository),
        logger,
      );

      const run = await lifecycle.execute();

      expect(requestedRanges).toEqual([
        "0-0",
        ...Array<string>(failure === "network" ? 4 : 1).fill("1-1"),
      ]);
      expect(run.status).toBe("completed");
      expect(jobsRepository.created.map(({ source }) => source)).toEqual([
        "succeeding-source",
      ]);
      expect(fetchLogsRepository.logs).toEqual([
        { runId: run.id, source: "france-travail", status: "failed", message: expectedMessage, fetched: 0 },
        { runId: run.id, source: "succeeding-source", status: "success", message: null, fetched: 2 },
      ]);
    },
  );

  it("records the query signature on the run and returns the completed run", async () => {
    const fetchRunsRepository = new FakeFetchRunsRepository();
    const fetchLogsRepository = new FakeFetchLogsRepository();
    const jobsRepository = new FakeJobsRepository();
    const logger = new FakeLogger();
    const normalizeAndPersistJobs = new NormalizeAndPersistJobsUseCase(
      jobsRepository,
    );
    const lifecycle = new ExecuteFetchRunLifecycleUseCase(
      fetchRunsRepository,
      fetchLogsRepository,
      [new SucceedingFetchSource()],
      normalizeAndPersistJobs,
      logger,
    );

    const run = await lifecycle.execute("title:backend-developer");

    expect(run.status).toBe("completed");
    expect(run.querySignature).toBe("title:backend-developer");
  });

  it("marks the run as failed, instead of completed, when every source fails", async () => {
    const fetchRunsRepository = new FakeFetchRunsRepository();
    const fetchLogsRepository = new FakeFetchLogsRepository();
    const jobsRepository = new FakeJobsRepository();
    const logger = new FakeLogger();
    const normalizeAndPersistJobs = new NormalizeAndPersistJobsUseCase(
      jobsRepository,
    );
    const lifecycle = new ExecuteFetchRunLifecycleUseCase(
      fetchRunsRepository,
      fetchLogsRepository,
      [new FailingFetchSource(), new FailingFetchSource()],
      normalizeAndPersistJobs,
      logger,
    );

    await lifecycle.execute();

    expect(jobsRepository.created).toHaveLength(0);
    expect(fetchRunsRepository.run.status).toBe("failed");

    const aggregateFailureLog = logger.errors.find(
      (entry) => entry.message === "All fetch sources failed; marking run as failed",
    );
    expect(aggregateFailureLog?.context).toMatchObject({
      runId: fetchRunsRepository.run.id,
    });
  });
});
