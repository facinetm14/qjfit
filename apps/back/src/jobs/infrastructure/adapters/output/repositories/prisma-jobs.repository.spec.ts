// Integration tests against a real Postgres instance (see docker-compose.yml's
// `db` service, or CI's Postgres service container) — a mocked PrismaClient
// only proves this code calls a mock the way the test expects, not that
// Prisma/Postgres actually behave that way (e.g. that a unique-constraint
// violation really is error code P2002).
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaJobsRepository } from "./prisma-jobs.repository.js";
import { NormalizeAndPersistJobsUseCase } from "@jobs/application/usecases/normalize-and-persist-jobs.usecase.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import { ScoreMatchCandidatesUseCase } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import { StubEmbeddingProviderAdapter } from "@scoring/infrastructure/adapters/output/embedding/stub-embedding-provider.adapter.js";
import { StubScoringProviderAdapter } from "@scoring/infrastructure/adapters/output/stub-scoring-provider.adapter.js";
import type { RawJob } from "@shared/domain/raw-job.entity.js";
import { matchesSearchCriteria } from "@match/domain/match-criteria.js";
import { CreateMatchRequestUseCase } from "@match/application/usecases/create-match-request.usecase.js";
import type { ScoreMatchCandidatesInput } from "@scoring/application/usecases/score-match-candidates.usecase.js";
import type { MatchCriteria } from "@match/domain/match-criteria.js";

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://QJFit:password@localhost:5432/QJFit";

function buildInput(
  overrides: Partial<NormalizedJobInput> = {},
): NormalizedJobInput {
  const unique = randomUUID();
  return {
    title: "Backend Engineer",
    company: "Acme",
    location: "Paris",
    contractType: "Other",
    remotePolicy: "Unknown",
    description: "desc",
    url: `https://example.com/job-${unique}`,
    source: `integration-test-${unique}`,
    sourceJobId: unique,
    dedupKey: `dedup-${unique}`,
    fetchedAt: new Date("2026-05-01T00:00:00.000Z"),
    ...overrides,
  };
}

describe("PrismaJobsRepository (integration)", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  const repo = new PrismaJobsRepository(prisma);
  const createdSources: string[] = [];

  afterEach(async () => {
    if (createdSources.length > 0) {
      await prisma.job.deleteMany({
        where: { source: { in: createdSources } },
      });
      createdSources.length = 0;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a job when nothing matches its dedupKey or (source, sourceJobId)", async () => {
    const input = buildInput();
    createdSources.push(input.source);

    const job = await repo.createIfNotExists(input);

    expect(job).toMatchObject({
      title: input.title,
      company: input.company,
      source: input.source,
      dedupKey: input.dedupKey,
    });
  });

  it("preserves different offers that only share a dedupKey", async () => {
    const input = buildInput();
    createdSources.push(input.source);
    await repo.createIfNotExists(input);

    const duplicateSource = `integration-test-${randomUUID()}`;
    createdSources.push(duplicateSource);
    const duplicate = await repo.createIfNotExists({
      ...input,
      source: duplicateSource,
      sourceJobId: randomUUID(),
      url: `https://example.com/job-${randomUUID()}`,
    });

    expect(duplicate).not.toBeNull();
    const stored = await prisma.job.findMany({
      where: { source: duplicateSource },
    });
    expect(stored).toHaveLength(1);
  });


  it("preserves CDI and CDD source links and keeps an ambiguous missing contract unknown", async () => {
    const permanent = buildInput({ contractType: "CDI", url: `https://employer.example/jobs/${randomUUID()}` });
    const fixedTerm = buildInput({
      dedupKey: permanent.dedupKey,
      contractType: "CDD",
      url: `https://employer.example/jobs/${randomUUID()}`,
    });
    const unknown = buildInput({ dedupKey: permanent.dedupKey, contractType: "Other", url: "https://employer.example/careers" });
    const batch = [permanent, fixedTerm, unknown];
    createdSources.push(...batch.map((offer) => offer.source));

    for (const offer of batch) expect(await repo.createIfNotExists(offer)).not.toBeNull();
    for (const offer of batch) expect(await repo.createIfNotExists(offer)).toBeNull();

    const pool = (await repo.findMany()).filter((job) => createdSources.includes(job.source));
    expect(pool).toHaveLength(3);
    for (const offer of batch) {
      expect(pool).toContainEqual(expect.objectContaining({
        contractType: offer.contractType, source: offer.source, url: offer.url,
      }));
    }
  });

  it.each(["known first", "unknown first"])("links an omitted type only on an unambiguous specific application (%s)", async (order) => {
    const application = `https://employer.example/careers/jobs/${randomUUID()}`;
    const known = buildInput({ contractType: "CDI", url: application });
    const unknown = buildInput({
      contractType: "Other",
      url: `${application}?utm_source=partner`,
      dedupKey: known.dedupKey,
    });
    createdSources.push(known.source, unknown.source);
    const [first, second] = order === "known first" ? [known, unknown] : [unknown, known];
    expect(await repo.createIfNotExists(first!)).not.toBeNull();
    expect(await repo.createIfNotExists(second!)).toBeNull();
    expect(await repo.createIfNotExists(first!)).toBeNull();
    expect(await repo.createIfNotExists(second!)).toBeNull();
    const pool = (await repo.findMany()).filter((job) => createdSources.includes(job.source));
    expect(pool).toMatchObject([{ contractType: "CDI" }]);
  });

  it("does not choose between incompatible contracts sharing one application page", async () => {
    const url = `https://employer.example/jobs/${randomUUID()}`;
    const permanent = buildInput({ contractType: "CDI", url });
    const fixedTerm = buildInput({ contractType: "CDD", url, dedupKey: permanent.dedupKey });
    const unknown = buildInput({ contractType: "Other", url, dedupKey: permanent.dedupKey });
    const batch = [permanent, fixedTerm, unknown];
    createdSources.push(...batch.map((offer) => offer.source));
    for (const offer of batch) expect(await repo.createIfNotExists(offer)).not.toBeNull();
    for (const offer of batch) expect(await repo.createIfNotExists(offer)).toBeNull();
    expect((await repo.findMany()).filter((job) => createdSources.includes(job.source))).toHaveLength(3);
  });

  it("keeps an identical anonymous recollection stable but does not collapse different descriptions", async () => {
    const input = buildInput({ sourceJobId: null, url: "https://employer.example/careers" });
    createdSources.push(input.source);
    expect(await repo.createIfNotExists(input)).not.toBeNull();
    expect(await repo.createIfNotExists({ ...input, description: "Different missions" })).not.toBeNull();
    expect(await repo.createIfNotExists(input)).toBeNull();
    expect((await repo.findMany()).filter((job) => job.source === input.source)).toHaveLength(2);
  });

  it("returns null and creates nothing when (source, sourceJobId) already exists, even under a different dedupKey", async () => {
    const input = buildInput();
    createdSources.push(input.source);
    await repo.createIfNotExists(input);

    const duplicate = await repo.createIfNotExists({
      ...input,
      dedupKey: `dedup-${randomUUID()}`,
      url: `https://example.com/job-${randomUUID()}`,
    });

    expect(duplicate).toBeNull();
  });

  it.each([
    ["same", "Vos missions :\nCDI à Paris."],
    ["same", "Vos missions :\nSalaire selon expérience."],
    ["other", ""],
  ])(
    "admits an incomplete offer on the next match after enrichment by the %s source",
    async (sourceKind, descriptionBeforeEnrichment) => {
      const input = buildInput({
        title: "Consultant technique",
        description: descriptionBeforeEnrichment,
        url: `https://employer.example/jobs/${randomUUID()}`,
      });
      const offer: RawJob = {
        ...input,
        company: `Acme ${randomUUID()}`,
        publishedAt: input.fetchedAt,
        raw: null,
      };
      const updatedSource = sourceKind === "same" ? offer.source : `integration-test-${randomUUID()}`;
      createdSources.push(offer.source, updatedSource);
      const persist = new NormalizeAndPersistJobsUseCase(repo);
      const score = new ScoreMatchCandidatesUseCase(
        new StubScoringProviderAdapter(),
        new StubEmbeddingProviderAdapter(),
        { error: jest.fn() },
        { batchSize: 1, candidateLimit: 1, decayDays: 14, roleSimilarityThreshold: 0.25 },
      );
      const readOffers = async () =>
        (await repo.findMany()).filter((job) => createdSources.includes(job.source));
      const match = async () => score.execute({
        jobs: await readOffers(),
        cvContext: {
          targetRole: "Développeur backend",
          techStack: ["Python"],
          seniority: null,
          location: null,
          excludedKeywords: [],
          contractTypes: [],
          salaryFloor: null,
        },
        cvMarkdown: "Développeur backend Python",
        now: new Date("2026-05-02T00:00:00.000Z"),
      });

      expect(await persist.execute([offer])).toEqual({ created: 1, skipped: 0 });
      const initialOffers = await readOffers();
      expect(initialOffers).toHaveLength(1);
      expect((await match()).results).toEqual([]);

      const description = "Développer des API en Python.";
      expect(await persist.execute([{
        ...offer,
        title: sourceKind === "same" ? "Consultant technique confirmé" : offer.title,
        source: updatedSource,
        description,
        publishedAt: null,
      }])).toEqual({ created: 0, skipped: 1 });
      await persist.execute([offer]);

      expect(await readOffers()).toEqual([{ ...initialOffers[0], description }]);
      expect((await match()).results).toMatchObject([{ job: { id: initialOffers[0]!.id, description } }]);
    },
  );

  it("uses the original publication date after recollection and only excludes undated offers with a window", async () => {
    const now = new Date("2026-05-05T12:00:00.000Z");
    const originalPublication = new Date("2026-05-02T10:00:00.000Z");
    const old = buildInput({
      publishedAt: originalPublication,
      fetchedAt: new Date("2026-05-02T11:00:00.000Z"),
    });
    const recent = buildInput({ publishedAt: new Date("2026-05-05T06:00:00.000Z"), fetchedAt: now });
    const unknown = buildInput({ fetchedAt: now });
    createdSources.push(old.source, recent.source, unknown.source);

    const oldJob = await repo.createIfNotExists(old);
    const recentJob = await repo.createIfNotExists(recent);
    const unknownJob = await repo.createIfNotExists(unknown);
    expect(oldJob).not.toBeNull();
    expect(recentJob).not.toBeNull();
    expect(unknownJob).not.toBeNull();
    expect(await repo.createIfNotExists({
      ...old,
      fetchedAt: now,
      publishedAt: now,
    })).toBeNull();

    const scorerInputs: ScoreMatchCandidatesInput[] = [];
    let complete: (() => void) | undefined;
    let fail: ((error: Error) => void) | undefined;
    const markCompleted = jest.fn(async () => { complete?.(); });
    const markFailed = jest.fn(async (_id: string, message: string) => { fail?.(new Error(message)); });
    const match = new CreateMatchRequestUseCase(
      { reserve: async () => ({
        allowed: true,
        remaining: 1,
        resetAt: now,
        refund: async () => 2,
      }) },
      { extract: jest.fn() },
      {
        createPending: jest.fn(),
        claimRequest: jest.fn(async () => { throw new Error("Unexpected keyed submission in this fixture"); }),
        discardClaim: jest.fn(async () => {}),
        markCompleted,
        markFailed,
        get: async () => null,
      },
      {
        createIfNotExists: (input) => repo.createIfNotExists(input),
        findMany: async () => (await repo.findMany()).filter((job) =>
          createdSources.includes(job.source),
        ),
      },
      { execute: async () => {} },
      { execute: async (input) => {
        scorerInputs.push(input);
        return {
          results: [],
          report: { eligible: input.jobs.length, sent: 0, evaluated: 0 },
        };
      } },
      { error: jest.fn() },
    );
    const cvMarkdown = "Backend Developer, Paris, CDI";

    const submit = async (criteria?: MatchCriteria) => {
      const finished = new Promise<void>((resolve, reject) => {
        complete = resolve;
        fail = reject;
      });
      await Promise.all([
        match.execute({ ip: "192.0.2.1", now, cvMarkdown, ...(criteria ? { criteria } : {}) }),
        finished,
      ]);
    };
    await submit({ publishedWithinHours: 48 });
    await submit();

    expect(markFailed).not.toHaveBeenCalled();
    expect(markCompleted).toHaveBeenCalledTimes(2);
    expect(scorerInputs).toHaveLength(2);
    expect(scorerInputs[0]?.jobs.map((job) => job.id)).toEqual([recentJob!.id]);
    const allOffers = scorerInputs[1]?.jobs ?? [];
    expect(allOffers).toHaveLength(3);
    expect(allOffers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: oldJob!.id, publishedAt: originalPublication }),
      expect.objectContaining({ id: recentJob!.id, publishedAt: recent.publishedAt }),
      expect.objectContaining({ id: unknownJob!.id, publishedAt: null }),
    ]));
  });

  it("preserves the published pay label even when it cannot satisfy a fixed annual minimum", async () => {
    const input = buildInput({ contractType: "CDI" });
    createdSources.push(input.source);
    const offer: RawJob = {
      ...input,
      publishedAt: new Date("2026-05-01T00:00:00.000Z"),
      raw: null,
    };
    const persist = new NormalizeAndPersistJobsUseCase(repo);
    const exactDate = new Date("2026-05-02T00:00:00.000Z");
    const findOffer = async () => (await repo.findMany()).find((job) => job.source === input.source)!;
    const sourceSalary = "40 000 à 47 000 € fixes par an";

    expect(await persist.execute([{ ...offer, salaryLabel: ` ${sourceSalary} ` }])).toEqual({ created: 1, skipped: 0 });
    const first = await findOffer();
    expect(first).toMatchObject({ salaryLabel: sourceSalary, salaryMin: 40000, salaryMax: 47000 });
    expect(matchesSearchCriteria(first, { minimumSalary: 45000 }, exactDate)).toBe(true);
    expect(matchesSearchCriteria(first, { minimumSalary: 47000 }, exactDate)).toBe(true);
    expect(matchesSearchCriteria(first, { minimumSalary: 50000 }, exactDate)).toBe(false);

    expect(await persist.execute([offer])).toEqual({ created: 0, skipped: 1 });
    expect(await findOffer()).toMatchObject({ id: first.id, salaryLabel: sourceSalary, salaryMax: 47000 });

    for (const salaryLabel of [
      "42 000 € fixes par an + prime de 8 000 €",
      "45 000 € fixes par an (estimation)",
      "500–700 € / jour",
      "Forfait de 2 000 €",
    ]) {
      expect(await persist.execute([{ ...offer, salaryLabel }])).toEqual({ created: 0, skipped: 1 });
      const refreshed = await findOffer();
      expect(refreshed).toMatchObject({ id: first.id, salaryLabel });
      expect(matchesSearchCriteria(refreshed, {}, exactDate)).toBe(true);
      expect(matchesSearchCriteria(refreshed, { minimumSalary: 45000 }, exactDate)).toBe(false);
    }
  });

  it("allows only one winner when two concurrent requests race to create the same job", async () => {
    const input = buildInput();
    createdSources.push(input.source);

    const [first, second] = await Promise.all([
      repo.createIfNotExists(input),
      repo.createIfNotExists(input),
    ]);

    const results = [first, second];
    expect(results.filter((result) => result !== null)).toHaveLength(1);
    expect(results.filter((result) => result === null)).toHaveLength(1);
  });

  it("enriches the incomplete row when it wins a concurrent insert", async () => {
    const incomplete = buildInput({ description: "" });
    const description = "Développer des API en Python.";
    createdSources.push(incomplete.source);
    const delayedClient = new PrismaClient({
      datasources: { db: { url: TEST_DATABASE_URL } },
    });
    delayedClient.$use(async (params, next) => {
      if (params.model === "Job" && params.action === "create") {
        expect(await repo.createIfNotExists(incomplete)).not.toBeNull();
      }
      return next(params);
    });

    try {
      const delayedRepo = new PrismaJobsRepository(delayedClient);
      expect(await delayedRepo.createIfNotExists({ ...incomplete, description })).toBeNull();
      const stored = await prisma.job.findMany({ where: { source: incomplete.source } });
      expect(stored).toMatchObject([{ description }]);
    } finally {
      await delayedClient.$disconnect();
    }
  });

  it("propagates unexpected errors instead of silently swallowing them as null", async () => {
    const unreachable = new PrismaClient({
      datasources: {
        db: { url: "postgresql://QJFit:password@localhost:59999/QJFit" },
      },
    });
    const brokenRepo = new PrismaJobsRepository(unreachable);

    await expect(brokenRepo.createIfNotExists(buildInput())).rejects.toThrow();

    await unreachable.$disconnect();
  });

  it("findMany returns every job in the pool, including newly created ones", async () => {
    const input = buildInput();
    createdSources.push(input.source);
    await repo.createIfNotExists(input);

    const jobs = await repo.findMany();

    expect(jobs.some((job) => job.source === input.source)).toBe(true);
  });
});
