import type { MatchedJob } from '../types/job.js';
import type { ApiScoredJob } from '../types/match-api.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysSince(date: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / MS_PER_DAY));
}

export function toMatchedJob(scoredJob: ApiScoredJob, now: Date): MatchedJob {
  return {
    id: scoredJob.job.id,
    title: scoredJob.job.title,
    company: scoredJob.job.company,
    location: scoredJob.job.location,
    contract: scoredJob.job.contractType,
    remote: scoredJob.job.remotePolicy,
    source: scoredJob.job.source,
    score: scoredJob.score,
    daysAgo: daysSince(new Date(scoredJob.job.publishedAt ?? scoredJob.job.fetchedAt), now),
    ...(scoredJob.job.publishedAt !== undefined ? { publishedAt: scoredJob.job.publishedAt } : {}),
    ...(scoredJob.job.salaryMax != null ? { salaryMin: scoredJob.job.salaryMin, salaryMax: scoredJob.job.salaryMax } : {}),
    summary: scoredJob.summary,
    reasons: scoredJob.matchReasons,
    gaps: scoredJob.missingSkills,
    full: scoredJob.job.description,
    url: scoredJob.job.url
  };
}
