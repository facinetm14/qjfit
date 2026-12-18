import { toDomainJob } from "./job.mapper.js";

describe("toDomainJob", () => {
  it("maps a Prisma job record to the domain Job shape, dropping persistence-only fields", () => {
    const record = {
      id: "job-1",
      title: "Backend Engineer",
      company: "Acme",
      location: "Paris",
      contractType: "CDI",
      remotePolicy: "Hybrid",
      description: "desc",
      url: "https://example.com",
      source: "wttj",
      sourceJobId: "src-1",
      dedupKey: "dedup-1",
      publishedAt: new Date("2026-04-28T00:00:00.000Z"),
      salaryLabel: "Annuel de 50000 Euros à 70000 Euros",
      salaryMin: 50000,
      salaryMax: 70000,
      experienceMin: 2,
      experienceMax: 5,
      fetchedAt: new Date("2026-05-01T00:00:00.000Z"),
      createdAt: new Date("2026-05-01T00:00:00.000Z"),
      updatedAt: new Date("2026-05-02T00:00:00.000Z"),
    };

    const job = toDomainJob(record);

    expect(job).toEqual({
      id: "job-1",
      title: "Backend Engineer",
      company: "Acme",
      location: "Paris",
      contractType: "CDI",
      remotePolicy: "Hybrid",
      description: "desc",
      url: "https://example.com",
      source: "wttj",
      sourceJobId: "src-1",
      dedupKey: "dedup-1",
      fetchedAt: record.fetchedAt,
      publishedAt: record.publishedAt,
      salaryLabel: "Annuel de 50000 Euros à 70000 Euros",
      salaryMin: 50000,
      salaryMax: 70000,
      conditionsVersion: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(job).not.toHaveProperty("createdAt");
  });
});
