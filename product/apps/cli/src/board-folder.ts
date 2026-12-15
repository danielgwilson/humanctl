// A built board contains JSON in its entry page. Upload its declared media
// first, then put the board. Validate every path before the first upload.
// A file manifest may refer to a second media folder only when the caller
// explicitly names it. A board title or other prose is never a file request.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  addedCssFromPage, ApiError, BOARD_FILE_MAX_BYTES, BOARD_MAX_BYTES, BOARD_MAX_FILES, BoardFilePath, boardJsonFromPage, BoardId, BoardSpec, CLI_NAME, issueList,
} from '@humanctl/api';
import type { OriginIn } from '@humanctl/api';

import { UsageError } from './args.ts';
import { checkReput } from './board-reput.ts';
import { clientFor, EXIT, json, type Io } from './io.ts';
import { pushId } from './push-id.ts';

export interface BoardFolderFile { rel: string; src: string; bytes: number }
export interface BoardFolder { roots: string[]; entry: string; spec: Record<string, unknown>; files: BoardFolderFile[]; listedBy: 'files.json' | 'board JSON' }

const PAGES = new Set(['index.html', 'preview.html', 'preview-mock.html', 'build-info.json', 'files.json']);

export function isFolder(arg: string): boolean {
  if (arg === '-') return false;
  try { return fs.statSync(arg).isDirectory(); } catch { return false; }
}

/** Only media fields can imply a file when there is no manifest. */
function mediaPaths(v: unknown, out: Set<string>): Set<string> {
  if (v && typeof v === 'object') for (const [key, value] of Object.entries(v)) {
    if ((key === 'file' || key === 'poster') && typeof value === 'string') out.add(value);
    else if (value && typeof value === 'object') mediaPaths(value, out);
  }
  return out;
}

function within(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return !!rel && !path.isAbsolute(rel) && rel.split(path.sep).every(part => !part.startsWith('.'));
}

function checkSource(file: string, roots: string[]): void {
  if (!roots.some(root => within(root, file))) throw new UsageError('file outside the board folder or in a hidden folder. Copy it into the build or specify a dedicated --media-root.');
  // Reject links in any component, including the entry and manifest. Repeat
  // just before upload, after the network round trip for the previous board.
  if (fs.realpathSync(file) !== file) throw new UsageError('board files must be regular files inside the selected folder, without symbolic links');
}

const fileSize = (p: string): number | null => { try { const s = fs.statSync(p); return s.isFile() ? s.size : null; } catch { return null; } };

/** Reads a build folder: its board JSON and the files to upload. Throws a UsageError naming what is wrong. */
export function readBoardFolder(dir: string, mediaRoot?: string): BoardFolder {
  const root = fs.realpathSync(dir);
  if (mediaRoot && !isFolder(mediaRoot)) throw new UsageError('--media-root needs a directory of board media');
  const roots = mediaRoot ? [root, fs.realpathSync(mediaRoot)] : [root];
  const entry = ['index.html', 'preview.html'].find((n) => fileSize(path.join(root, n)) !== null);
  if (!entry) throw new UsageError(`${root} has no index.html or preview.html; use a built board folder or pass the board JSON file directly`);
  checkSource(path.join(root, entry), [root]);
  const page = fs.readFileSync(path.join(root, entry), 'utf8');
  const spec = boardJsonFromPage(page);
  if (!spec) throw new UsageError(`${path.join(root, entry)} holds no board-data script; use a built board folder or pass the board JSON file directly`);
  // The CSS the agent added to the built page (/*name-css*/ blocks) goes with the board as meta.css, so its HTML
  // cards draw styled (the server's card document); a meta.css the board JSON already sets stays.
  const css = addedCssFromPage(page);
  const meta = spec.meta && typeof spec.meta === 'object' && !Array.isArray(spec.meta) ? spec.meta as Record<string, unknown> : null;
  if (css && meta && meta.css === undefined) meta.css = css;

  const files: BoardFolderFile[] = [];
  const problems: string[] = [];
  const manifest = path.join(root, 'files.json');
  let listedBy: BoardFolder['listedBy'] = 'board JSON';
  if (fileSize(manifest) !== null) {
    checkSource(manifest, [root]);
    listedBy = 'files.json';
    let media: unknown;
    try { media = JSON.parse(fs.readFileSync(manifest, 'utf8')); } catch { throw new UsageError(`${manifest} is not JSON`); }
    if (!media || typeof media !== 'object' || Array.isArray(media)) throw new UsageError(`${manifest} must map each path a card names to its file`);
    for (const [rel, src] of Object.entries(media as Record<string, unknown>)) {
      if (PAGES.has(rel)) continue;
      if (!BoardFilePath.safeParse(rel).success) { problems.push(`${rel}: not a relative path such as img/a1.jpg`); continue; }
      if (typeof src !== 'string') { problems.push(`${rel}: files.json names no file`); continue; }
      const p = path.resolve(root, src);
      if (!roots.some(r => within(r, p))) { problems.push(`${rel}: source outside the board folder or hidden. Copy it into the build or specify a dedicated --media-root.`); continue; }
      const bytes = fileSize(p);
      if (bytes === null) { problems.push(`${rel}: ${p} is not a file`); continue; }
      checkSource(p, roots);
      files.push({ rel, src: p, bytes });
    }
  } else {
    for (const s of mediaPaths(spec, new Set())) {
      if (PAGES.has(s) || !BoardFilePath.safeParse(s).success) continue;
      const p = path.join(root, ...s.split('/'));
      const bytes = fileSize(p);
      if (bytes !== null) {
        checkSource(p, [root]);
        files.push({ rel: s, src: p, bytes });
      }
    }
    files.sort((a, b) => a.rel.localeCompare(b.rel));
  }
  for (const f of files) if (f.bytes > BOARD_FILE_MAX_BYTES) problems.push(`${f.rel}: ${f.bytes} bytes; a board's file is at most ${BOARD_FILE_MAX_BYTES} (16 MB)`);
  if (files.length > BOARD_MAX_FILES) problems.push(`${files.length} files; a board holds at most ${BOARD_MAX_FILES}`);
  const total = files.reduce((n, f) => n + f.bytes, 0);
  if (total > BOARD_MAX_BYTES) problems.push(`${total} bytes of files; a board holds at most ${BOARD_MAX_BYTES} (512 MB)`);
  if (problems.length) throw new UsageError(`${root}: nothing was sent\n  ${problems.join('\n  ')}`);
  return { roots, entry, spec, files, listedBy };
}

export interface PutFrom { mediaRoot?: string; origin?: OriginIn; workspace?: string; title?: string | undefined; summary?: string | undefined; dryRun?: boolean; force?: boolean }

/** Today's --title and --summary: they take the place of the board's own title and description. */
export function withTitles(spec: unknown, f: { title?: string | undefined; summary?: string | undefined }): unknown {
  if (!spec || typeof spec !== 'object' || (f.title === undefined && f.summary === undefined)) return spec;
  const s = spec as { meta?: Record<string, unknown> };
  return { ...s, meta: { ...(s.meta ?? {}), ...(f.title !== undefined ? { title: f.title } : {}), ...(f.summary !== undefined ? { description: f.summary } : {}) } };
}

export async function putBoardFolder(dir: string, idFlag: string | undefined, io: Io, concurrency = 4, from: PutFrom = {}): Promise<number> {
  const folder = readBoardFolder(dir, from.mediaRoot);
  const spec = BoardSpec.safeParse(withTitles(folder.spec, from));
  if (!spec.success) {
    for (const e of issueList(spec.error)) io.err(`${CLI_NAME}: ${folder.entry}: ${e}`);
    io.err(`${CLI_NAME}: nothing was sent`);
    return EXIT.usage;
  }
  const id = idFlag ?? spec.data.meta.boardId;
  if (!id || !BoardId.safeParse(id).success) throw new UsageError('give the board an id: --id, or meta.boardId (letters, digits, dot, dash, underscore)');
  const check = await checkReput(io, id, spec.data, { force: Boolean(from.force), dryRun: Boolean(from.dryRun) });
  if (check.code !== null) return check.code;
  if (from.dryRun) {
    const sources = folder.files.map(({ rel, src, bytes }) => {
      const index = folder.roots.findIndex(r => within(r, src));
      return { path: rel, root: index === 0 ? 'board' : 'media', source: path.relative(folder.roots[index]!, src), bytes };
    });
    json(io, { ok: true, dryRun: true, boardId: id, title: spec.data.meta.title ?? null, sources, ...(check.changes ? { changes: check.changes } : {}), files: { listed: folder.files.length, by: folder.listedBy, bytes: folder.files.reduce((n, x) => n + x.bytes, 0) } });
    return EXIT.ok;
  }
  const { client } = clientFor(io);
  // One push: a retry of the same run dedupes on the server, a later put does not (push-id.ts).
  const at = new Date().toISOString();

  let next = 0; let uploaded = 0; let unchanged = 0; let bytes = 0; let failed: unknown = null;
  // The build this put names, path to sha256: the server serves these and no other upload (DECK-04).
  const named: Record<string, string> = {};
  const worker = async (): Promise<void> => {
    while (!failed && next < folder.files.length) {
      const f = folder.files[next++]!;
      try {
        checkSource(f.src, folder.roots);
        const fd = fs.openSync(f.src, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
        let body: Buffer;
        try {
          const st = fs.fstatSync(fd);
          checkSource(f.src, folder.roots);
          const now = fs.statSync(f.src);
          if (!st.isFile() || st.dev !== now.dev || st.ino !== now.ino || st.size !== f.bytes) throw new Error('file changed while preparing the upload');
          body = fs.readFileSync(fd);
        } finally { fs.closeSync(fd); }
        named[f.rel] = crypto.createHash('sha256').update(body).digest('hex');
        const r = await client.putBoardFile(id, { path: f.rel, content: body.toString('base64') }, pushId('board.file.put', id, f.rel, at));
        if (r.deduped) unchanged += 1; else uploaded += 1;
        bytes += r.bytes;
      } catch (e) {
        failed = e instanceof ApiError ? new ApiError(e.status, `${f.rel}: ${e.message}`, e.errors, e.body) : new Error(`${f.rel}: ${(e as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, concurrency)) }, worker));
  if (failed) {
    io.err(`${CLI_NAME}: the board was not put; ${uploaded + unchanged} of ${folder.files.length} files had gone up`);
    throw failed;
  }
  const r = await client.putBoard(id, spec.data, pushId('board.put', id, at), { ...(from.origin ? { origin: from.origin } : {}), ...(from.workspace ? { workspace: from.workspace } : {}), files: named });
  json(io, {
    ok: true, boardId: r.boardId, cards: r.cards, deduped: r.deduped, url: r.url,
    ...(check.changes ? { changes: check.changes } : {}),
    files: { listed: folder.files.length, by: folder.listedBy, uploaded, unchanged, bytes },
    wait: `${CLI_NAME} wait --board ${r.boardId}`,
  });
  return EXIT.ok;
}
