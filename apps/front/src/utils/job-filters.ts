import type { ContractType, MatchedJob, JobSource, RecencyWindow, RemotePolicy } from '../types/job.js';

export type SortOrder = 'score' | 'date' | 'publication';

export interface JobFilters {
  readonly minScore: number;
  readonly sources: readonly JobSource[];
  readonly contracts: readonly ContractType[];
  readonly remotePolicies: readonly RemotePolicy[];
  readonly recencyWindow: RecencyWindow;
  readonly publicationWindow?: RecencyWindow;
  readonly sortOrder: SortOrder;
}

// Max `daysAgo` (see map-scored-job.ts) a job may have to fall within each
// window — inclusive, since `daysAgo` is already floored to whole days.
const RECENCY_WINDOW_MAX_DAYS_AGO: Readonly<Record<Exclude<RecencyWindow, 'all'>, number>> = {
  '24h': 0,
  '3d': 3,
  '7d': 7,
  '14d': 14
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PUBLICATION_WINDOW_DAYS: Readonly<Record<Exclude<RecencyWindow, 'all'>, number>> = {
  '24h': 1,
  '3d': 3,
  '7d': 7,
  '14d': 14
};

function withinRecencyWindow(daysAgo: number | undefined, window: RecencyWindow): boolean {
  return window === 'all' || (daysAgo !== undefined && daysAgo <= RECENCY_WINDOW_MAX_DAYS_AGO[window]);
}

function publicationTime(job: MatchedJob): number {
  const time = Date.parse(job.publishedAt ?? '');
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

function withinPublicationWindow(job: MatchedJob, window: RecencyWindow, now: number): boolean {
  if (window === 'all') return true;

  const age = now - publicationTime(job);
  return age >= 0 && age <= PUBLICATION_WINDOW_DAYS[window] * MS_PER_DAY;
}

export function filterAndSortJobs(jobs: readonly MatchedJob[], filters: JobFilters, now = Date.now()): MatchedJob[] {
  const filtered = jobs.filter(
    (job) =>
      job.score >= filters.minScore &&
      filters.sources.includes(job.source as JobSource) &&
      filters.contracts.includes(job.contract) &&
      // "Unknown" has no filter chip of its own (PRD §3.5 only lists
      // onsite/hybrid/full-remote) — never hide a job just because its
      // remote policy couldn't be determined.
      (filters.remotePolicies.includes(job.remote) || job.remote === 'Unknown') &&
      withinRecencyWindow(job.daysAgo, filters.recencyWindow) &&
      withinPublicationWindow(job, filters.publicationWindow ?? 'all', now)
  );

  if (filters.sortOrder === 'publication') {
    return filtered.sort((a, b) => publicationTime(b) - publicationTime(a) || 0);
  }
  if (filters.sortOrder === 'date') return filtered.sort((a, b) => a.daysAgo - b.daysAgo);
  return filtered.sort((a, b) => (b.rankingScore ?? b.score) - (a.rankingScore ?? a.score) || b.score - a.score);
}
