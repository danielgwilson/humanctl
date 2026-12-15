import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The catalog: one route per registry item, fixtures only. `npm run catalog` serves it on loopback.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', strictPort: false },
  preview: { host: '127.0.0.1' },
  // The catalog is one page with every item; its bundle is large by design.
  build: { outDir: fileURLToPath(new URL('../.catalog-dist', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
