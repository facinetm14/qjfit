import type { OfferAvailability } from "./source-occurrence.js";
import type { ContractType } from "@shared/domain/contract-type.js";

export type { ContractType } from "@shared/domain/contract-type.js";

export type RemotePolicy = "Full" | "Hybrid" | "OnSite" | "Unknown";

export interface Job {
  readonly id: string;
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
  readonly salaryMin?: number | null;
  readonly salaryMax?: number | null;
  /** Stable identifier for the selected public terms, independent of recollection. */
  readonly conditionsVersion?: string;
  readonly availability?: OfferAvailability;
}
