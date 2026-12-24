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

  it("quarantines France Travail and mixed-source history without deleting it", async () => {
    const publicId = randomUUID();
    const ft = posting(publicId);
    // Seed historical rows directly; a withdrawn source cannot enter the live connector path.
    const historical = await prisma.job.create({ data: ft });
    await prisma.jobSourceOccurrence.create({ data: { jobId: historical.id, source: "france-travail", sourceOfferId: publicId, evidence: "LISTING_PRESENT", observedAt: new Date(), publicUrl: "https://candidat.francetravail.fr/offres/recherche/detail/ABC123" } });
    expect((await repository.findMany()).find(job => job.id === historical.id)).toBeUndefined();
    expect((await repository.readAvailability([historical.id], Date.now())).has(historical.id)).toBe(false);
    const wttj = { ...ft, source: "wttj-rss", sourceJobId: "wttj-" + publicId };
    const created = await repository.createIfNotExists(wttj);
    expect(created).not.toBeNull();
    expect((await repository.findMany()).find(job => job.id === created!.id)).toMatchObject({source: "wttj-rss"});
    expect((await repository.readAvailability([created!.id], Date.now())).get(created!.id)).toMatchObject({status: "active", source: "wttj-rss"});
    expect(await prisma.job.findUnique({ where: { id: historical.id } })).not.toBeNull();
  });

  it("excludes a retained-source canonical row that has mixed withdrawn provenance", async () => {
    const publicId = randomUUID();
    const mixed = { ...posting(publicId), source: "wttj-rss" };
    const historical = await prisma.job.create({ data: mixed });
    await prisma.jobSourceOccurrence.create({ data: {
      jobId: historical.id, source: "france-travail", sourceOfferId: publicId,
      evidence: "LISTING_PRESENT", observedAt: new Date(),
    } });
    expect((await repository.findMany()).find(job => job.id === historical.id)).toBeUndefined();
    expect((await repository.readAvailability([historical.id], Date.now())).has(historical.id)).toBe(false);
    expect(await repository.createIfNotExists({ ...mixed, publishedAt: new Date(), description: "Updated WTTJ content" })).toBeNull();
    expect(await prisma.job.findUnique({ where: { id: historical.id } })).toMatchObject({ description: mixed.description, publishedAt: null });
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
