import type { MatchedJob } from '../types/job.js';
import type { ApiMatchTicket, ApiScoredJob, ApiSkillEvidence } from '../types/match-api.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function daysSince(date: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / MS_PER_DAY));
}

export function toMatchedJob(
  scoredJob: ApiScoredJob,
  now: Date,
  skillEvidence?: readonly ApiSkillEvidence[],
  appliedMinimumSalary?: number
): MatchedJob {
  const publishedAt = scoredJob.job.publishedAt;
  return {
    id: scoredJob.job.id,
    title: scoredJob.job.title,
    company: scoredJob.job.company,
    location: scoredJob.job.location,
    contract: scoredJob.job.contractType,
    remote: scoredJob.job.remotePolicy,
    source: scoredJob.job.source,
    score: scoredJob.score,
    rankingScore: scoredJob.rankingScore,
    daysAgo: daysSince(new Date(scoredJob.job.fetchedAt), now),
    ...(publishedAt ? { publishedAt, publicationDaysAgo: daysSince(new Date(publishedAt), now) } : {}),
    ...(scoredJob.job.conditionsVersion ? { conditionsVersion: scoredJob.job.conditionsVersion } : {}),
    ...(scoredJob.job.salaryLabel ? { salaryLabel: scoredJob.job.salaryLabel } : {}),
    ...(scoredJob.job.salaryMin != null ? { salaryMin: scoredJob.job.salaryMin } : {}),
    ...(scoredJob.job.salaryMax != null ? { salaryMax: scoredJob.job.salaryMax } : {}),
    ...(appliedMinimumSalary === undefined ? {} : { appliedMinimumSalary }),
    summary: scoredJob.summary,
    reasons: scoredJob.matchReasons,
    ...(skillEvidence === undefined ? {} : { skillEvidence }),
    gaps: scoredJob.missingSkills,
    full: scoredJob.job.description,
    url: scoredJob.job.url
  };
}

export function toMatchedJobs(ticket: Extract<ApiMatchTicket, { status: 'completed' }>, now: Date): MatchedJob[] {
  const evidenceByJob = ticket.skillEvidenceByJob;
  return ticket.results.map((job) =>
    toMatchedJob(
      job,
      now,
      evidenceByJob === undefined ? undefined : evidenceByJob[job.job.id] ?? [],
      ticket.report?.appliedMinimumSalary
    )
  );
}
