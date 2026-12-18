// @vitest-environment vue-client-renderer
import { nextTick } from 'vue';
import { afterEach, expect, it, vi } from 'vitest';
import AppHeader from './AppHeader.vue';
import { renderer, TestNode } from '../../test/vue-client-renderer.js';

afterEach(() => vi.unstubAllGlobals());

it('follows the system theme until the visitor chooses a theme and removes its listener on unmount', async () => {
  const dataset: Record<string, string> = {};
  const system = {
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn()
  };
  const setItem = vi.fn();
  vi.stubGlobal('window', { matchMedia: () => system });
  vi.stubGlobal('document', { documentElement: { dataset } });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem });

  const root = new TestNode('#root');
  const app = renderer.createApp(AppHeader, { page: 'accueil', analysisLink: null });
  app.mount(root);
  const apply = system.addEventListener.mock.calls[0]?.[1] as () => void;
  try {
    const toggle = root.find(node => node.tag === 'button')!;
    expect(dataset.theme).toBe('light');

    system.matches = true;
    apply();
    await nextTick();
    expect(dataset.theme).toBe('dark');
    expect(toggle.props['aria-pressed']).toBe(true);

    toggle.fire('onClick');
    apply();
    await nextTick();
    expect(dataset.theme).toBe('light');
    expect(toggle.props['aria-pressed']).toBe(false);
    expect(setItem).toHaveBeenCalledExactlyOnceWith('qjfit-theme', 'light');
  } finally {
    app.unmount();
  }
  expect(system.removeEventListener).toHaveBeenCalledExactlyOnceWith('change', apply);
});

it('applies a saved theme ahead of the system preference', () => {
  const dataset: Record<string, string> = {};
  vi.stubGlobal('window', { matchMedia: () => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn()
  }) });
  vi.stubGlobal('document', { documentElement: { dataset } });
  vi.stubGlobal('localStorage', { getItem: () => 'dark' });

  const app = renderer.createApp(AppHeader, { page: 'exemple', analysisLink: null });
  app.mount(new TestNode('#root'));
  try {
    expect(dataset.theme).toBe('dark');
  } finally {
    app.unmount();
  }
});
