// @vitest-environment vue-client-renderer
import { expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

// The entry test observes the real App, preparation, flow and persisted results.
// The renderer has no DOM select.options, used only inside result presentation.
vi.mock('./components/ResultsPanel.vue', async () => ({
  default: { render: () => null },
}));
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import * as matchApi from './utils/match-api-client.js';
import { evaluatedOfferDigests, makeRankingContext } from './utils/incremental-match.js';
import { forgetRanking, readRanking, saveRanking } from './utils/saved-ranking.js';
import type { ApiScoredJob } from './types/match-api.js';
import { renderer, TestNode } from '../test/vue-client-renderer.js';

it.each(['ordinary', 'overwritten in another tab', 'erased in another tab'] as const)(
  'handles a 10+3 analysis with the saved snapshot %s', async (scenario) => {
  const flow = useMatchFlow();
  const location = { hash: '#preparer' };
  const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const records = new Map<string, string>();
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => records.set(key, value),
    removeItem: (key: string) => records.delete(key),
  };
  vi.stubGlobal('window', {
    location, ...events, matchMedia: () => ({ matches: false, ...events }), scrollTo: vi.fn(),
    history: { replaceState: (_state: unknown, _title: string, hash: string) => { location.hash = hash; } },
    localStorage: storage, sessionStorage: storage,
  });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('document', { title: '', documentElement: { dataset: {} }, ...events });
  Object.defineProperty(TestNode.prototype, 'focus', { configurable: true, value: () => {} });
  Object.defineProperty(TestNode.prototype, 'style', { configurable: true, value: {} });
  const revision = 'a'.repeat(64), key = 'b'.repeat(64);
  const markdown = 'Backend fictif\nNode.js';
  const file = new File(['dummy PDF bytes'], 'test.pdf', { type: 'application/pdf' });
  const initialContext = (await makeRankingContext(crypto, file, markdown, { targetRole: 'Backend' }, revision, key))!;
  const old = Array.from({ length: 10 }, (_, n) => ({ id: `old-${n}`, conditionsVersion: '1'.repeat(64) }));
  const analysedAt = new Date(Date.now() - 10_000).toISOString();
  const threeAnalysedAt = new Date(Date.now() - 4_000).toISOString();
  const fullAnalysedAt = new Date(Date.now() - 1_000).toISOString();
  const initialDigests = (await evaluatedOfferDigests(crypto.subtle, old))!;
  expect(saveRanking(storage, { analysedAt, offers: [], deviceKey: key, contextDigest: initialContext.contextDigest, evaluatedOfferDigests: initialDigests }, Date.now() - 5_000)).toBe(true);
  const initialSavedAt = readRanking(storage)!.savedAt;
  vi.spyOn(matchApi, 'fetchCvPreview').mockResolvedValue({ kind: 'ok', markdown, targetRole: 'Backend' });
  vi.spyOn(matchApi, 'fetchRankingRevision').mockResolvedValue(revision);
  const submitted = vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValue({ kind: 'accepted', response: { ticketId: 'ticket' } });
  const fresh: ApiScoredJob[] = Array.from({ length: 3 }, (_, n) => ({
    job: {
      id: `fresh-${n}`, conditionsVersion: '2'.repeat(64), title: 'Backend', company: 'Fictif', location: 'Paris',
      contractType: 'CDI', remotePolicy: 'Hybrid', source: 'france-travail', description: 'Node.js',
      url: 'https://example.com/job', sourceJobId: null, dedupKey: `fixture-${n}`, fetchedAt: analysedAt,
    },
    score: 80, rankingScore: 80, summary: 'Fictif', missingSkills: [], matchReasons: [], redFlags: [], seniorityFit: 'good',
  }));
  let releaseFirst!: () => void;
  const firstTicket = new Promise<void>(resolve => { releaseFirst = resolve; });
  vi.spyOn(matchApi, 'fetchMatchTicket')
    .mockImplementationOnce(async () => {
      if (scenario !== 'ordinary') await firstTicket;
      return { kind: 'ok', ticket: {
      id: 'ticket', createdAt: threeAnalysedAt, status: 'completed', results: fresh,
        report: { eligible: 3, sent: 3, evaluated: 3, rankingRevision: revision, analysisMode: 'new-only', alreadyEvaluated: 10 },
      } };
    })
    .mockResolvedValue({ kind: 'ok', ticket: {
      id: 'ticket', createdAt: fullAnalysedAt, status: 'completed', results: fresh,
      report: { eligible: 3, sent: 3, evaluated: 3, rankingRevision: revision, analysisMode: 'full', alreadyEvaluated: 0 },
    } });
  function form(root: TestNode) { return root.find(node => node.tag === 'form')!; }
  async function checkNew(root: TestNode) {
    await nextTick();
    const input = root.find(node => node.props.name === 'newOnly');
    expect(input).toBeDefined();
    expect(input?.props.checked).toBe(false);
    Object.assign(input!, { checked: true });
    input!.fire('onChange');
    await nextTick();
  }
  async function prepareNext() {
    flow.reset();
    flow.selectFile(file);
    await flow.preparePreview();
    location.hash = '#preparer';
    await nextTick();
  }

  await prepareNext();
  const root = new TestNode('#root');
  const app = renderer.createApp(App);
  app.mount(root);
  try {
    await checkNew(root);
    form(root).fire('onSubmit');
    if (scenario !== 'ordinary') {
      await vi.waitFor(() => expect(submitted).toHaveBeenCalledTimes(1));
      if (scenario === 'overwritten in another tab') {
        expect(saveRanking(storage, {
          analysedAt: threeAnalysedAt, offers: [], deviceKey: key, contextDigest: initialContext.contextDigest,
          evaluatedOfferDigests: initialDigests.slice(0, 2),
        })).toBe(true);
      } else {
        expect(forgetRanking(storage)).toBe(true);
      }
      const fromOtherTab = readRanking(storage);
      releaseFirst();
      await vi.waitFor(() => expect(flow.panel.value).toBe('results'));
      root.find(node => node.tag === 'button' && node.text === 'Garder cette analyse sur cet appareil')!.fire('onClick');
      await vi.waitFor(() => {
        expect(root.find(node => node.props.role === 'status' &&
          (/Relancez une analyse complète|Classement sauvegardé sur cet appareil/u).test(node.text))).toBeDefined();
      });
      expect(readRanking(storage)).toEqual(fromOtherTab);
      expect(root.find(node => node.props.role === 'status' && node.text.includes('Relancez une analyse complète'))).toBeDefined();
      return;
    }
    await vi.waitFor(() => expect(flow.panel.value).toBe('results'));
    expect(submitted.mock.calls[0]?.[3]).toEqual({ expectedRevision: revision, evaluatedOfferDigests: initialDigests });
    expect(flow.results.value.map(job => job.id)).toEqual(fresh.map(job => job.job.id));
    expect(readRanking(storage)?.evaluatedOfferDigests).toHaveLength(10);
    expect(readRanking(storage)?.savedAt).toBe(initialSavedAt);
    expect(readRanking(storage)?.analysedAt).toBe(analysedAt);

    root.find(node => node.tag === 'button' && node.text === 'Garder cette analyse sur cet appareil')!.fire('onClick');
    await vi.waitFor(() => expect(readRanking(storage)?.evaluatedOfferDigests).toHaveLength(13));
    expect(readRanking(storage)?.analysedAt).toBe(threeAnalysedAt);
    expect(Date.parse(readRanking(storage)!.savedAt)).toBeGreaterThan(Date.parse(initialSavedAt));

    await prepareNext();
    await checkNew(root);
    const salary = root.find(node => node.props.name === 'minimumSalary')!;
    salary.value = '45000';
    salary.fire('onInput');
    await nextTick();
    form(root).fire('onSubmit');
    await vi.waitFor(() => expect(flow.panel.value).toBe('results'));
    expect(submitted.mock.calls[1]?.[3]).toBeUndefined();
    expect(readRanking(storage)?.evaluatedOfferDigests).toHaveLength(13);
    expect(readRanking(storage)?.analysedAt).toBe(threeAnalysedAt);
    root.find(node => node.tag === 'button' && node.text === 'Garder cette analyse sur cet appareil')!.fire('onClick');
    await vi.waitFor(() => expect(readRanking(storage)?.evaluatedOfferDigests).toHaveLength(3));
    expect(readRanking(storage)?.analysedAt).toBe(fullAnalysedAt);

    location.hash = '#classement-sauvegarde';
    const hashChange = events.addEventListener.mock.calls.find(([type]) => type === 'hashchange')?.[1] as () => void;
    hashChange();
    await nextTick();
    root.find(node => node.tag === 'button' && node.text === 'Effacer de cet appareil')!.fire('onClick');
    expect(readRanking(storage)).toBeNull();
    await prepareNext();
    expect(root.find(node => node.props.name === 'newOnly')).toBeUndefined();
  } finally {
    app.unmount();
    flow.reset();
    Reflect.deleteProperty(TestNode.prototype, 'focus');
    Reflect.deleteProperty(TestNode.prototype, 'style');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
