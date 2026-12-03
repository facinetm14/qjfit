import type { Job } from "@jobs/domain/job.entity.js";
import type { NormalizedJobInput } from "@jobs/domain/normalized-job.entity.js";

export interface JobsRepositoryPort {
  /** Returns a newly created job. A duplicate can enrich an incomplete description without creating a row. */
  createIfNotExists(input: NormalizedJobInput): Promise<Job | null>;
  findMany(): Promise<readonly Job[]>;
}
