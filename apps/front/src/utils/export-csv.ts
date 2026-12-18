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
  if (typeof value === 'number') return String(value);
  // Excel-oriented defense: a quoted tab marks these cells as text. It can
  // remain visible to other CSV readers; this is not universal protection.
  const clean = value.replace(/^\s+/u, prefix => prefix.replace(/[\t\r\n]/g, ''));
  const textMarker = /^[=+@-]/u.test(clean.normalize('NFKC').trimStart());
  const str = textMarker ? `\t${clean}` : clean;
  return textMarker || /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function jobToRow(job: MatchedJob, availability?: OfferAvailability): (string | number)[] {
  return [
    job.score,
    job.title,
    job.company,
    job.location,
    job.contract,
    remotePolicyLabel(job.remote),
    sourceLabel(job.source),
    job.daysAgo,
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
