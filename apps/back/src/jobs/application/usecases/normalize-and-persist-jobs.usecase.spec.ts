import { NormalizeAndPersistJobsUseCase } from "./normalize-and-persist-jobs.usecase";
import type { JobsRepositoryPort } from "../ports/jobs-repository.port.js";
import type { Job } from "@jobs/domain/job.entity.js";
import { findMatchingOffer } from "@jobs/domain/job-identity.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import type { RawJob } from "@shared/domain/raw-job.entity.js";

class FakeJobsRepository implements JobsRepositoryPort {
  private readonly seen: Job[] = [];

  async createIfNotExists(input: NormalizedJobInput): Promise<Job | null> {
    if (findMatchingOffer(this.seen.filter((job) => job.dedupKey === input.dedupKey), input)) {
      return null;
    }

    const job: Job = {
      id: `job-${this.seen.length}`,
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
      ...(input.publishedAt ? { publishedAt: input.publishedAt } : {}),
    };
    this.seen.push(job);
    return job;
  }

  async findMany(): Promise<readonly Job[]> {
    return this.seen;
  }
}

describe("NormalizeAndPersistJobsUseCase", () => {
  it("keeps ambiguous cross-source matches with omitted contract separate", async () => {
    const repo = new FakeJobsRepository();
    const usecase = new NormalizeAndPersistJobsUseCase(repo);
    const rawJobs: RawJob[] = [
      {
        source: "france-travail",
        sourceJobId: "ft-1",
        title: "Backend Engineer",
        company: "Acme",
        location: "Paris",
        description: "desc",
        url: "https://example.com/ft-1",
        publishedAt: new Date("2026-05-01T00:00:00.000Z"),
        raw: {},
      },
      {
        source: "wttj-rss",
        sourceJobId: "wttj-1",
        title: "Backend Engineer",
        company: "Acme",
        location: "Paris",
        description: "desc",
        url: "https://example.com/wttj-1",
        publishedAt: new Date("2026-05-01T00:00:00.000Z"),
        raw: {},
      },
    ];
    const result = await usecase.execute(rawJobs);
    expect(result.created).toBe(2);
    expect(result.skipped).toBe(0);
    expect(await repo.findMany()).toMatchObject([{ contractType: "Other" }, { contractType: "Other" }]);
  });
});
