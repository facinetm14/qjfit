import { describe, expect, it } from 'vitest';
import { filterAndSortJobs, type JobFilters } from './job-filters.js';
import type { MatchedJob } from '../types/job.js';

function buildJob(overrides: Partial<MatchedJob> = {}): MatchedJob {
  return {
    id: 'job-1',
    title: 'Backend Engineer',
    company: 'Acme',
    location: 'Paris',
    contract: 'CDI',
    remote: 'Full',
    source: 'wttj-rss',
    score: 80,
    daysAgo: 2,
    summary: 'Great fit',
    reasons: [],
    gaps: [],
    full: '',
    url: '#',
    ...overrides
  };
}

const baseFilters: JobFilters = {
  minScore: 0,
  sources: ['france-travail', 'wttj-rss'],
  contracts: ['CDI', 'CDD', 'Freelance', 'Internship', 'Apprenticeship', 'Other'],
  remotePolicies: ['Full', 'Hybrid', 'OnSite'],
  recencyWindow: 'all',
  sortOrder: 'score'
};

const now = Date.parse('2026-12-04T18:30:00.000Z');
const dayMs = 24 * 60 * 60 * 1000;

describe('filterAndSortJobs', () => {
  it('excludes jobs scoring below the minimum threshold', () => {
    const jobs = [buildJob({ id: '1', score: 90 }), buildJob({ id: '2', score: 40 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, minScore: 50 });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('excludes jobs whose source is not selected', () => {
    const jobs = [buildJob({ id: '1', source: 'wttj-rss' }), buildJob({ id: '2', source: 'france-travail' })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, sources: ['wttj-rss'] });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('excludes jobs whose contract type is not selected', () => {
    const jobs = [buildJob({ id: '1', contract: 'CDI' }), buildJob({ id: '2', contract: 'Freelance' })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, contracts: ['CDI'] });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('excludes jobs whose remote policy is not selected', () => {
    const jobs = [buildJob({ id: '1', remote: 'Full' }), buildJob({ id: '2', remote: 'OnSite' })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, remotePolicies: ['Full'] });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('never filters out a job with an unknown remote policy, even when no chip is selected', () => {
    const jobs = [buildJob({ id: '1', remote: 'Unknown' }), buildJob({ id: '2', remote: 'OnSite' })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, remotePolicies: ['Full'] });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('includes every job when the recency window is "all"', () => {
    const jobs = [buildJob({ id: '1', daysAgo: 0 }), buildJob({ id: '2', daysAgo: 30 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: 'all' });
    expect(result.map((j) => j.id)).toEqual(['1', '2']);
  });

  it('narrows to jobs fetched within the last 24 hours', () => {
    const jobs = [buildJob({ id: '1', daysAgo: 0 }), buildJob({ id: '2', daysAgo: 1 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: '24h' });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('narrows to jobs fetched within the last 3 days, including the boundary', () => {
    const jobs = [buildJob({ id: '1', daysAgo: 3 }), buildJob({ id: '2', daysAgo: 4 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: '3d' });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('narrows to jobs fetched within the last 7 days, including the boundary', () => {
    const jobs = [buildJob({ id: '1', daysAgo: 7 }), buildJob({ id: '2', daysAgo: 8 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: '7d' });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('narrows to jobs fetched within the last 14 days, including the boundary', () => {
    const jobs = [buildJob({ id: '1', daysAgo: 14 }), buildJob({ id: '2', daysAgo: 15 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: '14d' });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('combines the recency window with the other active filters', () => {
    const jobs = [
      buildJob({ id: '1', daysAgo: 1, contract: 'CDI' }),
      buildJob({ id: '2', daysAgo: 1, contract: 'Freelance' }),
      buildJob({ id: '3', daysAgo: 10, contract: 'CDI' })
    ];
    const result = filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: '3d', contracts: ['CDI'] });
    expect(result.map((j) => j.id)).toEqual(['1']);
  });

  it('sorts by score descending by default', () => {
    const jobs = [buildJob({ id: '1', score: 60 }), buildJob({ id: '2', score: 90 }), buildJob({ id: '3', score: 75 })];
    const result = filterAndSortJobs(jobs, baseFilters);
    expect(result.map((j) => j.id)).toEqual(['2', '3', '1']);
  });

  it('sorts by most recent first when sortOrder is date', () => {
    const jobs = [buildJob({ id: '1', daysAgo: 5 }), buildJob({ id: '2', daysAgo: 0 }), buildJob({ id: '3', daysAgo: 2 })];
    const result = filterAndSortJobs(jobs, { ...baseFilters, sortOrder: 'date' });
    expect(result.map((j) => j.id)).toEqual(['2', '3', '1']);
  });

  it('filters by publication independently of collection and keeps unknown dates in the all-dates view', () => {
    const jobs = [
      buildJob({ id: 'recent', daysAgo: 0, publishedAt: '2026-12-04T11:00:00Z', publicationDaysAgo: 0 }),
      buildJob({ id: 'recollected', daysAgo: 0, publishedAt: '2026-11-26T11:00:00Z', publicationDaysAgo: 8 }),
      buildJob({ id: 'unknown', daysAgo: 0 })
    ];
    expect(filterAndSortJobs(jobs, { ...baseFilters, recencyWindow: '24h' }, now)).toEqual(jobs);
    expect(filterAndSortJobs(jobs, { ...baseFilters, publicationWindow: '24h' }, now)).toEqual([jobs[0]]);
  });

  it.each([
    { window: '24h', days: 1 },
    { window: '3d', days: 3 }
  ] as const)('applies the exact rolling $window publication cutoff', ({ window, days }) => {
    const jobs = [
      buildJob({ id: 'below', publishedAt: new Date(now - days * dayMs + 1).toISOString(), publicationDaysAgo: days - 1 }),
      buildJob({ id: 'exact', publishedAt: new Date(now - days * dayMs).toISOString(), publicationDaysAgo: days }),
      buildJob({ id: 'above', publishedAt: new Date(now - days * dayMs - 1).toISOString(), publicationDaysAgo: days }),
      buildJob({ id: 'unknown' }),
      buildJob({ id: 'invalid', publishedAt: 'invalid' })
    ];

    expect(filterAndSortJobs(jobs, { ...baseFilters, publicationWindow: window }, now).map(job => job.id))
      .toEqual(['below', 'exact']);
    expect(filterAndSortJobs(jobs, { ...baseFilters, publicationWindow: 'all' }, now)).toEqual(jobs);
  });

  it('sorts by exact publication time and puts unknown publication dates last', () => {
    const jobs = [
      buildJob({ id: 'unknown', daysAgo: 0 }),
      buildJob({ id: 'morning', publishedAt: '2026-12-03T09:00:00Z' }),
      buildJob({ id: 'evening', publishedAt: '2026-12-03T18:00:00Z' })
    ];
    const result = filterAndSortJobs(jobs, { ...baseFilters, sortOrder: 'publication' });
    expect(result.map((job) => job.id)).toEqual(['evening', 'morning', 'unknown']);
  });
});

it('agrees with the API ranking while keeping the raw score filter', () => {
  const jobs = [
    buildJob({ id: 'strong-older', score: 78, rankingScore: 74 }),
    buildJob({ id: 'weak-recent', score: 55, rankingScore: 54 }),
    buildJob({ id: 'close-newer', score: 76, rankingScore: 76 })
  ];
  const result = filterAndSortJobs(jobs, { ...baseFilters, minScore: 75, sortOrder: 'score' });
  expect(result.map((job) => job.id)).toEqual(['close-newer', 'strong-older']);
});

it('keeps same-title contracts distinct and links to the selected posting', () => {
  const cdi = buildJob({ id: 'perm', contract: 'CDI', source: 'france-travail', url: 'https://example.com/jobs/12345' });
  const cdd = buildJob({ id: 'temp', contract: 'CDD', source: 'wttj-rss', url: 'https://example.com/jobs/78910' });
  const unknown = buildJob({ id: 'unknown', contract: 'Other' });
  const jobs = [cdi, cdd, unknown];
  expect(filterAndSortJobs(jobs, { ...baseFilters, contracts: ['CDI'] })).toEqual([cdi]);
  expect(filterAndSortJobs(jobs, { ...baseFilters, contracts: ['CDD'] })).toEqual([cdd]);
  expect(filterAndSortJobs(jobs, { ...baseFilters, contracts: ['Other'] })).toEqual([unknown]);
});
