// humanctl ask create|update|get|list|close|delete
//
// An ask is a Feed post with choices. The --workspace directory (by default the
// current directory) determines the workspace ID and the repository. Use the same
// directory to create, fetch or close an ask. These commands store it on the server.
//
// The page shows the summary (defaulting to the prompt), attachments, choices and
// Details. Each --option takes id|Label|Description. With no options we supply
// two defaults. --recommended and --reason explain the suggested answer. Each of
// --unblocks, --why-now and --if-ignored may be given independently. Warn when
// truncating one of these fields to 300 characters. Older posts encoded Details
// as text lines. An update moves those lines into the choices block.
//
// The JSON view keeps the ask fields, including response.options and response.answer.
// Imported asks use a separate item kind. When no post has the requested ID, get,
// close and delete look for an imported ask. Deleting closes the ask as deleted.
// See packages/api/src/wait-outcome.ts for wait results and src/io.ts for exit codes.

import path from 'node:path';

import { ApiError, CLI_NAME, type PostView, type WaitOutcome } from '@humanctl/api';

import { parse as parseFlags, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, printOutcome, TimeoutUsageError, timeoutSeconds, type Io } from '../io.ts';
import { resolveWorkspace } from '../find-post.ts';
import { parseThreadKey } from '../thread-key.ts';
import { originFor, workspaceFor } from '../origin.ts';
import { artifactKinds, fieldBlocks, fieldsFromFlags, type MediaRef } from '../post-flags.ts';
import { settled, waitForAnswer } from '../wait-answer.ts';
import { sendPost } from './post.ts';

type Kind = 'post' | 'ask';
type Block = Record<string, unknown>;
interface Option { id: string; label: string; description: string }

const S = { type: 'string' } as const;
const M = { type: 'string', multiple: true } as const;
const B = { type: 'boolean' } as const;
const COMMON = { workspace: S, 'no-server': B, 'require-server': B, 'dry-run': B };
const WRITE = {
  ...COMMON, title: S, prompt: S, summary: S, artifact: M, attach: M, 'skip-missing': B, option: M, recommended: S, reason: S, unblocks: S,
  escalation: S, 'why-now': S, 'if-ignored': S, status: S, session: S, agent: S, project: S, id: S, 'clear-answer': B,
} as const;
const PLACEHOLDER: Option[] = [
  { id: 'looks-good', label: 'Looks good', description: 'Proceed with this direction.' },
  { id: 'revise', label: 'Needs revision', description: 'Adjust the work and bring back another pass.' },
];
/** Map each Details flag to its legacy text label and its field in the choices block. */
const LINES: Array<[flag: 'unblocks' | 'why-now' | 'if-ignored', label: string, field: 'unblocks' | 'whyNow' | 'ifIgnored']> = [
  ['unblocks', 'Unblocks', 'unblocks'], ['why-now', 'Why now', 'whyNow'], ['if-ignored', 'If ignored', 'ifIgnored'],
];
/** Today's hub cut the reason and each Details row at 300 characters (lib/hub-store.ts:585-588). */
const DETAIL_MAX = 300;
/** Today's Details label for the reason (lib/hub-page.ts:737). */
const WHY = 'Why the default: ';

/** Today's slugify (bin/cli-util.ts:153): lowercase, runs of anything else one dash, no dash at either end, then the
 *  first 64 characters, so a long title gives today's id and a re-made ask finds the one it made before. */
export const slugify = (v: string): string => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

/** Today's parseOptionSpec, as the contract reads it: "choice-id|Label|Description"; the id from the label when empty. */
export function parseOption(spec: string): Option {
  const [id, label, ...rest] = spec.split('|');
  const l = label?.trim();
  if (!l) throw new UsageError(`Invalid --option "${spec}". Use "choice-id|Label|Description".`);
  return { id: id?.trim() ? id.trim() : slugify(l), label: l, description: rest.join('|').trim() || l };
}

function parse<O extends Record<string, { type: 'string' | 'boolean'; multiple?: boolean }>>(argv: string[], options: O, cmd: string, positionals: number) {
  let r;
  try { r = parseFlags(argv, options, positionals); } catch (e) { throw e instanceof UsageError ? new UsageError(`humanctl ask ${cmd}: ${e.message}`) : e; }
  if ((r.values as Record<string, unknown>)['no-server']) throw new UsageError('--no-server sends nothing, and an ask lives only on the server now; nothing was sent');
  return r;
}

/** The folder the ask belongs to (today's --workspace, default the current one), its post workspace and its base for files. */
function place(io: Io, ws: string | undefined): { dir: string; workspace: string } {
  const dir = path.resolve(io.cwd, ws ?? '.');
  return { dir, workspace: workspaceFor(dir) };
}

/** The ask's parts, read back from a post (or from an ask imported from today's store). */
interface Parts { title: string; summary?: string; prompt: string; options: Option[]; recommended?: string; reason?: string; lines: Partial<Record<'unblocks' | 'why-now' | 'if-ignored', string>>; blocked: boolean; media: Block[]; escalation?: string }

function partsOf(v: PostView): Parts {
  const blocks = v.blocks as Block[];
  const ch = blocks.find((b) => b.type === 'choices' || b.type === 'question') as (Block & { question?: string; text?: string; options?: Option[]; recommended?: string; why?: string; unblocks?: string; whyNow?: string; ifIgnored?: string; escalation?: string }) | undefined;
  const lines: Parts['lines'] = {};
  let whyLine: string | undefined;
  for (const b of blocks) {
    if (b.type !== 'text' || typeof b.text !== 'string') continue;
    for (const [flag, label] of LINES) if (b.text.startsWith(`${label}: `)) lines[flag] = b.text.slice(label.length + 2);
    if (b.text.startsWith(WHY)) whyLine = b.text.slice(WHY.length);
  }
  const d = v.details;
  for (const [flag, , field] of LINES) if (ch?.[field]) lines[flag] = ch[field];
  if (d?.unblocks && !lines.unblocks) lines.unblocks = d.unblocks;
  if (d?.whyNow && !lines['why-now']) lines['why-now'] = d.whyNow;
  if (d?.ifIgnored && !lines['if-ignored']) lines['if-ignored'] = d.ifIgnored;
  const summary = blocks.find((b) => b.type === 'text' && b.role === 'summary') as { text?: string } | undefined;
  return {
    title: v.title ?? v.id,
    ...(summary?.text ? { summary: summary.text } : v.summary ? { summary: v.summary } : {}),
    // An ask imported from today's store shows the prompt as its text and the title as the question (reads/asks.ts).
    prompt: (v.kind === 'ask' ? v.summary : undefined) ?? ch?.question ?? ch?.text ?? '',
    options: (ch?.options ?? []).map((o) => ({ id: o.id, label: o.label, description: o.description ?? o.label })),
    ...(ch?.recommended ? { recommended: ch.recommended } : {}),
    ...(ch?.why ? { reason: ch.why } : whyLine ? { reason: whyLine } : d?.reason ? { reason: d.reason } : {}),
    lines,
    blocked: blocks.some((b) => b.type === 'blocker'),
    media: blocks.filter((b) => b.type === 'image' || b.type === 'images' || b.type === 'page' || b.type === 'media'),
    // Today's --escalation, kept apart from the blocker block (an ask imported from today's store has it in details).
    ...(ch?.escalation ? { escalation: ch.escalation } : d?.escalation ? { escalation: d.escalation } : {}),
  };
}

/** The post document an ask makes (the contract's translation; see the top of this file). */
export function askDocument(p: Parts, project?: string): { title: string; project?: string; blocks: Block[] } {
  const blocks: Block[] = [];
  const summary = p.summary ?? p.prompt;
  if (summary) blocks.push({ type: 'text', text: summary, role: 'summary' });
  blocks.push(...p.media);
  // The reason and the Details rows ride on the choices block, with or without a recommendation; the page draws them
  // under Details, as today's did (lib/hub-page.ts:737).
  blocks.push({
    type: 'choices', question: p.prompt, options: p.options,
    ...(p.recommended ? { recommended: p.recommended } : {}), ...(p.reason ? { why: p.reason } : {}),
    ...(p.escalation && p.escalation !== 'ask' ? { escalation: p.escalation } : {}),
    ...Object.fromEntries(LINES.filter(([flag]) => p.lines[flag]).map(([flag, , field]) => [field, p.lines[flag]])),
  });
  if (p.blocked) blocks.push({ type: 'blocker', text: p.title });
  return { title: p.title, ...(project ? { project } : {}), blocks };
}

/** Today's ask object, from the post that holds it. */
export function askView(v: PostView): Record<string, unknown> {
  const p = partsOf(v);
  const a = v.answer;
  const status = v.closed ? v.closed.status : a ? 'answered' : p.blocked ? 'blocked' : 'open';
  return {
    // Today's escalation was its own flag (default ask); --status blocked left it ask (bin/humanctl.ts:393-394).
    id: v.id, key: v.key, title: p.title, summary: p.summary ?? p.prompt, status, escalation: p.escalation ?? 'ask', prompt: p.prompt,
    ...(p.reason ? { reason: p.reason } : {}),
    ...(p.lines.unblocks ? { unblocks: p.lines.unblocks } : {}),
    ...(p.lines['why-now'] ? { whyNow: p.lines['why-now'] } : {}),
    ...(p.lines['if-ignored'] ? { ifIgnored: p.lines['if-ignored'] } : {}),
    // Today's artifactIds: the uploads the ask shows (a picture's or page's id on the server).
    artifactIds: p.media.flatMap((b) => [b.path, ...(Array.isArray(b.paths) ? b.paths : []), ...(Array.isArray(b.artifacts) ? b.artifacts : [])]).filter((x): x is string => typeof x === 'string'),
    response: {
      type: 'single-select',
      recommendedBy: p.recommended ? 'agent' : 'implicit',
      options: p.options.map((o) => ({ ...o, recommended: o.id === p.recommended })),
      ...(a ? { answer: answerOf(a) } : {}),
    },
    ...(v.closed ? { close: { status: v.closed.status, proceededWith: v.closed.proceededWith ?? undefined, note: v.closed.note ?? undefined, closedAt: v.closed.at } } : {}),
    origin: { ...v.origin, host: v.host, workspace: v.workspace },
    createdAt: v.createdAt, updatedAt: v.updatedAt,
  };
}

/** Today's answer shape (a note alone is choice __note__). */
function answerOf(a: NonNullable<PostView['answer']>): Record<string, unknown> {
  return { choiceId: a.choiceId ?? '__note__', ...(a.note ? { note: a.note } : {}), via: 'hub', actor: 'human', answeredAt: a.at };
}

async function conn(io: Io) {
  const { client, cfg } = clientFor(io);
  return { client, cfg, host: await hostOf(client, cfg) };
}

/** The post that holds the ask: a post by this id, else an ask imported from today's store. An ask closed as deleted
 *  is not found, as today, whose ask delete removed the local copy that get, update and close read (bin/humanctl.ts:551). */
async function findAsk(io: Io, c: Awaited<ReturnType<typeof conn>>, workspace: string, id: string, exact?: Kind): Promise<{ v: PostView; kind: Kind }> {
  for (const kind of exact ? [exact] : ['post', 'ask'] as const) {
    try {
      const v = await c.client.getPost(c.host, workspace, id, kind);
      if (v.closed?.status === 'deleted') break;
      return { v, kind };
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }
  throw new UsageError(`Ask ${id} not found.`);
}

async function write(argv: string[], io: Io, cmd: 'create' | 'update'): Promise<number> {
  const { values: f, positionals } = parse(argv, WRITE, cmd, cmd === 'update' ? 1 : 0);
  const { dir, workspace } = place(io, f.workspace);
  if (cmd === 'create' && (!f.title || !f.prompt)) throw new UsageError('humanctl ask create requires --title and --prompt');
  if (cmd === 'update' && !positionals[0]) throw new UsageError('humanctl ask update requires an ask id');
  const c = f['dry-run'] && cmd === 'create' ? undefined : await conn(io);
  let id: string;
  let before: Parts | undefined;
  let kept = new Set<string>();
  if (cmd === 'update') {
    id = positionals[0]!;
    if (f['clear-answer']) throw new UsageError('--clear-answer: the first answer stays on the server; ask again with a new id');
    const found = await findAsk(io, c!, workspace, id);
    if (found.kind === 'ask') throw new UsageError(`Ask ${id} was made before the switch to the new server; close it (humanctl ask close ${id}) and create a new one`);
    before = partsOf(found.v);
    kept = new Set(before.media.flatMap((b) => [b.path, ...(Array.isArray(b.paths) ? b.paths : [])]).filter((x): x is string => typeof x === 'string'));
  } else {
    id = slugify(f.id ?? f.title!) || `ask-${Date.now()}`;
  }
  const title = f.title ?? before?.title ?? '';
  // Today: --option replaces the options and drops the recommendation unless --recommended comes with it.
  let options = f.option?.length ? f.option.map(parseOption) : before?.options ?? [];
  if (!options.length) options = PLACEHOLDER;
  const rec = f.recommended ?? (f.option?.length ? undefined : before?.recommended);
  if (rec !== undefined && !options.some((o) => o.id === rec)) throw new UsageError(`--recommended ${rec} is not an option of ask ${id}: ${options.map((o) => o.id).join(', ')}`);
  if ((f.attach?.length ?? 0) > 4) throw new UsageError('--attach accepts up to 4 files');
  // Today's hub cut these at 300 characters without a word; here a line says so, as post-flags.ts cut does.
  const cut = (s: string, flag: string, max = DETAIL_MAX): string => {
    if (s.length <= max) return s;
    io.err(`${CLI_NAME}: --${flag} is cut to ${max} characters, as today`);
    return s.slice(0, max);
  };
  const lines: Parts['lines'] = { ...before?.lines };
  for (const [flag] of LINES) if (f[flag] !== undefined) lines[flag] = cut(f[flag], flag);
  const status = f.status?.toLowerCase();
  if (status !== undefined && status !== 'open' && status !== 'blocked') throw new UsageError('--status is open or blocked');
  // Today's --escalation, cut at 16 as today's hub did (lib/hub-store.ts:584); an update without it keeps the one before.
  // An update's --status open on an ask whose escalation is block drops that escalation, or the ask stays blocked.
  const kept0 = status === 'open' && before?.escalation === 'block' ? undefined : before?.escalation;
  const escalation = f.escalation !== undefined ? cut(f.escalation, 'escalation', 16) : kept0;
  // Blocked as today's askGroup: the status is blocked (--status, else as it was; an update's --escalation alone leaves
  // the status, bin/humanctl.ts:464-465), or the escalation is block.
  const blocked = (status !== undefined ? status === 'blocked' : before?.blocked ?? false) || escalation === 'block';

  // The pictures and pages: today's post --attach and --artifact (post-flags.ts), added to what the ask already shows.
  // An --attach that cannot go stops the ask, as it stops a post; --skip-missing leaves it out with a line.
  const { fields } = await fieldsFromFlags({ ...(f.attach ? { attach: f.attach } : {}), ...(f.artifact ? { artifact: f.artifact } : {}), ...(f['skip-missing'] ? { 'skip-missing': true } : {}) }, title, io);
  const refs: MediaRef[] = fields.media ?? [];
  const unknown = refs.filter((m) => m.artifact && !m.type);
  if (unknown.length && c) await artifactKinds(unknown, io, c.cfg, c.host, workspace);
  // Today stored an attached page under the ask's title, and its row showed that title. A page row holds 120
  // characters (blocks.ts PageBlock) and an ask's title 300, so the row's copy is cut there; the ask keeps its title.
  const media = [...(before?.media ?? []), ...fieldBlocks({ media: refs }, 'media', title).blocks.map((b) => (b.type === 'page' ? { ...b, title: title.slice(0, 120) } : b))];

  const parts: Parts = {
    title,
    // A summary that was today's default (the prompt) follows a new prompt; one the agent gave stays.
    ...(f.summary !== undefined ? { summary: f.summary } : before?.summary && before.summary !== before.prompt ? { summary: before.summary } : {}),
    prompt: f.prompt ?? before?.prompt ?? '',
    options, ...(rec ? { recommended: rec } : {}),
    ...(f.reason !== undefined ? { reason: cut(f.reason, 'reason') } : before?.reason ? { reason: before.reason } : {}),
    lines, blocked, media, ...(escalation ? { escalation } : {}),
  };
  // Creating an ask again with the same ID reopens it if it was answered or
  // closed. Replacing an open question needs no separate reopen request.
  let reopen = false;
  if (cmd === 'create' && c) {
    try { const prior = await c.client.getPost(c.host, workspace, id); reopen = Boolean(prior.answer || prior.closed); } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
  }
  // A choice always works by itself. A question block requests free text.
  if (!io.json) {
    const missing = [...(rec ? [] : ['--recommended']), ...(parts.reason ? [] : ['--reason'])];
    if (options === PLACEHOLDER) io.err(`${CLI_NAME}: ask ${id}: no --option. Offering "Looks good" and "Needs revision". For words only, post a question block.`);
    else if (missing.length) io.err(`${CLI_NAME}: ask ${id}: no ${missing.join(' or ')}. Any option still works in one tap.`);
    if (!media.length) io.err(`${CLI_NAME}: ask ${id}: no artifact attached; the human will answer from the prompt alone (--attach <file>)`);
  }
  const origin = originFor(io.env, dir, { project: f.project, session: f.session, agent: f.agent, withHarnessSession: true });
  const doc = askDocument(parts, f.project);
  const sent = await sendPost(io, { raw: doc, id, workspace, origin, base: io.cwd, kept, reopen, dryRun: Boolean(f['dry-run']), quiet: !f['dry-run'], refused: EXIT.failed, ...(c ? { conn: c } : {}) });
  if (sent !== EXIT.ok || f['dry-run']) return sent;
  const v = await c!.client.getPost(c!.host, workspace, id);
  json(io, { ok: true, ask: askView(v), path: null, hub: { configured: true, pushed: true, url: c!.cfg.server, key: v.key } });
  return EXIT.ok;
}

async function get(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { ...COMMON, wait: B, timeout: S }, 'get', 1);
  const raw = positionals[0];
  if (!raw) throw new UsageError('humanctl ask get requires an ask id');
  const address = parseThreadKey(raw);
  if (address?.kind === 'note' || (address && f.workspace !== undefined)) throw new UsageError('use a post or ask key by itself, without --workspace');
  const id = address?.id ?? raw;
  const seconds = f.wait ? timeoutSeconds(f.timeout) : 0;
  const placed = place(io, f.workspace);
  const c = await conn(io);
  if (address && address.host !== c.host) throw new UsageError('the question belongs to another machine');
  const workspace = address?.workspace ?? (f.workspace !== undefined ? placed.workspace : await resolveWorkspace(io, c.client, c.host, id, placed.workspace, ['post', 'ask']));
  const found = await findAsk(io, c, workspace, id, address?.kind);
  if (!f.wait) { json(io, askView(found.v)); return EXIT.ok; }

  const decorate = (o: WaitOutcome, v: PostView): WaitOutcome => o.kind === 'answered' && v.answer
    // The ask object says answered here even when the ask was closed later: the answer was heard, so ok and status agree.
    ? { ...o, ask: { ...askView(v), status: 'answered' }, answer: answerOf(v.answer) }
    // ask get printed closed:true before; wait prints the close object. Both are truthy; the outcome allows either.
    : o.kind === 'closed' ? { ...o, closed: true }
    : o;
  const first = settled(found.v, id, 0);
  if (first) return printOutcome(io, decorate(first, found.v));
  io.err(`${CLI_NAME}: waiting on ask ${id}`);
  const { outcome, post } = await waitForAnswer({ client: c.client, host: c.host, workspace, id, kind: found.kind }, seconds);
  return printOutcome(io, post ? decorate(outcome, post) : outcome);
}

/** Today's askStatusRank (bin/humanctl.ts:140) for the statuses askView makes: blocked, open, answered, then the rest. */
const RANK: Record<string, number> = { blocked: 0, open: 1, answered: 3 };

async function list(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, COMMON, 'list', 0);
  const { workspace } = place(io, f.workspace);
  const c = await conn(io);
  // Today listed every ask kept in the workspace folder, closed ones too; ask delete removed its copy. Here: every ask
  // this host has in that workspace, from every page of the feed, less those closed as deleted.
  const seen = new Map<string, PostView>();
  let before: string | undefined;
  for (let pages = 0; pages < 500; pages += 1) {
    const page = await c.client.feed({ limit: 200, ...(before ? { before } : {}) });
    for (const v of page.items) {
      const isAsk = v.kind === 'ask' || (v.blocks as Block[]).some((b) => b.type === 'choices' || b.type === 'question');
      if (isAsk && v.host === c.host && v.workspace === workspace && v.closed?.status !== 'deleted') seen.set(v.key, v);
    }
    if (!page.next || page.next === before) break;
    before = page.next;
  }
  // In today's order: by status (askStatusRank), then the newest change first.
  const asks = [...seen.values()].map(askView).sort((a, b) =>
    (RANK[String(a.status)] ?? 9) - (RANK[String(b.status)] ?? 9) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  json(io, asks);
  return EXIT.ok;
}

async function close(argv: string[], io: Io, deleting: boolean): Promise<number> {
  const opts = deleting ? COMMON : { ...COMMON, status: S, 'proceeded-with': S, note: S };
  const { values: f, positionals } = parse(argv, opts, deleting ? 'delete' : 'close', 1);
  const id = positionals[0];
  if (!id) throw new UsageError(`humanctl ask ${deleting ? 'delete' : 'close'} requires an ask id`);
  const placed = place(io, f.workspace);
  const c = await conn(io);
  const workspace = f.workspace !== undefined ? placed.workspace : await resolveWorkspace(io, c.client, c.host, id, placed.workspace, ['post', 'ask']);
  const found = await findAsk(io, c, workspace, id);
  const g = f as Record<string, unknown>;
  // Today's statuses: withdrawn (the default), expired, closed; delete closed it as deleted (bin/humanctl.ts:566).
  const raw = typeof g.status === 'string' ? g.status : 'withdrawn';
  const status = deleting ? 'deleted' : raw === 'expired' ? 'expired' : 'withdrawn';
  const proceededWith = typeof g['proceeded-with'] === 'string' ? g['proceeded-with'] : undefined;
  const opts2 = partsOf(found.v).options;
  if (proceededWith !== undefined && opts2.length && !opts2.some((o) => o.id === proceededWith)) throw new UsageError(`Choice ${proceededWith} is not an option of ask ${id}.`);
  if (f['dry-run']) { json(io, { ok: true, dryRun: true, id, workspace, close: { kind: found.kind, status, ...(proceededWith ? { proceededWith } : {}) } }); return EXIT.ok; }
  await c.client.close(c.host, workspace, id, { status, ...(proceededWith ? { proceededWith } : {}), ...(typeof g.note === 'string' ? { note: g.note } : {}) }, found.kind);
  if (deleting) { json(io, { ok: true, deleted: { type: 'ask', id }, hub: { configured: true, pushed: true, url: c.cfg.server } }); return EXIT.ok; }
  const v = await c.client.getPost(c.host, workspace, id, found.kind);
  json(io, { ok: true, ask: askView(v), hub: { configured: true, pushed: true, url: c.cfg.server } });
  return EXIT.ok;
}

/** create, update, get, list, close and delete; answer stays retired (retired.ts): the person answers on the page. */
export async function askVerb(sub: string, argv: string[], io: Io): Promise<number | null> {
  // Today's refusals exit 1 (bin/humanctl.ts uses process.exit(1)); run.ts reports a UsageError with 2.
  const today = async (run: () => Promise<number>): Promise<number> => {
    try { return await run(); } catch (e) {
      if (e instanceof UsageError && !(e instanceof TimeoutUsageError)) { io.err(`${CLI_NAME}: ${e.message}`); return EXIT.failed; }
      throw e;
    }
  };
  if (sub === 'create' || sub === 'update') return today(() => write(argv, io, sub));
  if (sub === 'get') return today(() => get(argv, io));
  if (sub === 'list') return today(() => list(argv, io));
  if (sub === 'close' || sub === 'delete') return today(() => close(argv, io, sub === 'delete'));
  return null;
}
