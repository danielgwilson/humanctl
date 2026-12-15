// Files the page shows: an artifact's files (pictures, pages), a board's pictures and a voice clip, read from the
// data folder's blob store (files/lookup.ts) for the signed-in owner; a token reads only its own host's.
//
//   GET /api/files/<host>/<workspace>/<artifact>[/<file>]   an artifact's entry, or a file inside it
//   GET /api/boards/<board>/files/<file>                     a board's file (img/cloud-03.png)
//   GET /api/voice/<id>                                      a voice clip
//
// Support HEAD, byte ranges and If-None-Match. Serve agent HTML in an opaque sandbox.
// Keep interactive previews self-contained. Remote fonts, scripts, pixels, frames
// and styles must not contact a third party when someone opens their Feed.
// Render Markdown as an escaped page without scripts unless ?raw=1 requests the text. All other files use an inert
// sandbox. Apply the item's or board's visibility rules to its files (reads/hidden.ts).

import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

import { Statements } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';

import { can, type Action } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { artifactRow, boardFile, safeSegments, storeFile, voiceFile, type StoredFile } from '../files/lookup.ts';
import { hiddenBoardRefusal, hiddenQuery } from '../reads/board-access.ts';
import { showsHidden } from '../reads/hidden-list.ts';
import { artifactHidden, hideState, originOf } from '../reads/hidden.ts';
import { isHiddenRow } from '../reads/posts.ts';
import { markdownPage } from '../files/markdown.ts';
import { resizable, resizedCopy, snapWidth } from '../files/resize.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.csv': 'text/csv; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

/** Agent-made HTML: scripts run, on an opaque origin; no form posts, no connections, framed only by this app. */
export const PAGE_CSP = [
  "sandbox allow-scripts allow-forms", "default-src 'none'", "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
  "font-src 'self' data:", "form-action 'none'", "connect-src 'none'", "frame-src 'none'",
  "base-uri 'none'", "frame-ancestors 'self'",
].join('; ');
/** Everything else: nothing runs. */
export const INERT_CSP = "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";

type Fail = (status: 400 | 403 | 404, error: string) => Response;

/** Map the clip's extension to an audio type, even for containers that also support video. */
const AUDIO_TYPES: Record<string, string> = { '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };

function send(c: Context<AppEnv>, deps: Deps, file: StoredFile, opts: { page: boolean; markdown?: boolean; audio?: boolean }): Response {
  const ext = path.extname(file.name).toLowerCase();
  const html = ext === '.html' || ext === '.htm';
  const asMarkdownPage = opts.markdown === true && ext === '.md' && c.req.query('raw') !== '1';
  const etag = `"${file.sha256}"`;
  const headers: Record<string, string> = {
    'Content-Type': asMarkdownPage ? TYPES['.html']! : (opts.audio ? AUDIO_TYPES[ext] : undefined) ?? TYPES[ext] ?? 'application/octet-stream',
    // A Markdown page is ours and runs no script, so it is inert; only agent HTML may run its own scripts.
    'Content-Security-Policy': html && opts.page ? PAGE_CSP : INERT_CSP,
    // Recheck access even when a clip's bytes have not changed.
    'Cache-Control': 'private, no-cache, must-revalidate',
    'X-DNS-Prefetch-Control': 'off',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  if (!TYPES[ext]) headers['Content-Disposition'] = 'attachment';
  if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const blob = deps.folder.blobs.pathOf(file.sha256);
  if (!fs.existsSync(blob)) return c.json({ ok: false as const, error: 'the file is listed but its bytes are missing from the blob store' }, 404);
  if (asMarkdownPage) {
    const page = markdownPage(fs.readFileSync(blob, 'utf8'), file.name);
    return new Response(c.req.method === 'HEAD' ? null : page, { status: 200, headers });
  }
  const size = fs.statSync(blob).size;
  headers['Accept-Ranges'] = 'bytes';
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('range') ?? '');
  // RFC 9110 14.2: a range whose last byte is before its first is invalid and ignored (the whole file, 200); one
  // that starts past the end is unsatisfiable (416).
  const invalid = range && range[1] && range[2] && Number(range[2]) < Number(range[1]);
  if (range && (range[1] || range[2]) && size > 0 && !invalid) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    else start = Math.max(0, size - Number(range[2]));
    if (start >= size) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = String(size ? end - start + 1 : 0);
  if (c.req.method === 'HEAD' || !size) return new Response(null, { status, headers });
  const body = Readable.toWeb(fs.createReadStream(blob, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(body, { status, headers });
}

/** A resized picture has its own validator. A cached copy needs a fresh access check. */
async function sendResized(c: Context<AppEnv>, deps: Deps, file: StoredFile, width: number): Promise<Response | null> {
  const blob = deps.folder.blobs.pathOf(file.sha256);
  if (!fs.existsSync(blob)) return null;
  const etag = `"${file.sha256}-${width}w"`;
  const headers: Record<string, string> = {
    'Content-Type': 'image/webp', 'Content-Security-Policy': INERT_CSP, 'Cache-Control': 'private, no-cache, must-revalidate',
    ETag: etag, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  };
  if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
  const copy = await resizedCopy(deps.folder.dir, file.sha256, blob, width);
  if (!copy) return null;
  headers['Content-Length'] = String(fs.statSync(copy).size);
  if (c.req.method === 'HEAD') return new Response(null, { status: 200, headers });
  return new Response(Readable.toWeb(fs.createReadStream(copy)) as ReadableStream<Uint8Array>, { status: 200, headers });
}

/** The part of the address after `prefix`, split into safe segments. */
const rest = (c: Context<AppEnv>, prefix: RegExp): string[] | null => {
  const m = prefix.exec(new URL(c.req.url).pathname);
  return m ? safeSegments(m[1] ?? '') : null;
};

export function fileRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  const guard = (c: Context<AppEnv>, action: Action, host: string | null | undefined, fail: Fail): Response | null => {
    const d = can(c.get('actor'), action, host);
    return d.ok ? null : fail(d.status, d.error);
  };

  app.on(['GET', 'HEAD'], '/api/files/*', (c) => {
    const fail: Fail = (status, error) => c.json({ ok: false as const, error }, status);
    const parts = rest(c, /^\/api\/files\/(.*)$/);
    if (!parts || parts.length < 3) return fail(400, 'the address is /api/files/<host>/<workspace>/<artifact>[/<file>]');
    const [host, workspace, id, ...inner] = parts as [string, string, string, ...string[]];
    const denied = guard(c, 'post.read', host, fail);
    if (denied) return denied;
    const a = c.get('actor');
    const art = artifactRow(db, a.ownerId, host, workspace, id);
    if (!art) return fail(404, 'no such file');
    // A token reads its own host's files, hidden or not, as it reads its own hidden posts.
    if (a.kind === 'user' && !showsHidden(a, { hidden: c.req.query('hidden') === '1' ? '1' : undefined }) && artifactHidden(db, hideState(db, a.ownerId), a.ownerId, host, workspace, id, originOf(art))) return fail(403, 'this file belongs to something hidden');
    // Use the artifact row's body for the entry when the blob exists. Other files inside the artifact come from the
    // legacy store.
    const entry = !inner.length || (inner.length === 1 && inner[0] === String(art.entry));
    const body = entry && typeof art.body_sha256 === 'string' && deps.folder.blobs.has(art.body_sha256) ? art.body_sha256 : null;
    const file = body
      ? { sha256: body, bytes: Number(art.body_bytes ?? 0), name: String(art.entry) }
      : storeFile(db, a.ownerId, ['artifacts', host, workspace, id, ...(inner.length ? inner : [String(art.entry)])].join('/'));
    if (!file) return fail(404, 'no such file');
    return send(c, deps, file, { page: true, markdown: true });
  });

  app.on(['GET', 'HEAD'], '/api/boards/:boardId/files/*', async (c) => {
    const fail: Fail = (status, error) => c.json({ ok: false as const, error }, status);
    const parts = rest(c, /^\/api\/boards\/[^/]+\/files\/(.*)$/);
    const boardId = safeSegments(c.req.param('boardId'))?.[0];
    if (!parts || !boardId) return fail(400, 'the address is /api/boards/<board>/files/<file>');
    const a = c.get('actor');
    const board = new Statements(db).get('SELECT host FROM boards WHERE owner_id = ? AND board_id = ?', a.ownerId, boardId);
    const denied = guard(c, 'board.read', board ? (typeof board.host === 'string' ? board.host : null) : undefined, fail);
    if (denied) return denied;
    if (!board) return fail(404, 'no such board');
    const row = new Statements(db).get('SELECT * FROM boards WHERE owner_id = ? AND board_id = ?', a.ownerId, boardId);
    // As the board read (reads/board-access.ts).
    if (row && hiddenBoardRefusal(db, a, row, hiddenQuery(c.req.query('hidden')))) return fail(403, 'this board is hidden');
    // An upload (routes/board-files.ts) wins over the imported file at the same path.
    const file = boardFile(db, a.ownerId, boardId, typeof row?.host === 'string' ? row.host : null, parts.join('/'))
      ?? storeFile(db, a.ownerId, ['decks', boardId, 'files', ...parts].join('/'));
    if (!file) return fail(404, 'no such file');
    // ?w= asks for a WebP copy at 480, 960 or 1440 px wide (files/resize.ts); any failure serves the original.
    const width = resizable(file.name) ? snapWidth(c.req.query('w')) : null;
    if (width) {
      const resized = await sendResized(c, deps, file, width);
      if (resized) return resized;
    }
    // A board's own pages are inert here: the board renders from its JSON, not from its built page.
    return send(c, deps, file, { page: false });
  });

  app.on(['GET', 'HEAD'], '/api/voice/:id', (c) => {
    const fail: Fail = (status, error) => c.json({ ok: false as const, error }, status);
    const a = c.get('actor');
    const v = voiceFile(db, a.ownerId, c.req.param('id'));
    const denied = guard(c, 'post.read', v ? v.host : undefined, fail);
    if (denied) return denied;
    if (!v) return fail(404, 'no such voice clip');
    if (v.itemKey) {
      const kind = v.itemKey.startsWith('ask:') ? 'asks' : 'posts';
      const item = new Statements(db).get(`SELECT * FROM ${kind} WHERE owner_id = ? AND item_key = ?`, a.ownerId, v.itemKey);
      if (item && isHiddenRow(db, a.ownerId, item) && !showsHidden(a, { hidden: c.req.query('hidden') === '1' ? '1' : undefined })) return fail(403, 'this clip belongs to something hidden');
    }
    return send(c, deps, v.file, { page: false, audio: true });
  });
}
