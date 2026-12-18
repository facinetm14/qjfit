import { remotePolicyLabel, sourceLabel, type MatchedJob } from '../types/job.js';

import { availableOfferLink, type OfferAvailability } from './offer-availability.js';

const HEADERS = [
  'Score',
  'Title',
  'Company',
  'Location',
  'Contract',
  'Remote',
  'Source',
  'Days Since Posted',
  'Match Reasons',
  'Missing Skills',
  'Summary',
  'URL'
];

function csvEscape(value: string | number): string {
  const str = String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function jobToRow(job: MatchedJob, availability?: OfferAvailability): string[] {
  return [
    String(job.score),
    job.title,
    job.company,
    job.location,
    job.contract,
    remotePolicyLabel(job.remote),
    sourceLabel(job.source),
    String(job.daysAgo),
    job.reasons.join('; '),
    job.gaps.join('; '),
    job.summary,
    availableOfferLink(availability)?.href ?? ''
  ];
}

export function jobsToCsv(jobs: readonly MatchedJob[], availability?: ReadonlyMap<string, OfferAvailability>): string {
  const rows = [HEADERS, ...jobs.map(job => jobToRow(job, availability?.get(job.id)))];
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}
