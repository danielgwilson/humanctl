// A board's files: the pictures and clips a board's cards show. Today `boards put <build dir>` uploads every file
// the build's files.json lists, plus the built pages (lib/hub.ts boardBuildFiles and putBoard), and the
// server keeps them under decks/<board>/files/ (lib/hub-taste.ts putFile). Here the CLI uploads each listed file to
// POST /api/boards/<board>/files, then puts the board JSON; the page reads a file at
// /api/boards/<board>/files/<path>, the address an imported board's files already have. The built pages are not
// sent: the page draws a board from its JSON, and `boards export` writes the readout's index.html from it.

import { createRoute, z } from '@hono/zod-openapi';

import { BoardPathParams } from './boards.ts';
import { ErrorBody } from './common.ts';

/** Today's limits on one board (lib/hub-taste.ts:37-39, BOARD_FILE_MAX_BYTES, BOARD_MAX_BYTES, BOARD_MAX_FILES). */
export const BOARD_FILE_MAX_BYTES = 16 * 1024 * 1024;
export const BOARD_MAX_BYTES = 512 * 1024 * 1024;
export const BOARD_MAX_FILES = 4000;
/** A request carries one file in base64 plus its path (today's UPLOAD_BODY_MAX, lib/hub-taste.ts:41). */
export const BOARD_FILE_BODY_MAX = Math.ceil((BOARD_FILE_MAX_BYTES * 4) / 3) + 64 * 1024;

/** Uploads under a board id nobody has put are removed an hour after the last one (today's STAGING_MAX_AGE_MS, lib/hub-taste.ts:43). */
export const BOARD_UPLOAD_MAX_AGE_MS = 60 * 60 * 1000;
/** One segment of a board file's path, as today's FILE_SEG_RE (lib/hub-taste.ts:45): no dotfile, no traversal. */
const FILE_SEG_RE = /^[A-Za-z0-9_][A-Za-z0-9 _.,()+@~-]{0,127}$/;

/**
 * A file's path inside the board, as the board JSON names it (img/a1.jpg): today's rule (lib/hub-taste.ts
 * splitBoardFilePath), at most 8 `/`-separated segments, each starting with a letter, digit or underscore.
 */
export const BoardFilePath = z.string().min(1).max(1100).refine((p) => {
  const segs = p.split('/');
  return segs.length <= 8 && segs.every((s) => FILE_SEG_RE.test(s));
}, 'must be a relative path such as img/a1.jpg: up to 8 parts, each starting with a letter, digit or underscore').openapi({ example: 'img/a1.jpg' });

export const BoardFilePutRequest = z.strictObject({
  path: BoardFilePath,
  content: z.string().max(Math.ceil(BOARD_FILE_MAX_BYTES / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]*={0,2}$/, 'must be base64')
    .openapi({ description: `The file's bytes in base64, at most ${BOARD_FILE_MAX_BYTES} bytes before encoding.` }),
}).openapi('BoardFilePutRequest');
export type BoardFilePutRequest = z.output<typeof BoardFilePutRequest>;

export const BoardFilePutResponse = z.object({
  ok: z.literal(true),
  boardId: z.string(),
  path: z.string(),
  bytes: z.number().int(),
  sha256: z.string(),
  url: z.string().openapi({ description: 'Where the page reads it.' }),
  seq: z.number().int(),
  deduped: z.boolean().openapi({ description: 'The board already held these bytes at this path; nothing new was written.' }),
}).openapi('BoardFilePutResponse');

/** What the board already holds from uploads, and the file about to be put. */
export interface BoardFileLoad { files: number; bytes: number; replacedBytes: number | null; size: number }

/**
 * Why a file may not be put, or null. Today's limits, as refusals: an upload that would pass them is refused and
 * nothing stored is removed. `replacedBytes` is the size already at this path (null when the path is new).
 */
export function boardFileRefusal(l: BoardFileLoad): string | null {
  if (l.size === 0) return 'the file is empty';
  if (l.size > BOARD_FILE_MAX_BYTES) return `the file is ${l.size} bytes; a board's file is at most ${BOARD_FILE_MAX_BYTES} (16 MB)`;
  if (l.replacedBytes === null && l.files + 1 > BOARD_MAX_FILES) return `the board holds ${l.files} files; a board holds at most ${BOARD_MAX_FILES}`;
  const after = l.bytes - (l.replacedBytes ?? 0) + l.size;
  if (after > BOARD_MAX_BYTES) return `the board's files would be ${after} bytes; a board holds at most ${BOARD_MAX_BYTES} (512 MB), and nothing stored is removed to make room`;
  return null;
}

/** The board JSON inside a built page (today's board-data script, the engine's build.py), or null. */
export function boardJsonFromPage(html: string): Record<string, unknown> | null {
  const m = /<script id="board-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const spec = JSON.parse(m[1]!.replace(/<\\\//g, '</').replace(/<\\!--/g, '<!--')) as unknown;
    return spec && typeof spec === 'object' && !Array.isArray(spec) && Object.keys(spec).length ? spec as Record<string, unknown> : null;
  } catch { return null; }
}

/**
 * The CSS a board's agent added to its built page, for its HTML cards: each marked block (/*name-css*\/, as the
 * dropsheet boards' /*dsport-css*\/) to the end of its <style>. The engine's own CSS is left out. `boards put <dir>`
 * sends it as the board's meta.css; the card document (the server's files/card-html.ts) serves it.
 */
export function addedCssFromPage(html: string): string {
  const out: string[] = [];
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = m[1] ?? '';
    const at = css.search(/\/\*\s*[a-z0-9-]+-css\s*\*\//i);
    if (at >= 0) out.push(css.slice(at));
  }
  return out.join('\n').trim() === '' ? '' : out.join('\n');
}

const json = <T extends z.ZodType>(schema: T, description: string) => ({ content: { 'application/json': { schema } }, description });
const body = <T extends z.ZodType>(schema: T) => ({ body: { content: { 'application/json': { schema } }, required: true } });
const errors = {
  400: json(ErrorBody, 'The request does not fit the schema; errors lists each problem.'),
  401: json(ErrorBody, 'Not signed in: no agent token, and no proxy sign-in.'),
  403: json(ErrorBody, 'Signed in, but this caller may not do this.'),
  426: json(ErrorBody, 'The CLI is too old for this server; the error says what to update.'),
} as const;
const withErrors = <T extends object>(ok: T): T & typeof errors => Object.assign({}, errors, ok);
type Security = Record<string, string[]>[];
const AGENT: Security = [{ agentToken: [] }];
const IdempotencyHeader = z.object({
  'idempotency-key': z.string().max(200).optional().openapi({ param: { name: 'idempotency-key', in: 'header' }, description: 'A retry with the same key writes nothing new and answers deduped: true.' }),
});

export const boardFileRoutes = {
  boardFilePut: createRoute({
    method: 'post', path: '/api/boards/{boardId}/files', tags: ['boards'], security: AGENT, summary: "Upload one of a board's files",
    description: "A picture or clip a board's cards name by path (img/a1.jpg). The same host rule as putting the board: a token uploads for its own host's board, or for a board id nobody has put yet, which then becomes its host's when it is put. Putting the same path again replaces the file; the same bytes again write nothing. At most 16 MB a file, and at most 512 MB and 4,000 files a board (today's limits, as refusals). The page reads it at /api/boards/{boardId}/files/{path}.",
    request: { params: BoardPathParams, headers: IdempotencyHeader, ...body(BoardFilePutRequest) },
    responses: withErrors({ 200: json(BoardFilePutResponse, 'Stored.'), 413: json(ErrorBody, "The file is over 16 MB, or the board's files would pass 512 MB or 4,000; nothing stored is removed.") }),
  }),
} as const;
