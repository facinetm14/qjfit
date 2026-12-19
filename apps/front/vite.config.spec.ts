import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfigFromFile } from 'vite';

describe('development API proxy', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([undefined, '', '  '])('uses the local API when VITE_API_URL is %j', async (value) => {
    vi.stubEnv('VITE_API_URL', value);
    const { default: config } = await import('./vite.config.js');

    const resolved = typeof config === 'function' ? config({ command: 'serve', mode: 'test' }) : config;
    expect(resolved).toMatchObject({
      server: { proxy: { '/api': { target: 'http://localhost:3000' } } }
    });
  });

  it('uses the API URL supplied by Compose', async () => {
    vi.stubEnv('VITE_API_URL', 'http://api:3000');
    const { default: config } = await import('./vite.config.js');

    const resolved = typeof config === 'function' ? config({ command: 'serve', mode: 'test' }) : config;
    expect(resolved).toMatchObject({
      server: { proxy: { '/api': { target: 'http://api:3000' } } }
    });
  });
});

describe('development dependency cache', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('loads the dev config with the runner and uses the image-owned cache', async () => {
    const cacheDir = '/app/node_modules/.vite';
    vi.stubEnv('QJFIT_VITE_CACHE_DIR', cacheDir);
    const configFile = fileURLToPath(new URL('./vite.config.ts', import.meta.url));
    const loaded = await loadConfigFromFile(
      { command: 'serve', mode: 'development' }, configFile, undefined, undefined, undefined, 'runner'
    );

    expect(loaded?.config.cacheDir).toBe(cacheDir);
  });
});
