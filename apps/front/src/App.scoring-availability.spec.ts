// @vitest-environment vue-client-renderer
import { nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import { TestNode, renderer } from '../test/vue-client-renderer.js';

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


describe('scoring capacity at the CV upload entry point', () => {
  afterEach(async () => {
    useMatchFlow().reset();
    await nextTick();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('disables CV upload while the morning budget is reserved and leaves the example accessible', async () => {
    browser('');
    const fetch = vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({ status: 'reserved', enforced: true, ipQuotaEnabled: true, retryAt: '2026-07-24T12:00:00Z' }),
    }));
    vi.stubGlobal('fetch', fetch);
    const { root, unmount } = mount();
    try {
      await vi.waitFor(() => {
        expect(text(root)).toContain('14:00 (heure de Paris)');
        expect(root.find((node) => node.tag === 'button' && text(node).includes('Choisir un fichier'))?.props.disabled).toBe(true);
        expect(root.find((node) => node.tag === 'a' && node.props.href === '#exemple')).toBeTruthy();
      });
      expect(fetch).toHaveBeenCalledWith('/api/scoring/availability', expect.objectContaining({ cache: 'no-store' }));
    } finally { unmount(); }
  });

  it('does not contact scoring availability from a direct example route', async () => {
    browser('#exemple');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { root, unmount } = mount();
    try {
      await nextTick();
      expect(text(root)).toContain('Exemple de classement');
      expect(fetch).not.toHaveBeenCalled();
    } finally { unmount(); }
  });
});
