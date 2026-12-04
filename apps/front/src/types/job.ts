// Source/contract/remote unions mirror apps/back/src/jobs/domain/job.entity.ts
// and shared/domain/contract-type.ts — the two apps don't share a types
// package, so these are kept in sync by hand.
export type JobSource = "france-travail" | "wttj-rss";
export type ContractType =
  | "CDI"
  | "CDD"
  | "Freelance"
  | "Internship"
  | "Apprenticeship"
  | "Other";
export type RemotePolicy = "Full" | "Hybrid" | "OnSite" | "Unknown";
export type ScoreTier = "high" | "mid" | "low";
// A client-side-only post-filter (issue #27) — "all" (default, no filter) plus
// the four windows the PRD names. Computed from each job's existing
// `daysAgo` (see map-scored-job.ts), never triggers a new fetch.
export type RecencyWindow = "all" | "24h" | "3d" | "7d" | "14d";

export const ALL_SOURCES: readonly JobSource[] = ["france-travail", "wttj-rss"];
export const ALL_CONTRACTS: readonly ContractType[] = [
  "CDI",
  "CDD",
  "Freelance",
  "Internship",
  "Apprenticeship",
  "Other",
];
export const ALL_REMOTE: readonly RemotePolicy[] = ["Full", "Hybrid", "OnSite"];
export const ALL_RECENCY_WINDOWS: readonly RecencyWindow[] = ["all", "24h", "3d", "7d", "14d"];

export interface MatchedJob {
  readonly id: string;
  readonly title: string;
  readonly company: string;
  readonly location: string;
  readonly contract: ContractType;
  readonly remote: RemotePolicy;
  readonly source: string;
  readonly score: number;
  readonly daysAgo: number;
  readonly publishedAt?: string | null;
  readonly salaryMin?: number | null;
  readonly salaryMax?: number | null;
  readonly citation?: string;
  readonly summary: string;
  readonly reasons: readonly string[];
  readonly gaps: readonly string[];
  readonly full: string;
  readonly url: string;
}

const SOURCE_LABELS: Record<JobSource, string> = {
  "france-travail": "France Travail",
  "wttj-rss": "Welcome to the Jungle",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source as JobSource] ?? source;
}

const REMOTE_POLICY_LABELS: Record<RemotePolicy, string> = {
  Full: "Full remote",
  Hybrid: "Hybrid",
  OnSite: "On-site",
  Unknown: "Remote policy unknown",
};

export function remotePolicyLabel(remote: RemotePolicy): string {
  return REMOTE_POLICY_LABELS[remote];
}

const CONTRACT_LABELS: Record<ContractType, string> = {
  CDI: "CDI",
  CDD: "CDD",
  Freelance: "Freelance",
  Internship: "Stage",
  Apprenticeship: "Alternance",
  Other: "Contrat non précisé",
};

export function contractLabel(contract: ContractType): string {
  return CONTRACT_LABELS[contract];
}

const RESULT_REMOTE_LABELS: Record<RemotePolicy, string> = {
  Full: "Intégral",
  Hybrid: "Hybride",
  OnSite: "Sur site",
  Unknown: "Mode non précisé",
};

export function remoteLabel(remote: RemotePolicy): string {
  return RESULT_REMOTE_LABELS[remote];
}

const RECENCY_WINDOW_LABELS: Record<RecencyWindow, string> = {
  all: "Toutes les dates",
  "24h": "Dernières 24 h",
  "3d": "Derniers 3 jours",
  "7d": "Derniers 7 jours",
  "14d": "Derniers 14 jours",
};

export function recencyWindowLabel(window: RecencyWindow): string {
  return RECENCY_WINDOW_LABELS[window];
}

export interface PoolStats {
  readonly total: number;
  readonly refreshedHoursAgo: number;
  readonly bySource: ReadonlyArray<{
    readonly source: JobSource;
    readonly count: number;
  }>;
}

// PRD-mandated tiers (§3.5): green >=75, amber 50-74, red <50 — see docs/design/README.md
export function scoreTier(score: number): ScoreTier {
  if (score >= 75) return "high";
  if (score >= 50) return "mid";
  return "low";
}
