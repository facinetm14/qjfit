// @vitest-environment vue-client-renderer
import { nextTick } from 'vue';
import { expect, it, vi } from 'vitest';
import { renderer, TestNode } from '../test/vue-client-renderer.js';
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import type { ApiMatchTicket } from './types/match-api.js';
import * as matchApi from './utils/match-api-client.js';

function descendants(node: TestNode): TestNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}

const verifiedPython = { skill: 'Python', level: 'Advanced', excerpt: 'Maintained 12 Python services.' };
const createdAt = new Date().toISOString();
const offer = {
  job: {
    id: 'job-1', title: 'Backend Engineer', company: 'Acme', location: 'Paris', contractType: 'CDI' as const,
    remotePolicy: 'Hybrid' as const, description: 'Offer description', url: 'https://example.com/job',
    source: 'france-travail', sourceJobId: null, dedupKey: 'key-1', fetchedAt: createdAt
  },
  score: 88, summary: 'Experience aligns with the role.', matchReasons: ['Python', 'NestJS'],
  missingSkills: [], seniorityFit: 'good', redFlags: [], rankingScore: 88
};

async function openOffer(root: TestNode): Promise<TestNode[]> {
  const toggle = descendants(root).find((node) => node.tag === 'button' && node.text.includes('Full brief'));
  expect(toggle).toBeDefined();
  toggle?.fire('onClick');
  await nextTick();
  return descendants(descendants(root).find((node) => node.tag === 'article')!);
}

it.each([
  { name: 'with verified Python evidence', evidenceByJob: { 'job-1': [verifiedPython] }, labels: ['Python'] },
  { name: 'with evidence only for another offer', evidenceByJob: { 'job-2': [verifiedPython] }, labels: [] },
  { name: 'with an empty evidence map', evidenceByJob: {}, labels: [] }
])('shows only verified awarded skills in live results $name', async ({ evidenceByJob, labels }) => {
  const flow = useMatchFlow();
  const root = new TestNode('#root');
  const app = renderer.createApp(App);
  const ticket: ApiMatchTicket = {
    id: 'ticket-1', status: 'completed', createdAt, results: [offer],
    skillEvidenceByJob: evidenceByJob
  };
  vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValueOnce({
    kind: 'accepted', response: { ticketId: ticket.id, remaining: 1 }
  });
  vi.spyOn(matchApi, 'fetchMatchTicket').mockResolvedValueOnce({ kind: 'ok', ticket });
  try {
    flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
    await flow.runCheck();
    app.mount(root);

    const card = await openOffer(root);
    expect(card.filter((node) => node.props.class === 'tag reason').map((node) => node.text)).toEqual(labels);
    expect(card.map((node) => node.text).join(' ')).not.toMatch(/NestJS|Saved match labels/);
    expect(card.filter((node) => node.tag === 'blockquote').map((node) => node.text))
      .toEqual(labels.length ? [verifiedPython.excerpt] : []);
    if (labels.length === 0) {
      expect(card.some((node) => node.text === 'No verified CV evidence.')).toBe(true);
    }
  } finally {
    app.unmount();
    flow.reset();
    vi.restoreAllMocks();
  }
});

it('shows saved match labels without CV excerpts when polling returns a ticket without an evidence map', async () => {
  const flow = useMatchFlow();
  const root = new TestNode('#root');
  const app = renderer.createApp(App);
  const ticket: ApiMatchTicket = { id: 'ticket-1', status: 'completed', createdAt, results: [offer] };
  vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValueOnce({
    kind: 'accepted', response: { ticketId: ticket.id, remaining: 1 }
  });
  vi.spyOn(matchApi, 'fetchMatchTicket').mockResolvedValueOnce({ kind: 'ok', ticket });
  try {
    flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
    await flow.runCheck();
    app.mount(root);

    const card = await openOffer(root);
    expect(card.filter((node) => node.props.class === 'tag reason').map((node) => node.text))
      .toEqual(['Python', 'NestJS']);
    expect(card.some((node) => node.text === 'Saved match labels')).toBe(true);
    expect(card.filter((node) => node.tag === 'blockquote')).toHaveLength(0);
    expect(card.some((node) => node.text === 'No verified CV evidence.')).toBe(false);
  } finally {
    app.unmount();
    flow.reset();
    vi.restoreAllMocks();
  }
});

it('shows verified CV excerpts in the open offer detail and excludes them from the CSV download', async () => {
  const root = new TestNode('#root');
  const app = renderer.createApp(App);
  const flow = useMatchFlow();
  const evidence = [
    { skill: 'Python', level: 'Advanced', excerpt: 'Maintained 12 Python services.\nLed code reviews.' },
    { skill: 'SQL', level: 'Intermediate', excerpt: 'Optimized quarterly reporting queries.' }
  ];
  const ticket = {
    id: 'ticket-1', status: 'completed' as const, createdAt,
    skillEvidenceByJob: { 'job-1': evidence },
    results: [{ ...offer, matchReasons: ['Python', 'SQL'] }]
  };
  vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValueOnce({
    kind: 'accepted', response: { ticketId: ticket.id, remaining: 1 }
  });
  vi.spyOn(matchApi, 'fetchMatchTicket').mockResolvedValueOnce({ kind: 'ok', ticket });
  try {
    flow.selectFile(new File(['%PDF-1.4 fake CV'], 'cv.pdf', { type: 'application/pdf' }));
    await flow.runCheck();
    app.mount(root);

    expect(descendants(root).filter((node) => node.tag === 'blockquote')).toHaveLength(0);
    const toggle = descendants(root).find((node) => node.tag === 'button' && node.text.includes('Full brief'));
    expect(toggle).toBeDefined();
    toggle?.fire('onClick');
    await nextTick();

    const quotes = descendants(root).filter((node) => node.tag === 'blockquote');
    expect(quotes.map((node) => node.text)).toEqual(evidence.map(({ excerpt }) => excerpt));
    expect(quotes.map((node) => node.parent?.parent?.children.find((child) => child.tag === 'dt')?.text))
      .toEqual(['Python · Advanced', 'SQL · Intermediate']);

    const download = vi.spyOn(URL, 'createObjectURL');
    const link = { click: vi.fn(), href: '', download: '' };
    vi.stubGlobal('document', { createElement: () => link });
    const exportButton = descendants(root).find((node) => node.tag === 'button' && node.text.includes('Export CSV'));
    expect(exportButton).toBeDefined();
    exportButton?.fire('onClick');

    const csv = await (download.mock.calls[0]?.[0] as Blob | undefined)?.text();
    expect(link.download).toBe('qjfit-matches.csv');
    expect(link.click).toHaveBeenCalledOnce();
    expect(csv?.split('\r\n')[1]).toBe(
      '88,Backend Engineer,Acme,Paris,CDI,Hybrid,France Travail,0,Python; SQL,,Experience aligns with the role.,https://example.com/job'
    );
  } finally {
    app.unmount();
    flow.reset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
