// Serve the built files from apps/web or a placeholder when they are missing. Fall back to index.html for routes
// handled by the browser.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';

import { HIDDEN_META, PERSON_META, hiddenFilterMake } from '@humanctl/api/hidden-filter';

import type { AppEnv, Deps } from '../context.ts';
import { browserProfile } from '../auth/profile.ts';
import { hiddenItemKeys } from '../reads/hidden-keys.ts';
import { readRun } from '../reads/run.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

/** Compress text assets when the browser accepts a supported encoding. */
const COMPRESSIBLE = new Set(['.js', '.mjs', '.css', '.json', '.svg', '.webmanifest', '.txt']);
type Packed = { mtime: number; body: Buffer | null };
const packed = new Map<string, Packed>();
/** The compressed body when it is ready. The first request for a file starts the compression on the thread pool and is
 *  sent plain, so a deploy's first page load never blocks the event loop (brotli at quality 11 takes seconds on the bundle). */
function compressed(file: string, accept: string): { encoding: 'br' | 'gzip'; body: Buffer } | null {
  if (!COMPRESSIBLE.has(path.extname(file).toLowerCase())) return null;
  const q = '(\\s*,|;q=(?!0(\\.0*)?(,|$))|$|\\s*$)';
  const br = new RegExp(`(^|[\\s,])br${q}`).test(accept);
  const gzip = new RegExp(`(^|[\\s,])gzip${q}`).test(accept);
  const encoding = br ? 'br' : gzip ? 'gzip' : null;
  if (!encoding) return null;
  const mtime = fs.statSync(file).mtimeMs;
  const key = `${encoding}:${file}`;
  const hit = packed.get(key);
  if (hit && hit.mtime === mtime) return hit.body ? { encoding, body: hit.body } : null;
  const entry: Packed = { mtime, body: null };
  packed.set(key, entry);
  const done = (err: Error | null, out: Buffer): void => { if (err) packed.delete(key); else entry.body = out; };
  fs.readFile(file, (e, raw) => {
    if (e) { packed.delete(key); return; }
    if (encoding === 'br') zlib.brotliCompress(raw, done); else zlib.gzip(raw, { level: 9 }, done);
  });
  return null;
}

const PLACEHOLDER = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>humanctl</title></head>
<body><main><h1>humanctl</h1><p>The server is running. The web page is not built yet (apps/web).</p><p>The API is described at <a href="/openapi.json">/openapi.json</a>.</p></main></body></html>
`;

/** Allow only nonced application scripts and local content. */
export const pageCsp = (nonce: string): string => [
  "default-src 'none'", `script-src 'nonce-${nonce}' 'strict-dynamic'`, `style-src 'self' 'nonce-${nonce}'`, "img-src 'self' data: blob:",
  "media-src 'self' blob:", "font-src 'self' data:", "frame-src 'self'", "connect-src 'self'", "manifest-src 'self'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

function pageHtml(html: string): { body: string; headers: Record<string, string> } {
  const nonce = crypto.randomBytes(18).toString('base64');
  return {
    body: html.replace(/<(script|link)\b/gi, `<$1 nonce="${nonce}"`),
    headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': pageCsp(nonce),
      'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
    },
  };
}

/** Whether apps/web has been built into the folder the server serves. */
export const pageBuilt = (deps: Deps): boolean => fs.existsSync(path.join(deps.cfg.webDist, 'index.html'));

/**
 * Serve a matching asset or index.html for the page router. The sign-in middleware can return the app with 401 so it
 * displays its signed-out state after the first refused API call. Static assets contain no user data.
 */
export function servePage(c: Context<AppEnv>, deps: Deps, status: 200 | 401 = 200): Response {
  const root = deps.cfg.webDist;
  const index = path.join(root, 'index.html');
  if (!fs.existsSync(index)) {
    const p = pageHtml(PLACEHOLDER);
    return c.body(p.body, status, p.headers);
  }
  const rel = decodeURIComponent(c.req.path).replace(/^\/+/, '');
  const file = path.resolve(root, rel);
  const inside = file === root || file.startsWith(root + path.sep);
  const hit = inside && rel && fs.existsSync(file) && fs.statSync(file).isFile() ? file : index;
  if (hit === index) {
    // Send the owner a visibility filter so a cached feed cannot briefly show a post that has since been hidden.
    const a = status === 200 ? c.get('actor') : undefined;
    const raw = fs.readFileSync(index, 'utf8');
    const at = raw.indexOf('</head>');
    const html = a?.kind === 'user' && at >= 0 ? `${raw.slice(0, at)}<meta name="${HIDDEN_META}" content="${hiddenFilterMake(hiddenItemKeys(deps.folder.db, a.ownerId))}">\n<meta name="${PERSON_META}" content="${a.ownerId}">\n${raw.slice(at)}` : raw;
    const profile = a?.kind === 'user' ? browserProfile(deps, a.ownerId) : 'signed-out';
    const p = pageHtml(html.replace('<html ', `<html data-humanctl-profile="${profile}" ${deps.cfg.localSession?.localInstall ? 'data-local-install="yes" ' : ''}`));
    return c.body(p.body, status, p.headers);
  }
  const type = TYPES[path.extname(hit).toLowerCase()] ?? 'application/octet-stream';
  const cache = rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  const headers = { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff', vary: 'accept-encoding' };
  const small = compressed(hit, c.req.header('accept-encoding') ?? '');
  if (small) return c.body(new Uint8Array(small.body), 200, { ...headers, 'content-encoding': small.encoding });
  return c.body(fs.readFileSync(hit), 200, headers);
}

export function webRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  // Handle /taste/run before the page router. Open the first stint of a fresh run without hidden boards or fall back
  // to Taste. A board named "run" keeps its address.
  const run = (c: Context<AppEnv>): Response => {
    const a = c.get('actor');
    if (a?.kind !== 'user' || deps.folder.db.prepare('SELECT 1 FROM boards WHERE owner_id = ? AND board_id = ?').get(a.ownerId, 'run')) return servePage(c, deps);
    const next = readRun(deps.folder.db, a.ownerId, null, a.voterId ?? null, {}, 1, null).run.next;
    return c.body(null, 302, { location: next ? next.url : '/taste', 'cache-control': 'no-store' });
  };
  app.get('/taste/run', run);
  app.get('/taste/run/', run);
  // The page that lets a machine in (humanctl login) is the person's alone: an agent token never gets it, though its
  // data is refused to a token anyway (routes/link.ts, policy 'link.approve').
  app.get('/link/*', (c) => (c.get('actor')?.kind === 'user' ? servePage(c, deps) : c.text('the link page is for the person; an agent token cannot open it', 403)));
  app.get('*', (c) => servePage(c, deps));
}
