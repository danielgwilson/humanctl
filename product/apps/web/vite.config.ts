import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, transformWithEsbuild, type Plugin } from 'vite';

/**
 * The build the page carries (Settings' Version row, the local diagnostic record): VITE_HUMANCTL_BUILD and
 * VITE_HUMANCTL_BUILD_DATE when set, else the checkout's commit (7 characters, as the server's src/build.ts) and its
 * date from git, else "dev". A plain `vite build` of the deploy checkout so names its commit. Set before Vite reads its
 * env, so import.meta.env carries both.
 */
if (!process.env.VITE_HUMANCTL_BUILD) {
  try {
    const [hash = '', date = ''] = execFileSync('git', ['log', '-1', '--format=%H %cI'], { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(' ');
    if (/^[0-9a-f]{40}$/.test(hash)) {
      process.env.VITE_HUMANCTL_BUILD = hash.slice(0, 7);
      process.env.VITE_HUMANCTL_BUILD_DATE ??= date;
    }
  } catch { /* not a checkout: "dev" */ }
}

/**
 * Inline src/lib/life-core.ts first so the page records startup before the bundle loads.
 * Insert it after <meta charset> to keep the charset in the first 1024 bytes. The server adds
 * the same nonce as the bundle (apps/server/src/routes/web.ts).
 */
function lifeHead(): Plugin {
  const build = JSON.stringify(String(process.env.VITE_HUMANCTL_BUILD ?? 'dev'));
  const file = fileURLToPath(new URL('./src/lib/life-core.ts', import.meta.url));
  return {
    name: 'humanctl-life-head',
    async transformIndexHtml(html) {
      const out = await transformWithEsbuild(readFileSync(file, 'utf8'), file, { loader: 'ts', format: 'iife', globalName: '__hubLifeCore', minify: true, target: 'es2020' });
      const js = `${out.code.trim()}__hubLifeCore.bootLife(${build});`.replace(/<\/script/gi, '<\\/script');
      const charset = /<meta charset="[^"]*"\s*\/?>/i;
      if (!charset.test(html)) throw new Error('index.html needs <meta charset> first in its head');
      return html.replace(charset, (m) => `${m}\n    <script>${js}</script>`);
    },
  };
}

/**
 * Names the board chunk in the page: <meta name="humanctl-board-chunk" content="/assets/board-<hash>.js">. The idle
 * prefetch fetch()es that URL to warm the HTTP cache (src/lib/board-chunk.ts). It cannot import() it: Chrome keeps a
 * failed module fetch for the life of the page, so a prefetch that failed would make the later real open fail too.
 */
function boardChunkMeta(): Plugin {
  return {
    name: 'humanctl-board-chunk-meta',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const chunk = Object.values(ctx.bundle ?? {}).find((o) => o.type === 'chunk' && o.isDynamicEntry && o.facadeModuleId?.endsWith('/src/screens/board.tsx'));
        if (!chunk) return html;
        // Before </head>: the life script stays right after <meta charset> (lifeHead).
        return html.replace('</head>', `  <meta name="humanctl-board-chunk" content="/${chunk.fileName}">\n  </head>`);
      },
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [lifeHead(), boardChunkMeta(), react(), tailwindcss()],
  server: { host: '127.0.0.1', strictPort: false },
  // The board screen is its own chunk (src/lib/board-chunk.ts). Its CSS stays in the one stylesheet: @humanctl/ui/styles.css imports every block's CSS.
  build: { license: { fileName: 'licenses.txt' }, outDir: fileURLToPath(new URL('./dist', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 800 },
});
