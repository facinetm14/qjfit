import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { matchesSearchCriteria } from "@match/domain/match-criteria.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import { PrismaJobsRepository } from "./prisma-jobs.repository.js";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ??
  "postgresql://QJFit:password@localhost:5432/QJFit";

describe("Prisma offer occurrences", () => {
  const prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
  const repository = new PrismaJobsRepository(prisma);
  const companies: string[] = [];
  afterEach(async () => {
    await prisma.job.deleteMany({ where: { company: { in: companies } } });
    companies.length = 0;
  });
  afterAll(() => prisma.$disconnect());

  function posting(key: string): NormalizedJobInput {
    const company = "Employeur fictif " + key;
    companies.push(company);
    return {
      title: "Développeuse backend", company, location: "Paris", contractType: "CDI",
      remotePolicy: "Hybrid", description: "Développer une API PostgreSQL.",
      url: "https://www.welcometothejungle.com/fr/companies/fictive/jobs/" + key,
      source: "france-travail", sourceJobId: key, dedupKey: key, fetchedAt: new Date(),
    };
  }

  it("keeps both source links, uses the still-open source, and excludes only a confirmed closure of every source", async () => {
    const publicId = randomUUID();
    const ft = posting(publicId);
    const wttj = { ...ft, source: "wttj-rss", sourceJobId: "wttj-" + publicId };
    const created = await repository.createIfNotExists(ft);
    expect(created).not.toBeNull();
    const jobId = created!.id;
    expect(await repository.createIfNotExists(wttj)).toBeNull();

    const aliases = await prisma.jobSourceOccurrence.findMany({ where: { jobId }, orderBy: { source: "asc" } });
    expect(aliases).toMatchObject([
      { source: "france-travail", sourceOfferId: ft.sourceJobId, evidence: "LISTING_PRESENT" },
      { source: "wttj-rss", sourceOfferId: wttj.sourceJobId, evidence: "LISTING_PRESENT" },
    ]);
    // Once linked, a later title change must not create another canonical row.
    expect(await repository.createIfNotExists({ ...wttj, title: "Backend confirmé", dedupKey: "new" + publicId })).toBeNull();

    await repository.recordSourceObservation({
      kind: "provider-confirmed-closed", jobId, source: "france-travail",
      sourceOfferId: ft.sourceJobId!, observedAt: Date.now(), publicUrl: null,
    });
    await repository.recordSourceObservation({ kind: "not-observed" });
    expect((await repository.readAvailability([jobId], Date.now())).get(jobId)).toMatchObject({
      status: "active", source: "wttj-rss", url: wttj.url,
    });

    await repository.recordSourceObservation({
      kind: "provider-confirmed-closed", jobId, source: "wttj-rss",
      sourceOfferId: wttj.sourceJobId!, observedAt: Date.now(), publicUrl: null,
    });
    expect((await repository.readAvailability([jobId], Date.now())).get(jobId)).toEqual({ status: "closed" });
    const stillInPool = (await repository.findMany()).find((job) => job.id === jobId);
    expect(stillInPool?.availability).toEqual({ status: "closed" });
    expect(matchesSearchCriteria(stillInPool!, {}, new Date())).toBe(false);
  });

  it("does not claim another source is open without an eligible official link", async () => {
    const key = randomUUID();
    const unsupportedUrl = { ...posting(key), url: "https://outside.example/jobs/" + key, source: "wttj-rss" };
    const created = await repository.createIfNotExists(unsupportedUrl);
    expect(created).not.toBeNull();
    const jobId = created!.id;
    expect((await repository.readAvailability([jobId, "missing"], Date.now())).get(jobId)).toEqual({ status: "unverified" });
    expect((await repository.readAvailability([jobId, "missing"], Date.now())).has("missing")).toBe(false);
    const job = (await repository.findMany()).find((item) => item.id === jobId);
    expect(matchesSearchCriteria(job!, {}, new Date())).toBe(true);
  });
});
