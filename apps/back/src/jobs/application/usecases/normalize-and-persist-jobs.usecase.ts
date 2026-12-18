import { inject, injectable } from "inversify";
import type { RawJob } from "@shared/domain/raw-job.entity.js";
import type { JobsRepositoryPort } from "../ports/jobs-repository.port.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";
import { buildDedupKey } from "@jobs/domain/normalization.js";
import { annualSalary, workMode } from "@jobs/domain/job-search-metadata.js";
import { PORT_TYPES } from "@shared/application/tokens.js";

export interface NormalizePersistResult {
  readonly created: number;
  readonly skipped: number;
}

export interface NormalizeAndPersistJobsPort {
  execute(rawJobs: readonly RawJob[]): Promise<NormalizePersistResult>;
}

@injectable()
export class NormalizeAndPersistJobsUseCase implements NormalizeAndPersistJobsPort {
  constructor(
    @inject(PORT_TYPES.JobsRepository)
    private readonly jobsRepository: JobsRepositoryPort,
  ) {}

  async execute(rawJobs: readonly RawJob[]): Promise<NormalizePersistResult> {
    let created = 0;
    let skipped = 0;

    for (const rawJob of rawJobs) {
      const normalized = this.normalize(rawJob);
      const persisted = await this.jobsRepository.createIfNotExists(normalized);

      if (persisted) {
        created += 1;
      } else {
        skipped += 1;
      }
    }

    return { created, skipped };
  }

  private normalize(rawJob: RawJob): NormalizedJobInput {
    const title = rawJob.title.trim() || "Unknown";
    const company = rawJob.company.trim() || "Unknown";
    const location = rawJob.location.trim() || "Unknown";
    const salaryLabel = rawJob.salaryLabel?.trim();
    const publishedSalary = salaryLabel && salaryLabel.length <= 400 ? salaryLabel : undefined;

    return {
      title,
      company,
      location,
      contractType: rawJob.contractType ?? "Other",
      remotePolicy: workMode(rawJob.description),
      ...(rawJob.publishedAt ? { publishedAt: rawJob.publishedAt } : {}),
      ...(publishedSalary ? { salaryLabel: publishedSalary, salaryOrigin: rawJob.salaryOrigin ?? "unknown", ...annualSalary(publishedSalary) } : {}),
      description: rawJob.description.trim(),
      url: rawJob.url.trim(),
      source: rawJob.source,
      sourceJobId: rawJob.sourceJobId,
      dedupKey: buildDedupKey(title, company, location),
      fetchedAt: rawJob.publishedAt ?? new Date(),
    };
  }
}
