import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

// In development the gateway and the notifications service are proxied, so the
// app, its API and its WebSocket share one origin (same as behind nginx in prod).
export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/auth': 'http://localhost:3000',
      '/api': 'http://localhost:3000',
      '/ws': { target: 'http://localhost:3002', ws: true },
    },
  },
  test: { environment: 'jsdom' },
});
