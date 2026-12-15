// The feed from an agent's side (C3), as today's feed commands (bin/hub-commands.ts:864-955):
//
//   humanctl feed [status]                       what waits on the person (a token: its own host's posts)
//   humanctl feed list [--limit 20] [--needs-you] the rows the Feed tab shows, newest first
//   humanctl feed follow [--here] [--once] [--timeout S] [--skip KINDS | --kinds KINDS] [--notices [--quiet 3m] [--every 10m]]
//
// follow prints one JSON line per thing the person does on this machine's items (a reply, an answer, Seen, a
// close, a vote or note on its board), pushed by the server's stream. It reconnects by itself with the last seq it
// heard, so a short drop loses nothing; a gap the server cannot replay is printed. --here keeps this folder's items
// only, --once exits after the first, --timeout S stops after S seconds (exit 3 when nothing came). Timers, living
// only as long as the command: a watchdog every 15 s reconnects a stream silent for 45 s (the server pings every
// 15 s, and a ping counts as hearing it); a reconnect waits 1, 2, 5, then 15 s.
//
// --skip vote,board-note drops those kinds of line; --kinds reply,ask.answer,post.ack keeps only those (the `kind` field
// of each printed line; an unknown name is a usage error). The two do not go together. They apply to --notices too.
// Down, up and gap lines are not changes and always print. A 400 or other 4xx ends the command; 408, 425, 429 and 5xx retry. Do not pipe this command through `grep` in Claude Code
// (its grep function held every line back): use the flags.
//
// --notices prints one short line per item instead (src/notices.ts): once the item has been quiet for --quiet, or at
// most every --every while it keeps going. --json makes each notice a JSON object. Up, down and gap print too: as
// their JSON lines under --json, else as `stream up`, `stream down: why`, `stream gap: why`. --once does not go with it.

import { ApiError, Change, CLI_NAME, type PostView } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, json, type Io } from '../io.ts';
import { workspaceFor } from '../origin.ts';
import { askAsToday } from '../ask-item.ts';
import { todayChange, todayKind } from './inbox.ts';
import { describe, Notices, noticeView, type Notice, type NoticeLine } from '../notices.ts';

/** 3m, 90s, 2h, or a bare number of seconds. */
export function durationMs(raw: string, flag: string): number {
  const m = /^(\d+(?:\.\d+)?)([smh])?$/.exec(raw);
  if (!m || !(Number(m[1]) > 0)) throw new UsageError(`${flag} takes a duration such as 90s, 3m or 1h`);
  return Number(m[1]) * { s: 1000, m: 60_000, h: 3_600_000 }[m[2] ?? 's']!;
}

type Client = ReturnType<typeof clientFor>['client'];

export interface DueNotice { notice: Notice; title: string | null; total: number | null; line: NoticeLine }

/** The notices due now, with each item's title (and a board's card count) from the server when it answers. */
export async function dueNotices(notices: Notices, client: Client, all = false): Promise<DueNotice[]> {
  const due = notices.due(Date.now(), all);
  if (due.length === 0) return [];
  const titles = new Map<string, string>();
  const boards = new Map<string, { title: string; cards: number; voted: number }>();
  try {
    if (due.some((n) => n.kind === 'board')) for (const b of (await client.boards()).boards) boards.set(b.boardId, b);
    if (due.some((n) => n.kind !== 'board')) for (const p of (await client.feed({ limit: 200 })).items) if (p.title) titles.set(p.key, p.title);
  } catch { /* a notice with the id is better than none */ }
  const now = Date.now();
  return due.map((n) => {
    const board = n.kind === 'board' ? boards.get(n.id) : undefined;
    const title = board?.title ?? titles.get(`${n.kind}:${n.host}/${n.workspace}/${n.id}`) ?? null;
    const total = notices.setBoardProgress(n, board);
    return { notice: n, title, total, line: describe(n, now, title, total) };
  });
}

/** Print the notices due now. */
async function printDue(notices: Notices, client: Client, io: Io, all = false): Promise<void> {
  for (const d of await dueNotices(notices, client, all)) {
    if (io.json) json(io, { event: 'notice', ...noticeView(d.notice), title: d.title, total: d.total, line: d.line.text, read: d.line.read });
    else io.out(d.line.text);
    // Counted as printed only once the writer returned; one that throws leaves this and the later notices due.
    notices.commit([d.notice], Date.now());
  }
}

const DELAYS = [1000, 2000, 5000, 15000];

/** Today's queue group for a waiting item (lib/hub-store.ts QueueGroup). */
export function groupOf(p: PostView): 'blocked' | 'decide' | 'needs-words' | 'review' {
  const has = (t: string): boolean => p.blocks.some((b) => b.type === t);
  if (p.status === 'blocked' || has('blocker')) return 'blocked';
  // Preserve the CLI queue groups. The page accepts a tap even for choices grouped under needs-words.
  const choices = p.blocks.find((b) => b.type === 'choices') as { recommended?: unknown; why?: unknown } | undefined;
  if (choices) return choices.recommended && choices.why ? 'decide' : 'needs-words';
  if (has('question') || p.kind === 'ask') return 'needs-words';
  return 'review';
}

/** Today's keys of feed --json (bin/hub-commands.ts:880: url, scope, counts, origins, queue, fleet), beside the new ones. */
async function status(argv: string[], io: Io): Promise<number> {
  parse(argv, {});
  const { client, cfg } = clientFor(io);
  const feed = await client.feed({ limit: 200 });
  const waiting = feed.items.filter((p) => p.needsYou);
  const now = new Date().toISOString();
  const groups = waiting.map(groupOf);
  const n = (g: string): number => groups.filter((x) => x === g).length;
  const host = cfg.host ?? null;
  const machines = await client.machines().then((r) => r.machines).catch(() => []);
  json(io, {
    ok: true, server: cfg.server, needsYou: feed.needsYou, waiting: waiting.map((p) => ({ key: p.key, title: p.title, status: p.status, createdAt: p.createdAt })),
    url: cfg.server, ...(host ? { scope: { host } } : {}),
    counts: { needsYou: feed.needsYou, blocked: n('blocked'), decide: n('decide'), needsWords: n('needs-words'), review: n('review'), snoozed: feed.items.filter((p) => p.snoozedUntil && p.snoozedUntil > now).length },
    origins: [...new Set(feed.items.map((p) => p.host))].sort(),
    queue: waiting.map((p, i) => ({ group: groups[i], host: p.host, workspace: p.workspace, id: p.id, title: p.title ?? '', waiting: true, ts: p.createdAt })),
    fleet: machines.filter((m) => m.digest).map((m) => ({ host: m.host, ts: m.digest!.ts, needsYou: m.digest!.needsYou, working: m.digest!.working, sessions: m.digest!.sessions.length })),
  });
  return EXIT.ok;
}

async function list(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { limit: { type: 'string' }, 'needs-you': { type: 'boolean' } });
  const limit = f.limit === undefined ? 20 : Number(f.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new UsageError('--limit takes 1 to 200');
  const { client, cfg } = clientFor(io);
  // Up to 200 rows, so today's posts count is the feed's, not the page's.
  const feed = await client.feed({ limit: 200 });
  const rows = (f['needs-you'] ? feed.items.filter((p) => p.needsYou) : feed.items).slice(0, limit);
  json(io, {
    ok: true, needsYou: feed.needsYou, items: rows.map((p) => ({ key: p.key, kind: p.kind, title: p.title ?? p.body?.slice(0, 120) ?? null, status: p.status, needsYou: p.needsYou, replies: p.replies.length, createdAt: p.createdAt })),
    // Today's keys of feed list --json (bin/hub-commands.ts:1065): url, scope, posts (all the feed holds), feed (the rows).
    url: cfg.server, ...(cfg.host ? { scope: { host: cfg.host } } : {}), posts: feed.items.length,
    feed: rows.map((p) => ({ type: p.kind, id: p.id, host: p.host, workspace: p.workspace, title: p.title ?? p.body?.slice(0, 120) ?? '', ts: p.createdAt, needsYou: p.needsYou, replies: p.replies.length })),
  });
  return EXIT.ok;
}

/** What the shared stream reports: the follow command prints each as a JSON line, the channel maps them. */
export type FollowEvent =
  | { event: 'up' }
  | { event: 'down'; reason: string }
  | { event: 'gap'; line: string }
  | { event: 'change'; change: Change };

export interface FollowOptions {
  client: Client;
  /** Which changes are reported (the rest only move the cursor). */
  keep: (c: Change) => boolean;
  emit: (e: FollowEvent) => void;
  /** Return after the first kept change. */
  once?: boolean;
  /** Epoch ms to stop at; 0 is never. */
  deadline?: number;
  /** Stops the stream from outside (the channel server, when Claude Code closes it). */
  signal?: AbortSignal;
  /** Each hello, the first included (`up` is sent only after a `down`). */
  onHello?: () => void;
}

/** Where the reconnect loop is. `backoff.n` counts the failed attempts since the stream was last live. */
export type FollowState =
  | { kind: 'connecting' }
  | { kind: 'live' }
  | { kind: 'backoff'; n: number }
  | { kind: 'gap' }
  | { kind: 'ended' };

/** Whether an error from the stream ends the follow or is worth another attempt. */
export function classifyError(e: unknown): 'fatal' | 'retry' {
  if (!(e instanceof ApiError)) return 'retry';
  // 408 and 425 are timing, 429 is the server asking for slower; every other 4xx (400, 401, 403, 404, 426...) will not change.
  if (e.status >= 400 && e.status < 500) return e.status === 408 || e.status === 425 || e.status === 429 ? 'retry' : 'fatal';
  return 'retry';
}

function backoffMs(s: Extract<FollowState, { kind: 'backoff' }>): number {
  return DELAYS[Math.min(s.n - 1, DELAYS.length - 1)]!;
}

/**
 * The stream with its reconnects, shared by `feed follow` and the channel server (channel/server.ts). Returns
 * 'done' after the first kept change when once is set, 'timeout' at the deadline (heardAny says whether a change
 * came), 'aborted' when the signal fired. An error classifyError calls fatal (400, 401, 403, 404, 426 and the other
 * 4xx but 408, 425 and 429) throws.
 */
export async function followStream(o: FollowOptions): Promise<{ end: 'done' | 'timeout' | 'aborted'; heardAny: boolean }> {
  let cursor: number | undefined;
  let state: FollowState = { kind: 'connecting' };
  let heardAny = false;
  const deadline = o.deadline ?? 0;
  const finish = (end: 'done' | 'timeout' | 'aborted'): { end: 'done' | 'timeout' | 'aborted'; heardAny: boolean } => { state = { kind: 'ended' }; return { end, heardAny }; };
  for (;;) {
    if (o.signal?.aborted) return finish('aborted');
    const ctl = new AbortController();
    const onOuter = (): void => ctl.abort();
    o.signal?.addEventListener('abort', onOuter);
    let heardAt = Date.now();
    let done = false;
    let timedOut = false;
    const watchdog = setInterval(() => {
      if (deadline && Date.now() >= deadline) { timedOut = true; ctl.abort(); return; }
      if (Date.now() - heardAt > 45_000) ctl.abort();
    }, deadline ? 1000 : 15_000);
    let why = 'the server closed the stream';
    try {
      // Anything the server sends resets the watchdog, its `: ping` comment lines included: they yield no message, and
      // a quiet stream read as down every 47 s before (the 45 s silence plus the 15 s watchdog tick, less a ping).
      for await (const m of o.client.stream(cursor, ctl.signal, () => { heardAt = Date.now(); })) {
        if (m.event === 'hello') {
          o.onHello?.();
          const h = JSON.parse(m.data) as { cursor: string; resumed: boolean };
          if (state.kind === 'backoff') o.emit({ event: 'up' });
          state = { kind: 'live' };
          if (cursor !== undefined && !h.resumed) {
            state = { kind: 'gap' };
            o.emit({ event: 'gap', line: `the stream was down too long; changes in between were not replayed (${CLI_NAME} inbox lists them)` });
            state = { kind: 'live' };
          }
          // A resumed hello precedes the replay. Only received changes can advance its cursor.
          if (cursor === undefined || !h.resumed) cursor = Number(h.cursor);
          continue;
        }
        if (m.event !== 'change') continue;
        const c = Change.parse(JSON.parse(m.data));
        cursor = c.seq;
        if (!o.keep(c)) continue;
        heardAny = true;
        o.emit({ event: 'change', change: c });
        if (o.once) { done = true; ctl.abort(); break; }
      }
    } catch (e) {
      if (classifyError(e) === 'fatal') { clearInterval(watchdog); o.signal?.removeEventListener('abort', onOuter); throw e; }
      const err = e as Error & { cause?: { code?: string } };
      why = ctl.signal.aborted ? 'no ping for 45 s' : err.message === 'terminated' ? 'the connection closed' : err.cause?.code ?? err.message;
    }
    clearInterval(watchdog);
    o.signal?.removeEventListener('abort', onOuter);
    if (done) return finish('done');
    if (o.signal?.aborted) return finish('aborted');
    if (timedOut) return finish('timeout');
    if (state.kind !== 'backoff') o.emit({ event: 'down', reason: why });
    state = { kind: 'backoff', n: state.kind === 'backoff' ? state.n + 1 : 1 };
    // The wait ends early when the signal fires (a closed channel does not linger up to 15 s) and at the deadline.
    const wait = deadline ? Math.min(backoffMs(state), Math.max(0, deadline - Date.now())) : backoffMs(state);
    await new Promise<void>((r) => {
      const t = setTimeout(wake, wait);
      function wake(): void { clearTimeout(t); o.signal?.removeEventListener('abort', wake); r(); }
      o.signal?.addEventListener('abort', wake);
    });
    if (deadline && Date.now() >= deadline) return finish('timeout');
  }
}

/** The changes `feed follow` and the channel report: the person's, and with here only this folder's items. */
export const keepFor = (here: boolean, workspace: string) => (c: Change): boolean =>
  c.human && (c.item ? !here || c.item.workspace === workspace : !!c.vote && !here);

/** The kind names `feed follow` prints for what the person does (the `kind` field of each line). */
export const FOLLOW_KINDS = ['reply', 'react', 'ask.answer', 'ask.close', 'post.ack', 'note.ack', 'mark', 'vote', 'board-note'] as const;

function kindList(raw: string, flag: string): Set<string> {
  // deck-note is the kind's name before the rename; it still selects board-note.
  const names = raw.split(',').map((k) => k.trim()).filter(Boolean).map((k) => (k === 'deck-note' ? 'board-note' : k));
  const bad = names.filter((k) => !(FOLLOW_KINDS as readonly string[]).includes(k));
  if (names.length === 0 || bad.length) throw new UsageError(`${flag} takes kinds from: ${FOLLOW_KINDS.join(', ')}${bad.length ? ` (not ${bad.join(', ')})` : ''}`);
  return new Set(names);
}

/** Use the same kind filter for stream events and for progress added from a board summary. */
export function withKinds(keep: (c: Change) => boolean, skip: string | undefined, kinds: string | undefined) {
  if (skip !== undefined && kinds !== undefined) throw new UsageError('--skip and --kinds cannot be used together');
  const omit = skip === undefined ? undefined : kindList(skip, '--skip');
  const only = kinds === undefined ? undefined : kindList(kinds, '--kinds');
  const includes = (kind: string): boolean => only ? only.has(kind) : !omit?.has(kind);
  return { keep: (c: Change) => keep(c) && includes(todayKind(c)), includeVotes: includes('vote') };
}

async function follow(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { here: { type: 'boolean' }, once: { type: 'boolean' }, timeout: { type: 'string' }, notices: { type: 'boolean' }, quiet: { type: 'string' }, every: { type: 'string' }, skip: { type: 'string' }, kinds: { type: 'string' } });
  const { keep, includeVotes } = withKinds(keepFor(!!f.here, workspaceFor(io.cwd)), f.skip, f.kinds);
  if (!f.notices && (f.quiet !== undefined || f.every !== undefined)) throw new UsageError('--quiet and --every go with --notices');
  if (f.notices && f.once) throw new UsageError('--once does not go with --notices');
  const notices = f.notices ? new Notices({ includeVotes, quietMs: durationMs(f.quiet ?? '3m', '--quiet'), everyMs: durationMs(f.every ?? '10m', '--every') }) : null;
  const seconds = f.timeout === undefined ? null : Number(f.timeout);
  if (seconds !== null && !(Number.isFinite(seconds) && seconds > 0)) throw new UsageError('--timeout takes a number of seconds');
  const { client } = clientFor(io);
  let inflight: Promise<void> = Promise.resolve();
  let printing = false;
  const tick = notices ? setInterval(() => {
    if (printing) return;
    printing = true;
    inflight = printDue(notices, client, io).catch(() => undefined).finally(() => { printing = false; });
  }, 5000) : undefined;
  try {
    const r = await followStream({
      client, keep, once: !!f.once, deadline: seconds !== null ? Date.now() + seconds * 1000 : 0,
      emit: (e) => {
        if (notices && e.event === 'change') { notices.add(e.change, Date.now()); return; }
        // With --notices the stream lines print too, so a dead stream is visible: as JSON lines under --json (their
        // event is not `notice`), else as one plain line.
        if (notices && !io.json) { io.out(e.event === 'up' ? 'stream up' : e.event === 'down' ? `stream down: ${e.reason}` : `stream gap: ${e.event === 'gap' ? e.line : ''}`); return; }
        json(io, e.event === 'change' ? { event: 'change', ...todayChange(askAsToday(e.change)) } : e);
      },
    });
    return r.end === 'timeout' && !r.heardAny ? EXIT.timeout : EXIT.ok;
  } finally {
    clearInterval(tick);
    if (notices) {
      await inflight;
      // Whatever ended the stream (timeout, a refusal, a throw), the pending notices are printed; a failure here
      // must not hide the error that ended the stream.
      await printDue(notices, client, io, true).catch(() => undefined);
    }
  }
}

export async function feedCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub === undefined || sub === 'status') return status(rest, io);
  if (sub === 'list') return list(rest, io);
  if (sub === 'follow') return follow(rest, io);
  throw new UsageError('feed takes status, list or follow');
}
