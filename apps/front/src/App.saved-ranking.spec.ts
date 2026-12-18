// @vitest-environment vue-client-renderer
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import type { ApiScoredJob } from './types/match-api.js';
import * as matchApi from './utils/match-api-client.js';
import { readRanking, saveRanking, SAVED_RANKING_KEY, SAVED_RANKING_TTL_MS } from './utils/saved-ranking.js';
import { TestNode, renderer } from '../test/vue-client-renderer.js';

const now = Date.parse('2026-12-18T14:00:00.000Z');
const createdAt = new Date(now - 60_000).toISOString();
const ticketId = '93ad3191-4291-4ad8-bfa8-1959ba3bdb15';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
}

function browser(hash: string) {
  const localStorage = storage();
  const sessionStorage = storage();
  vi.stubGlobal('window', {
    location: { hash }, localStorage, sessionStorage,
    history: { replaceState: vi.fn() },
    scrollTo: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
    matchMedia: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
  vi.stubGlobal('document', {
    title: '', documentElement: { dataset: {} }, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  });
  return { localStorage, sessionStorage };
}

function mount() {
  Object.defineProperties(TestNode.prototype, {
    style: { configurable: true, get(this: TestNode) { return this.props.style ??= { display: '' }; } },
    addEventListener: { configurable: true, value: () => {} },
    removeEventListener: { configurable: true, value: () => {} },
    options: { configurable: true, get(this: TestNode) { return this.children.filter((node) => node.tag === 'option'); } },
  });
  const clean = () => {
    for (const prop of ['style', 'addEventListener', 'removeEventListener', 'options']) {
      Reflect.deleteProperty(TestNode.prototype, prop);
    }
  };
  const root = new TestNode('root');
  const app = renderer.createApp(App);
  try {
    app.mount(root);
  } catch (error) {
    clean();
    throw error;
  }
  return { root, unmount: () => { app.unmount(); clean(); } };
}

function text(node: TestNode): string {
  return node.text + node.children.map(text).join('');
}

function click(root: TestNode, label: string) {
  const button = root.find((node) => node.tag === 'button' && text(node).includes(label));
  if (!button) throw new Error(`Missing button: ${label}`);
  button.fire('onClick');
}

const publicOffer = {
  source: 'france-travail', offerId: 'job-1', title: 'Offre publique', company: 'Acme',
  location: 'Paris', contract: 'CDI', remote: 'Full', score: 88,
} as const;

describe('opt-in local ranking from the result view', () => {
  afterEach(async () => {
    useMatchFlow().reset();
    await nextTick();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('only writes on a button click and preserves the original analysis date without any CV or model text', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const { localStorage } = browser('#classement');
    const flow = useMatchFlow();
    const offer: ApiScoredJob = {
      job: {
        id: publicOffer.offerId, title: publicOffer.title, company: publicOffer.company,
        location: publicOffer.location, contractType: publicOffer.contract, remotePolicy: publicOffer.remote,
        description: 'PRIVATE_DESCRIPTION', url: 'https://example.test/?token=PRIVATE_TOKEN',
        source: publicOffer.source, sourceJobId: null, dedupKey: 'key-1', fetchedAt: createdAt,
      },
      score: publicOffer.score, summary: 'PRIVATE_SUMMARY', matchReasons: ['PRIVATE_REASON'],
      missingSkills: ['PRIVATE_GAP'], seniorityFit: 'good', redFlags: [], rankingScore: 82,
    };
    vi.spyOn(matchApi, 'submitCvMatch').mockResolvedValueOnce({ kind: 'accepted', response: { ticketId, remaining: 1 } });
    vi.spyOn(matchApi, 'fetchMatchTicket').mockResolvedValueOnce({
      kind: 'ok', ticket: { id: ticketId, status: 'completed', createdAt, results: [offer] },
    });
    flow.selectFile(new File(['%PDF-1.4 PRIVATE_CV'], 'test.pdf', { type: 'application/pdf' }));
    await flow.runCheck();
    const { root, unmount } = mount();
    try {
      expect(localStorage.setItem).not.toHaveBeenCalled();
      click(root, 'Garder cette analyse sur cet appareil');
      await nextTick();
      expect(localStorage.setItem).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(SAVED_RANKING_KEY)).not.toContain('PRIVATE_');
      expect(readRanking(localStorage, now)).toMatchObject({ analysedAt: createdAt, offers: [publicOffer] });
      expect(text(root)).toContain('Classement sauvegardé sur cet appareil');
    } finally { unmount(); }
  });

  it('restores without polling or renewing, then erases the entire snapshot without deleting the pending receipt', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now + SAVED_RANKING_TTL_MS - 1);
    const { localStorage, sessionStorage } = browser('#classement-sauvegarde');
    const receipt = JSON.stringify({ id: ticketId, startedAt: Date.now() });
    sessionStorage.setItem('qjfit:pending-match', receipt);
    expect(saveRanking(localStorage, {
      analysedAt: createdAt, offers: [publicOffer], contextDigest: 'a'.repeat(64),
      evaluatedOfferDigests: ['b'.repeat(64)],
    }, now)).toBe(true);
    localStorage.setItem.mockClear();
    const poll = vi.spyOn(matchApi, 'fetchMatchTicket');
    const submit = vi.spyOn(matchApi, 'submitCvMatch');
    const { root, unmount } = mount();
    try {
      await nextTick();
      expect(text(root)).toContain('Offre publique');
      expect(text(root)).toContain('18 décembre 2026');
      expect(localStorage.setItem).not.toHaveBeenCalled();
      expect(poll).not.toHaveBeenCalled();
      click(root, 'Effacer de cet appareil');
      await nextTick();
      expect(localStorage.getItem(SAVED_RANKING_KEY)).toBeNull();
      expect(sessionStorage.getItem('qjfit:pending-match')).toBe(receipt);
      expect(text(root)).not.toContain('Offre publique');
      expect(submit).not.toHaveBeenCalled();
    } finally { unmount(); }
  });
});
