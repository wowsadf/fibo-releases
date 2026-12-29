import { defineConfig } from 'vite';

const target = `http://127.0.0.1:${process.env.FIBO_PORT ?? 8790}`;
export default defineConfig({
  publicDir: 'web/public',
  build: { outDir: 'dist', target: 'es2023', assetsInlineLimit: 0, cssCodeSplit: false, chunkSizeWarningLimit: 900 },
  worker: { format: 'es' },
  server: {
    port: 5190,
    strictPort: true,
    proxy: { '/api': { target, changeOrigin: false }, '/ws': { target, ws: true } },
  },
});
