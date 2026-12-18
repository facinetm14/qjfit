import { createSSRApp } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { describe, expect, it } from 'vitest';
import ResultCard from './ResultCard.vue';
import type { ApiScoredJob } from '../types/match-api.js';
import { toMatchedJob } from '../utils/map-scored-job.js';

const offer: ApiScoredJob = {
  job: {
    id: 'offer-1',
    title: 'Développeur backend',
    company: 'Entreprise fictive',
    location: 'Paris',
    contractType: 'CDI',
    remotePolicy: 'Hybrid',
    description: 'Développer une API.',
    url: 'https://example.test/offer',
    source: 'france-travail',
    sourceJobId: 'f-1',
    dedupKey: 'fixture-1',
    fetchedAt: '2026-05-01T00:00:00.000Z',
  },
  score: 80,
  summary: 'Bonne correspondance.',
  matchReasons: [],
  missingSkills: [],
  seniorityFit: 'good',
  redFlags: [],
  rankingScore: 80,
};

const now = new Date('2026-05-02T00:00:00.000Z');

describe('salary shown in match results', () => {
  it('displays the full source range and explains the fixed minimum from the ticket', async () => {
    const scored = {
      ...offer,
      job: { ...offer.job, salaryLabel: '40 000–47 000 € fixes par an', salaryMin: 40000, salaryMax: 47000 },
    };
    const job = toMatchedJob(scored, now, undefined, 45000);
    const html = await renderToString(createSSRApp(ResultCard, { job, initiallyOpen: true }));
    expect(html).toContain('40 000–47 000 € fixes par an');
    expect(html.replace(/\s/gu, ' ')).toContain('minimum demandé de 45 000 €');
  });

  it('retains the original rate and does not invent an annual threshold for a restored legacy result', async () => {
    const scored = { ...offer, job: { ...offer.job, salaryLabel: '500 € / jour' } };
    const job = toMatchedJob(scored, now);
    const html = await renderToString(createSSRApp(ResultCard, { job, initiallyOpen: true }));
    expect(html).toContain('500 € / jour');
    expect(html).not.toContain('minimum demandé');
  });
});
