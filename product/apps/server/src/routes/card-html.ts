// Serve the card as a separate HTML document with its own style policy (files/card-html.ts). Apply board read
// permissions before embedding pictures from the card HTML and board CSS. The sandbox has an opaque origin and
// cannot send sign-in cookies to fetch those pictures. Keep all voter predictions out of the document.

import crypto from 'node:crypto';
import fs from 'node:fs';

import { parseJson, type J } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { boardCss, budgeted, ByteCache, CARD_CSP, cardDocument, INLINE_TYPES, inlinePictures, styleSafe } from '../files/card-html.ts';
import { boardFile, safeSegments, storeFile } from '../files/lookup.ts';
import { hiddenBoardRefusal } from '../reads/board-access.ts';
import { getBoardRow } from '../reads/boards.ts';

const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

/** The card's HTML, when the board holds an html card by that id. */
function cardHtml(spec: J, cardId: string): string | null {
  for (const s of list(spec.sections)) for (const f of list(s.families)) for (const it of list(f.items)) {
    if (it.id === cardId) return it.kind === 'html' && typeof it.html === 'string' ? it.html : null;
  }
  return null;
}

export function cardHtmlRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;
  // Cache board CSS by the built page's hash so all cards can reuse it.
  const cssBy = new Map<string, string>();
  const builtCss = (ownerId: string, boardId: string, host: string | null): string => {
    const file = boardFile(db, ownerId, boardId, host, 'index.html') ?? storeFile(db, ownerId, `decks/${boardId}/files/index.html`);
    if (!file) return '';
    const hit = cssBy.get(file.sha256);
    if (hit !== undefined) return hit;
    const blob = deps.folder.blobs.pathOf(file.sha256);
    const css = fs.existsSync(blob) ? boardCss(fs.readFileSync(blob, 'utf8')) : '';
    if (cssBy.size > 256) cssBy.clear();
    cssBy.set(file.sha256, css);
    return css;
  };
  // Cache each board file by blob for reuse across cards. Skip files larger than INLINE_MAX.
  const INLINE_MAX = 8 * 1024 * 1024;
  // The base64 bodies, held under 128 MB in all (the oldest go first).
  const dataBy = new ByteCache(128 * 1024 * 1024);
  const dataUri = (sha256: string, type: string): string | null => {
    const hit = dataBy.get(sha256);
    if (hit !== undefined) return `data:${type};base64,${hit}`;
    const blob = deps.folder.blobs.pathOf(sha256);
    if (!fs.existsSync(blob) || fs.statSync(blob).size > INLINE_MAX) return null;
    const b64 = fs.readFileSync(blob).toString('base64');
    dataBy.set(sha256, b64);
    return `data:${type};base64,${b64}`;
  };
  /** A card's picture address: a path in the board's files (relative, or under its files address) as a data: URI. */
  const inlineFrom = (ownerId: string, boardId: string, host: string | null) => (address: string): string | null => {
    let p = address.trim().split(/[?#]/)[0]!;
    const filesAt = `/api/boards/${encodeURIComponent(boardId)}/files/`;
    if (p.startsWith(filesAt)) p = p.slice(filesAt.length);
    else if (p.startsWith('/')) return null;
    const parts = safeSegments(p.replace(/^(?:\.\/)+/, ''));
    const type = parts ? INLINE_TYPES[(/\.([a-z0-9]+)$/i.exec(parts.at(-1)!)?.[1] ?? '').toLowerCase()] : undefined;
    if (!parts || !type) return null;
    const file = boardFile(db, ownerId, boardId, host, parts.join('/')) ?? storeFile(db, ownerId, ['decks', boardId, 'files', ...parts].join('/'));
    return file ? dataUri(file.sha256, type) : null;
  };

  app.on(['GET', 'HEAD'], '/api/boards/:boardId/cards/:cardId/html', (c) => {
    const boardId = safeSegments(c.req.param('boardId'))?.[0];
    const cardId = safeSegments(c.req.param('cardId'))?.[0];
    if (!boardId || !cardId) return c.json({ ok: false as const, error: 'the address is /api/boards/<board>/cards/<card>/html' }, 400);
    const a = c.get('actor');
    const row = getBoardRow(db, a.ownerId, boardId);
    const host = row && typeof row.host === 'string' ? row.host : null;
    const d = can(a, 'board.read', row ? host : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    // As the board read (reads/board-access.ts). ?hidden=1 also rides on the card's picture addresses below.
    const hidden = c.req.query('hidden') === '1' ? '1' as const : undefined;
    const no = hiddenBoardRefusal(db, a, row, { hidden });
    if (no) return c.json(no, 403);
    const spec = parseJson<J>(row.spec, {});
    const html = cardHtml(spec, cardId);
    if (html === null) return c.json({ ok: false as const, error: 'no html card by that id on this board' }, 404);
    const theme = c.req.query('theme');
    // The board's own CSS: the meta.css its put carried (boards put <dir>), else what its imported built page added.
    const meta = spec.meta && typeof spec.meta === 'object' ? spec.meta as J : {};
    const css = typeof meta.css === 'string' && meta.css.trim() ? styleSafe(meta.css) : builtCss(a.ownerId, boardId, host);
    // One budget for the card's HTML and the board's CSS together: past DOC_INLINE_MAX, a reference stays as written.
    const inline = budgeted(inlineFrom(a.ownerId, boardId, host));
    const doc = cardDocument({ html: inlinePictures(html, inline), css: inlinePictures(css, inline), ...(theme === 'light' || theme === 'dark' ? { theme } : {}) });
    const etag = `"${crypto.createHash('sha256').update(doc).digest('hex').slice(0, 32)}"`;
    const headers: Record<string, string> = {
      'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CARD_CSP, 'Cache-Control': 'private, no-cache', ETag: etag,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    };
    if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers });
    return new Response(c.req.method === 'HEAD' ? null : doc, { status: 200, headers });
  });
}
