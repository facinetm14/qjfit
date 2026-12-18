// @vitest-environment vue-client-renderer
import { expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import App from './App.vue';
import { useMatchFlow } from './composables/useMatchFlow.js';
import * as matchApi from './utils/match-api-client.js';
import { renderer, TestNode } from '../test/vue-client-renderer.js';

it('removes the previous CV and extracted role while retaining manual filters for the next upload', async () => {
  const flow = useMatchFlow();
  const location = { hash: '#preparer' };
  const events = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const storage = { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() };
  vi.stubGlobal('window', {
    location, ...events, matchMedia: () => ({ matches: false, ...events }), scrollTo: vi.fn(),
    history: { replaceState: (_state: unknown, _title: string, hash: string) => { location.hash = hash; } },
    sessionStorage: storage,
  });
  vi.stubGlobal('localStorage', storage);
  const fetch = vi.fn(async () => ({
    ok: true, status: 200,
    json: async () => ({ status: 'available', enforced: true, ipQuotaEnabled: true }),
  }));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('document', { title: '', documentElement: { dataset: {} }, ...events });
  Object.defineProperty(TestNode.prototype, 'focus', { configurable: true, value: () => {} });
  vi.spyOn(matchApi, 'fetchCvPreview')
    .mockResolvedValueOnce({ kind: 'ok', markdown: 'Texte A', targetRole: 'Backend' })
    .mockResolvedValueOnce({ kind: 'ok', markdown: 'Texte D', targetRole: 'Data Engineer' });
  flow.reset();
  flow.selectFile(new File(['A'], 'A.pdf', { type: 'application/pdf' }));
  await flow.preparePreview();

  const root = new TestNode('#root');
  const app = renderer.createApp(App);
  app.mount(root);
  try {
    expect(root.find(node => node.props.name === 'targetRole')?.props.value).toBe('Backend');
    const remote = root.find(node => node.props.name === 'remotePolicy')!;
    remote.value = 'Hybrid';
    remote.fire('onChange');
    await nextTick();
    const salary = root.find(node => node.props.name === 'minimumSalary')!;
    salary.value = '45000';
    salary.fire('onInput');
    await nextTick();

    root.find(node => node.tag === 'button' && node.text === 'Retirer le CV')!.fire('onClick');
    await nextTick();
    expect(flow.selectedFile.value).toBeNull();
    expect(flow.detectedRole.value).toBeNull();
    expect(location.hash).toBe('#accueil');

    await vi.waitFor(() => {
      expect(fetch).toHaveBeenCalledWith('/api/scoring/availability', expect.objectContaining({ cache: 'no-store' }));
      expect(root.find(node => node.props.type === 'file')?.props.disabled).toBe(false);
    });
    const input = root.find(node => node.props.type === 'file')!;
    Object.assign(input, { files: [new File(['D'], 'D.pdf', { type: 'application/pdf' })] });
    const change = input.props.onChange as (event: { target: TestNode }) => void;
    change({ target: input });
    await vi.waitFor(() => expect(flow.detectedRole.value).toBe('Data Engineer'));
    await nextTick();
    expect(root.find(node => node.props.name === 'targetRole')?.props.value).toBe('Data Engineer');
    expect(root.find(node => node.props.name === 'remotePolicy')?.props.value).toBe('Hybrid');
    expect(root.find(node => node.props.name === 'minimumSalary')?.props.value).toBe(45000);
    expect(flow.selectedFile.value?.name).toBe('D.pdf');
  } finally {
    app.unmount();
    flow.reset();
    Reflect.deleteProperty(TestNode.prototype, 'focus');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
