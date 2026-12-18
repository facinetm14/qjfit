// @vitest-environment vue-client-renderer
import { expect, it, vi } from 'vitest';
import ResultCard from './components/ResultCard.vue';
import * as csvDownload from './utils/download-csv.js';
import ResultsPanel from './components/ResultsPanel.vue';
import SavedRankingPanel from './components/SavedRankingPanel.vue';
import { renderer, TestNode } from '../test/vue-client-renderer.js';
import type { MatchedJob } from './types/job.js';

const url = 'https://www.welcometothejungle.com/fr/companies/demo/jobs/backend';
const active = { status: 'active', source: 'wttj-rss', url };
const closed = { status: 'closed' };
const ftUrl = 'https://candidat.francetravail.fr/offres/recherche/detail/ABC123';
const job: MatchedJob = {
  id: 'public-1', title: 'Backend', company: 'Fictif', location: 'Paris',
  contract: 'CDI', remote: 'Hybrid', source: 'france-travail', score: 88,
  daysAgo: 0, summary: 'Résumé fictif', reasons: [], gaps: [], full: '', url: ftUrl,
};
const text = (node: TestNode): string => node.text + node.children.map(text).join('');

it('current result identifies France Travail but uses only the other currently active source', () => {
  const root = new TestNode('#root');
  const app = renderer.createApp(ResultCard, { job, initiallyOpen: true, availability: active });
  app.mount(root);
  try {
    expect(text(root)).toContain('France Travail');
    expect(root.find(node => node.props.href === url)).toBeDefined();
    expect(root.find(node => node.props.href === ftUrl)).toBeUndefined();
  } finally { app.unmount(); }
});

it('saved result looks up only offer ids and keeps the original score and date for closed offers', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ offers: [
    { id: 'public-1', ...active }, { id: 'closed-1', ...closed },
  ] })));
  vi.stubGlobal('fetch', fetcher);
  const root = new TestNode('#root');
  const ranking = {
    version: 1, analysedAt: '2026-12-17T10:00:00.000Z', savedAt: '2026-12-18T10:00:00.000Z',
    offers: [
      { offerId: 'public-1', title: 'Backend', company: 'Fictif', location: 'Paris', contract: 'CDI', remote: 'Hybrid', source: 'france-travail', score: 88 },
      { offerId: 'closed-1', title: 'Autre offre', company: 'Fictif', location: 'Paris', contract: 'CDI', remote: 'Hybrid', source: 'france-travail', score: 76 },
    ],
  };
  const app = renderer.createApp(SavedRankingPanel, { ranking, message: null });
  app.mount(root);
  try {
    await vi.waitFor(() => expect(text(root)).toContain('Offre clôturée'));
    expect(root.find(node => node.props.href === url)).toBeDefined();
    const card = root.find(node => node.tag === 'li' && text(node).includes('Autre offre'))!;
    expect(text(card)).toContain('76/100');
    expect(card.find(node => node.tag === 'a')).toBeUndefined();
    expect(text(root)).toContain('17 décembre 2026');
    expect(fetcher).toHaveBeenCalledWith('/api/jobs/availability', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ ids: ['public-1', 'closed-1'] }),
    }));
  } finally { app.unmount(); vi.unstubAllGlobals(); }
});

it('current results request status and display only the alternative source link', async () => {
  const download = vi.spyOn(csvDownload, 'downloadCsv').mockImplementation(() => {});
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ offers: [{ id: 'public-1', ...active }] })));
  vi.stubGlobal('fetch', fetcher);
  Object.defineProperties(TestNode.prototype, {
    addEventListener: { configurable: true, value: () => {} },
    removeEventListener: { configurable: true, value: () => {} },
    options: { configurable: true, get(this: TestNode) { return this.children.filter(node => node.tag === 'option'); } },
  });
  const root = new TestNode('#root');
  const app = renderer.createApp(ResultsPanel, { jobs: [{ ...job, title: "+ Profil confirmé" }], example: false });
  try {
    app.mount(root);
    await vi.waitFor(() => expect(root.find(node => node.props.href === url)).toBeDefined());
    expect(root.find(node => node.props.href === ftUrl)).toBeUndefined();
    root.find(node => node.tag === 'button' && text(node).includes('Exporter en CSV'))!.fire('onClick');
    expect(download).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(url + '$')),
      'qjfit-matches.csv',
    );
    expect(download.mock.calls[0]?.[0]).not.toContain(ftUrl);
    expect(download.mock.calls[0]?.[0]).toContain('88,"\t+ Profil confirmé",');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/api/jobs/availability', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ ids: ['public-1'] }),
    }));
  } finally {
    app.unmount();
    for (const prop of ['addEventListener', 'removeEventListener', 'options']) Reflect.deleteProperty(TestNode.prototype, prop);
    download.mockRestore();
    vi.unstubAllGlobals();
  }
});

it.each([
  { status: 'unverified' },
  { ...active, url: 'http://www.welcometothejungle.com/fr/companies/demo/jobs/backend' },
  { ...active, url: 'https://www.welcometothejungle.com.example.invalid/fr/companies/demo/jobs/backend' },
  { ...active, url: 'https://user@www.welcometothejungle.com/fr/companies/demo/jobs/backend' },
  { ...active, url: 'https://www.welcometothejungle.com/fr/companies/demo' },
  { ...active, url: ftUrl },
  { ...active, url: 'javascript:alert(1)' },
])('does not present an unknown or unsafe URL as an open offer ($status)', availability => {
  const root = new TestNode('#root');
  const app = renderer.createApp(ResultCard, { job, initiallyOpen: true, availability });
  app.mount(root);
  try {
    expect(text(root)).toContain('Disponibilité non vérifiée');
    expect(root.find(node => node.tag === 'a')).toBeUndefined();
  } finally { app.unmount(); }
});
