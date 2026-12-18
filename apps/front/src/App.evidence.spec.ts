// @vitest-environment vue-client-renderer
import { expect, it } from 'vitest';
import { renderer, TestNode } from '../test/vue-client-renderer.js';
import ResultCard from './components/ResultCard.vue';
import { jobsToCsv } from './utils/export-csv.js';
import { toMatchedJob } from './utils/map-scored-job.js';
import type { ApiScoredJob } from './types/match-api.js';

const now = new Date('2026-12-01T10:00:00Z');
const offer: ApiScoredJob = {
  job: {
    id: 'offer', title: 'Backend Engineer', company: 'Acme', location: 'Paris',
    contractType: 'CDI', remotePolicy: 'Hybrid', source: 'france-travail',
    sourceJobId: null, dedupKey: 'key-1', fetchedAt: now.toISOString(),
    description: 'Offer description', url: 'https://example.com/job'
  },
  score: 88, summary: 'Experience aligns with the role.',
  matchReasons: ['Python', 'NestJS'], missingSkills: ['Kubernetes'],
  seniorityFit: 'good', redFlags: [], rankingScore: 88
};
const excerpt = 'Maintained 12 Python services.';

it.each([
  { evidence: [{ skill: 'Python', level: 'Advanced', excerpt }], shown: true },
  { evidence: [], shown: false },
  { evidence: undefined, shown: false }
])('shows exact verified excerpts only in the open result, never in the CSV', ({ evidence, shown }) => {
  const root = new TestNode('#root');
  const job = toMatchedJob(offer, now, evidence);
  const app = renderer.createApp(ResultCard, { job, initiallyOpen: true });
  app.mount(root);
  try {
    expect(root.find(node => node.tag === 'details')?.props.open).toBe(true);
    expect(root.find(node => node.tag === 'blockquote')?.text).toBe(shown ? excerpt : undefined);
    expect(root.find(node => node.tag === 'p' && node.text === 'NestJS') !== undefined).toBe(evidence === undefined);
    const csv = jobsToCsv([job]);
    expect(csv).not.toContain(excerpt);
    expect(csv).toContain(offer.summary);
    expect(csv).toContain('Python');
  } finally {
    app.unmount();
  }
});
