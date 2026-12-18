import type { SalaryOrigin } from "@shared/domain/salary-origin.js";
import type { ContractType, RemotePolicy } from "./job.entity.js";

export interface NormalizedJobInput {
  readonly title: string;
  readonly company: string;
  readonly location: string;
  readonly contractType: ContractType;
  readonly remotePolicy: RemotePolicy;
  readonly description: string;
  readonly url: string;
  readonly source: string;
  readonly sourceJobId: string | null;
  readonly dedupKey: string;
  readonly fetchedAt: Date;
  readonly publishedAt?: Date | null;
  readonly salaryLabel?: string;
  readonly salaryOrigin?: SalaryOrigin;
  readonly salaryMin?: number | null;
  readonly salaryMax?: number | null;
}
