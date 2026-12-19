import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { version } from './package.json';

const codespaceHost =
  process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
    ? `${process.env.CODESPACE_NAME}-5173.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
    : undefined;

export default defineConfig(({ command, mode }) => ({
  plugins: [vue()],
  cacheDir: command === 'serve' ? process.env.QJFIT_VITE_CACHE_DIR : undefined,
  resolve: {
    alias: mode === 'test' ? {
      'vitest-environment-vue-client-renderer': fileURLToPath(new URL('./test/vue-client-environment.mjs', import.meta.url))
    } : {}
  },
  define: {
    __APP_VERSION__: JSON.stringify(version)
  },
  server: {
    allowedHosts: codespaceHost ? ['qjfit', codespaceHost] : ['qjfit'],
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL?.trim() || 'http://localhost:3000',
        changeOrigin: true
      }
    }
  }
}));
