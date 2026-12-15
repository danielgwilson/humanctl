// humanctl post <post.json | ->  [--attach FILE]... [--shots row|pages] [--status done]
//   [--project NAME] [--session ID] [--agent NAME] [--id ID] [--workspace NAME] [--dry-run]
// humanctl post "title" [flags]   or   humanctl posts update <id> [flags]
//
// post-flags.ts builds the same block document as a JSON post. A dash reads
// stdin and a .json argument names a document. An existing ID updates that
// post. Validate local files first, upload each as an artifact, then post
// its ID. --attach adds an image group and one block per page. Large images
// are resized, remote attachments are fetched, and --skip-missing can omit
// missing files. A done post settles earlier reviews for the same session.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { ApiError, ARTIFACT_MAX_BYTES, CLI_NAME, extOf, isStoredId, MEDIA_TYPES, pageTitle, storedStatus, validatePost, type Block, type Client, type OriginIn, type Post, type PostPutDocument, type PostView } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, readJsonArg, type Io } from '../io.ts';
import { resolveWorkspace } from '../find-post.ts';
import { originFor, safeWorkspace, workspaceFor } from '../origin.ts';
import type { CliConfig } from '../config.ts';
import { pushId } from '../push-id.ts';
import { attached, settleAttached } from '../attach.ts';
import { startProgress } from '../progress.ts';
import { fitPictures } from '../fit.ts';
import { artifactKinds, documentOf, type Dropped, fieldsFromFlags, foldLikeToday, parseTodays, TODAYS_ONLY, type Fields, type MediaRef, type TodaysFlags } from '../post-flags.ts';
import { asksQuestion, mergeUpdate, unknownKinds } from '../post-update.ts';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function newPostId(now: Date = new Date()): string {
  return `p-${now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')}-${crypto.randomBytes(2).toString('hex')}`;
}

/**
 * --attach files as today's: pictures as one image (or images) block, then a page block per page. One that cannot go
 * stops the post, or with --skip-missing is left out with a line (attach.ts).
 */
export async function attachBlocks(files: string[], shots: 'row' | 'pages' | undefined, skipMissing: boolean, io: Io): Promise<Record<string, unknown>[]> {
  const pics: string[] = [];
  const pages: string[] = [];
  for (const a of settleAttached(await attached(files, io), skipMissing, io)) (a.kind === 'image' ? pics : pages).push(a.file);
  const out: Record<string, unknown>[] = [];
  if (pics.length === 1) out.push({ type: 'image', path: pics[0] });
  else if (pics.length > 1) out.push({ type: 'images', paths: pics, ...(shots ? { layout: shots } : {}) });
  for (const p of pages) out.push({ type: 'page', path: p });
  return out;
}

/** A page block with no title keeps its file's name as the row's title, as today labels an attachment. */
export function titlePages(doc: Record<string, unknown>): void {
  const postTitle = typeof doc.title === 'string' ? doc.title : '';
  if (!Array.isArray(doc.blocks)) return;
  doc.blocks = doc.blocks.map((b: unknown) => {
    const o = b && typeof b === 'object' ? b as Record<string, unknown> : null;
    if (!o || o.type !== 'page' || o.title !== undefined || typeof o.path !== 'string') return b;
    const t = pageTitle(path.basename(o.path), postTitle);
    return t.trim() ? { ...o, title: t } : b;
  });
}

/** A local file a block names, read and checked: every one before anything is sent. */
interface LocalFile { given: string; file: string; bytes: Buffer; artifactId: string; /** A picture over 4 MB, drawn again before it is sent (fit.ts). */ fit?: boolean }

/** Reads every picture, page and diff file the post names. Diffs become text; pictures and pages wait for upload. */
export function readFiles(doc: Post, postId: string, cwd: string, kept: ReadonlySet<string> = new Set()): { doc: Post; uploads: LocalFile[]; problems: string[] } {
  const problems: string[] = [];
  const uploads = new Map<string, LocalFile>();
  const taken = new Set(kept);
  const read = (given: string): Buffer | null => {
    const file = path.resolve(cwd, given);
    try { return fs.readFileSync(file); } catch (e) { problems.push(`cannot read ${given}: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`); return null; }
  };
  const upload = (given: string): string => {
    // An artifact this post keeps from the server (posts update, --artifact), or a path with no extension (an
    // upload's id as stored), is not a file here: the server checks it is there.
    if (kept.has(given) || isStoredId(given)) return given;
    const file = path.resolve(cwd, given);
    const had = uploads.get(file);
    if (had) return had.artifactId;
    const bytes = read(given);
    if (!bytes) return given;
    // A picture over 4 MB is made to fit and goes as a JPEG (fit.ts); a page over 4 MB stops the post.
    const fit = bytes.length > ARTIFACT_MAX_BYTES && MEDIA_TYPES[extOf(file)] === 'image';
    if (bytes.length > ARTIFACT_MAX_BYTES && !fit) { problems.push(`${given} is ${bytes.length} bytes; a page is at most ${ARTIFACT_MAX_BYTES}`); return given; }
    let n = uploads.size + 1;
    const ext = fit ? '.jpg' : extOf(file);
    const idFor = (k: number): string => { const suffix = `-${k}${ext}`; return `${postId.slice(0, 128 - suffix.length)}${suffix}`; };
    while (taken.has(idFor(n))) n += 1;
    const artifactId = idFor(n);
    taken.add(artifactId);
    uploads.set(file, { given, file, bytes, artifactId, ...(fit ? { fit: true } : {}) });
    return artifactId;
  };
  const blocks = doc.blocks.map((b): Block => {
    if (b.type === 'image') return { ...b, path: upload(b.path) };
    if (b.type === 'images') return { ...b, paths: b.paths.map(upload) };
    if (b.type === 'page') return { ...b, path: upload(b.path) };
    if (b.type === 'diff' && b.path !== undefined) {
      const bytes = read(b.path);
      return bytes ? { type: 'diff', text: bytes.toString('utf8') } : b;
    }
    return b;
  });
  return { doc: { ...doc, blocks }, uploads: [...uploads.values()], problems };
}

async function uploadAll(io: Io, client: Client, host: string, workspace: string, uploads: LocalFile[], updatedAt: string): Promise<{ file: string; artifact: string; bytes: number }[]> {
  const out: { file: string; artifact: string; bytes: number }[] = [];
  const progress = uploads.length ? startProgress(io, `uploading 1/${uploads.length}`) : undefined;
  try {
    for (const u of uploads) {
      progress?.say(`uploading ${out.length + 1}/${uploads.length} ${path.basename(u.file)}`);
      const name = u.fit ? `${path.basename(u.file).replace(/\.[A-Za-z0-9]+$/, '')}.jpg` : path.basename(u.file);
      const r = await client.putArtifact(host, workspace, u.artifactId, { name, content: u.bytes.toString('base64') }, pushId('artifact.put', u.artifactId, updatedAt));
      out.push({ file: u.file, artifact: r.id, bytes: u.bytes.length });
    }
  } finally { progress?.stop(); }
  return out;
}

const refuse = (io: Io, errors: string[], code: number = EXIT.usage): number => {
  for (const e of errors) io.err(`${CLI_NAME}: ${e}`);
  io.err(`${CLI_NAME}: nothing was sent`);
  return code;
};

/** The JSON document form: one argument that is - or a .json file. Anything else is today's form, post "title" [flags]. */
export function isDocumentForm(argv: string[]): boolean {
  const pos = parseArgs({ args: argv, options: { ...POST_OPTIONS, ...FLAG_OPTIONS }, strict: false, allowPositionals: true }).positionals;
  return pos.length === 1 && (pos[0] === '-' || /\.json$/i.test(pos[0]!));
}

const POST_OPTIONS = {
  attach: { type: 'string', multiple: true }, 'skip-missing': { type: 'boolean' }, shots: { type: 'string' }, status: { type: 'string' },
  project: { type: 'string' }, session: { type: 'string' }, agent: { type: 'string' },
  id: { type: 'string' }, workspace: { type: 'string' }, 'dry-run': { type: 'boolean' },
} as const;
const FLAG_OPTIONS = {
  title: { type: 'string' }, summary: { type: 'string' }, body: { type: 'string' }, artifact: { type: 'string', multiple: true },
  check: { type: 'string', multiple: true }, link: { type: 'string', multiple: true }, progress: { type: 'string' }, chart: { type: 'string' },
  stat: { type: 'string', multiple: true }, diff: { type: 'string', multiple: true }, repo: { type: 'string' },
} as const;

/** Today's form refuses with exit 1, as today's CLI did (process.exitCode = 1); the post file form keeps 2. */
async function todaysExit(io: Io, run: () => Promise<number>): Promise<number> {
  try { return await run(); } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    io.err(`${CLI_NAME}: ${e.message}`);
    return EXIT.failed;
  }
}

export async function postCommand(argv: string[], io: Io): Promise<number> {
  if (!isDocumentForm(argv)) return todaysExit(io, () => postFromFlags(argv, io));
  const todays = argv.find((a) => a.startsWith('--') && TODAYS_ONLY.includes(a.slice(2).replace(/=.*$/, '')));
  if (todays) throw new UsageError(`${todays.replace(/=.*$/, '')} goes with post "title" [flags]; a post file carries its words and proof as blocks`);
  const { values: f, positionals } = parse(argv, POST_OPTIONS, 1);
  const fromFile = positionals[0]!;
  if (f.shots !== undefined && f.shots !== 'row' && f.shots !== 'pages') throw new UsageError('--shots takes row (every image whole, side by side, the default) or pages (one image per page, each cut to one shape from its top)');
  if (f.shots !== undefined && !f.attach?.length) throw new UsageError('--shots goes with --attach');
  if (f.status !== undefined && f.status !== 'done') throw new UsageError('--status takes done in a post file; review, blocked and questions are blocks in the post (review, blocker, question, choices)');
  const raw = await readJsonArg(io, fromFile, 'post');
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>;
    if (f.attach?.length) r.blocks = [...(Array.isArray(r.blocks) ? r.blocks : []), ...await attachBlocks(f.attach, f.shots as 'row' | 'pages' | undefined, Boolean(f['skip-missing']), io)];
    titlePages(r);
  }
  const id = f.id ?? newPostId();
  if (!ID_RE.test(id)) throw new UsageError('--id must start with a letter or digit and hold only letters, digits, dot, dash or underscore');
  return sendPost(io, {
    raw, id,
    workspace: f.workspace !== undefined ? safeWorkspace(f.workspace) : workspaceFor(io.cwd),
    origin: originFor(io.env, io.cwd, { project: f.project, session: f.session, agent: f.agent, withHarnessSession: true }),
    ...(f.status === 'done' ? { status: 'done' as const } : {}),
    // A block's path is read from the post file's folder; a post on stdin, and --attach, from the current folder.
    base: fromFile === '-' ? io.cwd : path.dirname(path.resolve(io.cwd, fromFile)),
    dryRun: Boolean(f['dry-run']),
  });
}

export interface SendPost {
  raw: unknown; id: string; workspace: string; origin: OriginIn; status?: 'done'; hidden?: boolean; base: string;
  /** Ask again: the held answer and the close stop counting (today's ask create on an answered or closed ask, ask.ts). */
  reopen?: boolean;
  kept?: ReadonlySet<string>; dryRun?: boolean; titleOnly?: boolean; boards?: boolean; where?: (index: number, type: string) => string; refused?: number;
  /** The title is the one read from the stored post (posts update with no --title): the server keeps its own. */
  keepTitle?: boolean;
  /** Print nothing on success: a close follows and prints the one line. */
  quiet?: boolean;
  /** Flag pieces left out by foldLikeToday; printed as dropped:[...] when there are any. */
  dropped?: Dropped[];
  conn?: { client: Client; cfg: CliConfig; host: string };
}

/** Checks a post document, reads its files, uploads them and puts the post: both forms end here. */
export async function sendPost(io: Io, s: SendPost): Promise<number> {
  const opts = { ...(s.where ? { where: s.where } : {}), ...(s.titleOnly ? { titleOnly: true } : {}), ...(s.boards ? { boards: true } : {}) };
  const v = validatePost(s.raw, opts);
  if (!v.ok) return refuse(io, v.errors, s.refused);
  const files = readFiles(v.post, s.id, s.base, s.kept);
  if (files.problems.length) return refuse(io, files.problems, s.refused);
  // A picture over 4 MB goes as a JPEG drawn to fit, with a line that says so.
  const big = files.uploads.filter((u) => u.fit);
  const fitted = await fitPictures(big.map((u) => ({ file: u.given, bytes: u.bytes })), io);
  const unfit = fitted.flatMap((x) => ('problem' in x ? [x.problem] : []));
  if (unfit.length) return refuse(io, unfit, s.refused);
  big.forEach((u, i) => {
    const x = fitted[i]!;
    if ('problem' in x) return;
    const mb = (n: number): string => (n < 102400 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
    // A JPEG holds one frame and no see-through parts: the line says what that changes.
    const lost = [x.stilled ? 'it no longer moves (its first frame)' : '', x.whitened ? 'its see-through parts are white' : ''].filter(Boolean);
    io.err(`${CLI_NAME}: ${u.given} is ${mb(u.bytes.length)}, over a post's 4 MB; it goes as a ${mb(x.bytes.length)} JPEG, ${x.width} x ${x.height}${x.width !== x.from.width ? ` (from ${x.from.width} x ${x.from.height})` : ''}${lost.length ? `; ${lost.join(', and ')}` : ''}`);
    u.bytes = x.bytes;
  });
  // A diff read from its file is checked as the post format checks inline text (a hunk, at most 20000 characters).
  const again = validatePost(files.doc, opts);
  if (!again.ok) return refuse(io, again.errors, s.refused);
  const document: Post = files.doc;
  if (s.status === 'done' && storedStatus(document) !== 'fyi') return refuse(io, ['--status done goes on a post with no review, blocker, question or choices block'], s.refused);
  const status = s.status === 'done' ? { status: 'done' as const } : {};
  const hidden = { ...(s.hidden !== undefined ? { hidden: s.hidden } : {}), ...(s.reopen ? { reopen: true as const } : {}), ...(s.keepTitle ? { keepTitle: true as const } : {}) };
  if (s.dryRun && s.quiet) return EXIT.ok;
  const dropped = s.dropped?.length ? { dropped: s.dropped } : {};
  if (s.dryRun) { json(io, { ok: true, dryRun: true, id: s.id, workspace: s.workspace, document, origin: s.origin, ...status, ...hidden, ...dropped, uploads: files.uploads.map((u) => ({ file: u.file, artifact: u.artifactId, bytes: u.bytes.length })) }); return EXIT.ok; }
  const conn = s.conn ?? await (async () => { const { client, cfg } = clientFor(io); return { client, cfg, host: await hostOf(client, cfg) }; })();
  // Today's push id (RULE-06): kind, id and the time of this push, so a retry of this push dedupes and an edit does not.
  const updatedAt = new Date().toISOString();
  const uploaded = await uploadAll(io, conn.client, conn.host, s.workspace, files.uploads, updatedAt);
  const r = await conn.client.putPost(conn.host, s.workspace, s.id, { document: document as PostPutDocument, origin: s.origin, ...status, ...hidden }, pushId('post', s.id, updatedAt, s.status));
  // A post can save successfully while the owner's visibility rule keeps it hidden.
  if (r.note) io.err(`${CLI_NAME}: ${r.note}`);
  if (s.quiet) return EXIT.ok;
  const words = wordsOnly(document, r.id);
  if (words) io.err(`${CLI_NAME}: ${words}`);
  // Reviews and blockers can need attention without accepting answers.
  // Read the existing discussion before waiting for a new thread reply.
  const question = document.blocks.some(b => b.type === 'choices' || b.type === 'question');
  const wait = r.needsYou && question ? `${CLI_NAME} wait --post ${r.id} --workspace ${r.workspace}` : null;
  const thread = r.needsYou && !question ? { read: `${CLI_NAME} posts get ${r.key}` } : {};
  json(io, { ok: true, key: r.key, id: r.id, workspace: r.workspace, status: r.status, needsYou: r.needsYou, deduped: r.deduped, ...(uploaded.length ? { uploaded } : {}), wait, ...thread, ...dropped });
  return EXIT.ok;
}

// Recognize blocks that already give the reader a quick way to see the work.
// Other posts get a suggestion after sending. The post itself stays unchanged.
const SHOWS = new Set(['image', 'images', 'page', 'chart', 'stats', 'diff', 'progress', 'choices', 'board']);

/** The line for a post of words only, or null when it shows something. */
export function wordsOnly(doc: Post, id: string): string | null {
  if (doc.blocks.some((b) => SHOWS.has((b as { type: string }).type))) return null;
  return `this post is words only. If the work has something to show, add it: ${CLI_NAME} posts update ${id} with --attach `
    + `a picture (${CLI_NAME} shot <url> takes one at phone width), --stat "figure|label", --chart, --progress or --diff.`;
}

/** post "title" [today's flags] (post-flags.ts). */
async function postFromFlags(argv: string[], io: Io): Promise<number> {
  const { f, positionals } = parseTodays(argv, 'post');
  noServer(f);
  const title = positionals.join(' ').trim() || f.title || '';
  if (!title) throw new UsageError(`post requires a title, e.g. ${CLI_NAME} post "Feed v0 is up" --summary "..." --attach shot.png, or a post file: ${CLI_NAME} post post.json`);
  const id = f.id ?? newPostId();
  if (!ID_RE.test(id)) throw new UsageError('--id must be a plain name (letters, digits, . _ -)');
  const { fields } = await fieldsFromFlags(f, title, io);
  const dropped = foldLikeToday(fields, io);
  const x: Fields = { ...fields, title: fields.title ?? title };
  const conn = await kinds(io, f, x.media);
  const { doc, flagOf } = documentOf(x);
  const kept = new Set((x.media ?? []).flatMap((m) => (m.artifact !== undefined ? [m.artifact] : [])));
  return send(io, f, id, doc, flagOf, kept, x.status === 'done', conn, false, false, dropped);
}

/** posts update <id> [today's flags]: only the fields given change (post-update.ts). */
export async function postsUpdate(argv: string[], io: Io): Promise<number> {
  return todaysExit(io, async () => {
    const { f, positionals } = parseTodays(argv, 'posts update');
    noServer(f);
    const id = positionals[0];
    if (!id) throw new UsageError('posts update <id> [--status done] [--summary text] ...: the post id is missing');
    if (positionals.length > 1) throw new UsageError(`posts update takes one post id; the title goes in --title (got ${JSON.stringify(positionals[1])})`);
    if (!ID_RE.test(id)) throw new UsageError('--id must be a plain name (letters, digits, . _ -)');
    const { fields: next, given } = await fieldsFromFlags(f, f.title ?? '', io);
    const dropped = foldLikeToday(next, io);
    if (f.close && given.has('status') && next.status !== 'done') throw new UsageError('--close and --status disagree: --close is the same as --status done');
    // A field today's server would have left out keeps what it had, as today's fold did.
    for (const k of [...given]) if (next[k] === undefined) given.delete(k);
    const { client, cfg } = clientFor(io);
    const host = await hostOf(client, cfg);
    const conn = { client, cfg, host };
    // No --workspace: the id may be in another folder of this host (find-post.ts); later steps read f.workspace.
    if (f.workspace === undefined) f.workspace = await resolveWorkspace(io, client, host, id, workspaceFor(io.cwd), ['post', 'ask']);
    const workspace = safeWorkspace(f.workspace);
    await kinds(io, f, next.media, conn);
    const view = await found(() => client.getPost(host, workspace, id));
    // Applying --status done to a question also closes it. This includes
    // imported asks, so a waiting agent can see the work has ended.
    const viaStatus = given.has('status') && next.status === 'done';
    const done = viaStatus || Boolean(f.close);
    const ask = !view && done ? await found(() => client.getPost(host, workspace, id, 'ask')) : null;
    // A close names a post or an ask the server holds; one it does not hold is an error, not a new post.
    if (done && !view && !ask) throw new UsageError(`posts update ${id}: no post or ask by that id in ${workspace} on ${host}; nothing was sent`);
    if (ask || (view && done && asksQuestion(view))) {
      if (viaStatus && !f.close) io.err(`${CLI_NAME}: --status done on a post that asks a question closes it; say so with --close (--status done keeps working for now)`);
      given.delete('status');
      const rest = [...given].length > 0 || f.hidden || f.shown;
      let r: number = EXIT.ok;
      if (view && rest) {
        const m = mergeUpdate(view, next, given);
        if ('problem' in m) throw new UsageError(`posts update: ${m.problem}`);
        r = await send(io, f, id, m.doc, m.flagOf, m.kept, false, conn, true, !given.has('title'), dropped);
      } else if (ask && [...given].length > 0) {
        // An ask holds no fields, and a post of the same id beside it would be a ghost: close it alone.
        throw new UsageError(`posts update ${id}: ${id} is an ask, which holds no fields to update; close it alone with --close. nothing was sent`);
      }
      if (r !== EXIT.ok) return r;
      const kind = ask ? 'ask' as const : 'post' as const;
      if (f['dry-run']) { json(io, { ok: true, dryRun: true, id, workspace, close: { kind, status: 'withdrawn' }, ...(dropped.length ? { dropped } : {}) }); return EXIT.ok; }
      const c = await client.close(host, workspace, id, {}, kind);
      json(io, { ok: true, id, workspace, kind, closed: c.closed, needsYou: c.needsYou, ...(dropped.length ? { dropped } : {}) });
      return EXIT.ok;
    }
    if (!view) {
      // Today's update of a post the server did not hold made one, titled with its id when no --title came.
      const x: Fields = { ...next, title: next.title || id };
      const { doc, flagOf } = documentOf(x);
      return send(io, f, id, doc, flagOf, new Set((x.media ?? []).flatMap((m) => (m.artifact ? [m.artifact] : []))), x.status === 'done', conn, false, false, dropped);
    }
    const m = mergeUpdate(view, next, given);
    if ('problem' in m) throw new UsageError(`posts update: ${m.problem}`);
    // Its title is the stored one unless --title came: the server keeps its own (keepTitle), so a board put's rename
    // between this read and this put stands.
    return send(io, f, id, m.doc, m.flagOf, m.kept, m.status === 'done' || Boolean(f.close), conn, false, !given.has('title'), dropped);
  });
}

/** The item, or null when the server holds none by that id (404). */
async function found(get: () => Promise<PostView>): Promise<PostView | null> {
  try { return await get(); } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/** --no-server: today skipped the send, and a post lives only on the server, so nothing happens and it fails. */
function noServer(f: TodaysFlags): void {
  if (f['no-server']) throw new UsageError('--no-server sends nothing, and a post lives only on the server; nothing was sent');
}

/** An --artifact id with no extension is a picture or a page: the server's copy says which (a HEAD, nothing sent). */
async function kinds(io: Io, f: TodaysFlags, media: MediaRef[] | undefined, conn?: SendPost['conn']): Promise<SendPost['conn'] | undefined> {
  const unknown = unknownKinds(media);
  if (!unknown.length) return conn;
  const c = conn ?? await (async () => { const { client, cfg } = clientFor(io); return { client, cfg, host: await hostOf(client, cfg) }; })();
  await artifactKinds(unknown, io, c.cfg, c.host, f.workspace !== undefined ? safeWorkspace(f.workspace) : workspaceFor(io.cwd));
  return c;
}

function send(io: Io, f: TodaysFlags, id: string, doc: unknown, flagOf: string[], kept: Set<string>, done: boolean, conn?: SendPost['conn'], quiet = false, keepTitle = false, dropped: Dropped[] = []): Promise<number> {
  return sendPost(io, {
    quiet, dropped,
    ...(keepTitle ? { keepTitle: true } : {}),
    raw: doc, id,
    workspace: f.workspace !== undefined ? safeWorkspace(f.workspace) : workspaceFor(io.cwd),
    origin: originFor(io.env, io.cwd, { project: f.project, session: f.session, agent: f.agent, repo: f.repo, withHarnessSession: true }),
    ...(done ? { status: 'done' as const } : {}),
    ...(f.hidden ? { hidden: true } : f.shown ? { hidden: false } : {}),
    base: io.cwd, kept, dryRun: Boolean(f['dry-run']), titleOnly: true, boards: true, refused: EXIT.failed,
    where: (i, t) => `${flagOf[i] ?? `blocks[${i}]`} (${t})`,
    ...(conn ? { conn } : {}),
  });
}
