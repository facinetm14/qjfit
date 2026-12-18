import { jobConditionsVersion } from "@jobs/domain/salary-evidence.js";
import type {
  ContractType,
  Job,
  RemotePolicy,
} from "@jobs/domain/job.entity.js";

interface PrismaJobRecord {
  readonly id: string;
  readonly title: string;
  readonly company: string;
  readonly location: string;
  readonly contractType: string;
  readonly remotePolicy: string;
  readonly description: string;
  readonly url: string;
  readonly source: string;
  readonly sourceJobId: string | null;
  readonly dedupKey: string;
  readonly fetchedAt: Date;
  readonly publishedAt?: Date | null;
  readonly salaryLabel?: string | null;
  readonly salaryMin?: number | null;
  readonly salaryMax?: number | null;
}

export function toDomainJob(record: PrismaJobRecord): Job {
  return {
    id: record.id,
    title: record.title,
    company: record.company,
    location: record.location,
    contractType: record.contractType as ContractType,
    remotePolicy: record.remotePolicy as RemotePolicy,
    description: record.description,
    url: record.url,
    source: record.source,
    sourceJobId: record.sourceJobId,
    dedupKey: record.dedupKey,
    fetchedAt: record.fetchedAt,
    publishedAt: record.publishedAt ?? null,
    ...(record.salaryLabel ? { salaryLabel: record.salaryLabel } : {}),
    salaryMin: record.salaryMin ?? null,
    salaryMax: record.salaryMax ?? null,
    conditionsVersion: jobConditionsVersion(record),
  };
}
