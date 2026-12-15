// humanctl inbox [--since ISO] [--mark-read [--ids a,b | --folder]] [--all] [--hook claude|codex]
//
// What the person did on this machine's items since this folder last marked them read: replies, reactions,
// answers, Seen, marks, and board votes and notes (GET /api/inbox). As today's inbox (bin/inbox-commands.ts):
// items are grouped by the folder (workspace) that posted them; --mark-read moves this folder's marker only, so
// another folder's items stay unread for the sessions that work there; with no marker yet it looks back two days.
// Many sessions share one folder, so a bare --mark-read marks only the items this session posted (the harness
// session id on the item), --ids marks the items named, and --folder is the old whole-folder marker. Those per-item
// marks live in cli-inbox.json. A session marks each stored thread. An explicit --ids still covers every kind of that id.
// An item the agent answered after the person's last reply or answer is left out.
// --hook prints nothing when this folder has nothing unread, else the list as a SessionStart hook's context, and
// never fails a session start. Markers live beside the CLI's settings, in cli-inbox.json.

import fs from 'node:fs';
import path from 'node:path';

import type { Change } from '@humanctl/api';

import { CLI_NAME, SafeName } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { configPath } from '../config.ts';
import { clientFor, EXIT, hostOf, json, type Io } from '../io.ts';
import { askAsToday } from '../ask-item.ts';
import { harnessSession, workspaceFor } from '../origin.ts';
import { threadKey as addressOf } from '../thread-key.ts';

const FIRST_LOOK_MS = 2 * 24 * 3600 * 1000;
/** A session the machine's digest lists as idle longer than this, before the digest was taken, counts as ended. */
const RUNNING_MS = 2 * 3600 * 1000;
/** A digest older than this says nothing about which sessions run now (api DIGEST_STALE_MS). */
const DIGEST_FRESH_MS = 3 * 3600 * 1000;

type Markers = Record<string, { readTo: string; at: string }>;
const markerFile = (io: Io): string => path.join(path.dirname(configPath(io.env)), 'cli-inbox.json');
function readMarkers(io: Io): Markers {
  try { const m = JSON.parse(fs.readFileSync(markerFile(io), 'utf8')) as unknown; return m && typeof m === 'object' ? m as Markers : {}; } catch { return {}; }
}
export function writeMarker(io: Io, key: string, readTo: string): void {
  const all = readMarkers(io);
  all[key] = { readTo, at: new Date().toISOString() };
  const file = markerFile(io);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

/**
 * The sessions the machine's digest (sessions push) lists as still running: not archived, and either working or
 * waiting on the person, or active within RUNNING_MS of the digest. Null when the machine has no fresh digest, so
 * nothing is known to have ended.
 */
export function runningSessions(digest: { ts: string; sessions: Array<{ id: string; state: string; tier: string; lastActiveMs: number }> } | null | undefined, nowMs: number = Date.now()): Set<string> | null {
  if (!digest) return null;
  const at = Date.parse(digest.ts);
  if (!Number.isFinite(at) || nowMs - at > DIGEST_FRESH_MS) return null;
  // A Codex digest id is the log's file name, rollout-<timestamp>-<uuid>; CODEX_THREAD_ID is the uuid alone. Both forms count.
  const ids = digest.sessions.filter((x) => x.tier !== 'archived' && (x.state === 'work' || x.state === 'need' || at - x.lastActiveMs <= RUNNING_MS)).flatMap((x) => [x.id, x.id.match(/^rollout-.+-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)?.[1] ?? '']);
  return new Set(ids.filter(Boolean));
}

export type Owner = 'this' | 'other' | 'ended' | 'none';

/** Whose an item is: this session's, a running (or unknown) other session's, an ended session's, or no session's. */
export function ownerOf(c: Change, mine: string | undefined, running: Set<string> | null): Owner {
  const s = c.item?.session;
  if (!s) return 'none';
  if (s === mine) return 'this';
  return running && !running.has(s) ? 'ended' : 'other';
}

const short = (s: string): string => s.slice(0, 8);
const OWNER_TAG: Record<Owner, (c: Change) => string> = {
  this: () => '  [this session]',
  other: (c) => `  [another session ${short(c.item?.session ?? '')}: leave it]`,
  ended: (c) => `  [session ${short(c.item?.session ?? '')} has ended: act on it]`,
  none: () => '  [no session recorded: act on it]',
};

/** Today's name for each kind of change (lib/hub.ts describeChange), as today's skill documents them. */
const TODAY_KIND: Record<string, string> = {
  'reply.add': 'reply', 'reaction.set': 'react', 'post.answer': 'ask.answer', 'ask.answer': 'ask.answer', 'mark.set': 'mark',
  'vote.set': 'vote', 'board_note.set': 'board-note', 'pin.set': 'board-note',
};

/** Today's kind name for a change (todayChange's kind). */
export const todayKind = (c: Change): string => (c.kind === 'post.seen' ? (c.item?.type === 'note' ? 'note.ack' : 'post.ack') : TODAY_KIND[c.kind] ?? c.kind);

/** Today's clock for a voice reply (lib/hub-voice.ts voiceClock): m:ss. */
const voiceClock = (seconds: number): string => { const s = Math.max(0, Math.round(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/**
 * One line per change, in today's words (lib/hub.ts describeChange): feed follow's line, inbox's, and the
 * session-start hook's. Today's wording stays, "board" included; with no item and no board it says "the server",
 * where today said "the hub".
 */
export function changeLine(c: Change): string {
  const it = c.item ? `${c.item.type} ${c.item.id} (${c.item.host}/${c.item.workspace})` : 'the server';
  const flat = (t: string | undefined): string => String(t || '').replace(/\s*\n\s*/g, ' / ');
  const v = c.vote;
  const kind = todayKind(c);
  switch (kind) {
    case 'reply': return c.voice
      ? `voice reply on ${it} (${voiceClock(c.voice.seconds)}, audio ${c.voice.id}): ${flat(c.text) || '(no transcript)'}`
      : `reply on ${it}: ${flat(c.text)}`;
    case 'react': return `${c.on === false ? 'unreact' : 'react'} ${c.emoji || ''} on ${it}`;
    case 'ask.answer': return `answer on ${it}: ${[c.choice, flat(c.text)].filter(Boolean).join(' · ')}`;
    case 'note.ack':
    case 'post.ack': return `${c.on === false ? 'marked unread' : 'seen'} ${it}`;
    case 'mark': {
      const verb = c.mark === 'saved' ? (c.on === false ? 'unsaved' : 'saved') : c.mark === 'pinned' ? (c.on === false ? 'unpinned' : 'pinned') : (c.on === false ? 'unsnoozed' : 'snoozed');
      return `${verb} ${it}${c.mark === 'snoozed' && c.on !== false && c.until ? ` until ${c.until}` : ''}`;
    }
    case 'vote': return `vote ${v?.v || '(cleared)'} on board ${v?.board} #${v?.n ?? '?'}${v?.card ? ` ${v.card}` : ''}${v?.action && v.action !== 'vote' ? ` (${v.action})` : ''}`;
    case 'board-note': return `note on board ${v?.board} #${v?.n ?? '?'}: ${flat(c.text)}`;
    default: return `${kind} on ${it}`;
  }
}

/**
 * Today's inbox lines (lib/hub.ts inboxLines): a line per change, a card's latest note only (a pin is its
 * own note), and each board's votes on one line, a card's latest answer winning, at most 12 shown.
 */
export function inboxLines(items: Change[], where: (c: Change) => string = () => '', line = changeLine): string[] {
  const out: string[] = [];
  const votes = new Map<string, Change[]>();
  const lastNote = new Map<string, Change>();
  const isNote = (c: Change): boolean => todayKind(c) === 'board-note' && !!c.vote;
  const noteKey = (c: Change): string => `${c.vote!.board}#${c.vote!.n ?? c.vote!.card}${c.vote!.pin !== undefined ? `p${c.vote!.pin}` : ''}`;
  for (const c of items) if (isNote(c)) lastNote.set(noteKey(c), c);
  for (const c of items) {
    if (todayKind(c) === 'vote' && c.vote) { votes.set(c.vote.board, [...(votes.get(c.vote.board) ?? []), c]); continue; }
    if (isNote(c) && lastNote.get(noteKey(c)) !== c) continue;
    out.push(`${line(c)}${where(c)}`);
  }
  for (const [board, vs] of votes) {
    const last = new Map<number | string, string>();
    for (const x of vs) last.set(x.vote?.n ?? x.vote?.card ?? '?', x.vote?.v || 'cleared');
    const shown = [...last].slice(0, 12).map(([n, x]) => `#${n} ${x}`).join(', ');
    out.push(`${vs.length} vote${vs.length === 1 ? '' : 's'} on board ${board}: ${shown}${last.size > 12 ? `, and ${last.size - 12} more` : ''}${where(vs[0]!)}`);
  }
  return out;
}

/**
 * A change as today's feed follow --json and inbox --json printed it (references/more.md: event, kind, item, human,
 * text, choice, emoji, on, cursor, ts): today's kind names, and the seq as cursor. The
 * new fields (seq, line) stay beside them.
 */
export function todayChange(c: Change): Record<string, unknown> {
  const { vote, ...rest } = c;
  return { ...rest, kind: todayKind(c), ...(vote ? { vote: { ...vote } } : {}), cursor: String(c.seq), line: changeLine(c) };
}

// A reply by full key handles only this thread. Older ID and folder marks still apply.
export const itemKey = (url: string, host: string, workspace: string, id: string, kind?: string): string =>
  `${url}|${host}|${workspace}|${kind ? `thread:${kind}` : 'item'}:${id}`;

const isPersonText = (c: Change): boolean => c.human !== false && (c.kind === 'reply.add' || c.kind === 'post.answer' || c.kind === 'ask.answer');
const threadKey = (c: Change): string => `${c.item?.type}|${c.item?.host}|${c.item?.workspace}|${c.item?.id}`;

/** Print the stored address ahead of the person's words. An ask label alone cannot identify a thread. */
function hookLine(c: Change): string {
  const key = c.item && isPersonText(c) ? addressOf({ ...c.item, kind: c.item.type }) : null;
  return `${key ? `[thread ${key}] ` : ''}${changeLine(askAsToday(c))}`;
}

/**
 * Threads whose latest reply or answer from the person is followed by a later agent reply (reply.add, human false),
 * whatever folder, machine or session wrote it. The inbox lists only the person's events, so each thread is read.
 * A thread that cannot be read stays unhandled. A person reply after the agent reply is newer, so it is unhandled again.
 */
export async function answeredThreads(client: ReturnType<typeof clientFor>['client'], changes: Change[]): Promise<Set<string>> {
  const latest = new Map<string, Change>();
  for (const c of changes) {
    if (!c.item || !isPersonText(c)) continue;
    const prev = latest.get(threadKey(c));
    if (!prev || c.ts > prev.ts) latest.set(threadKey(c), c);
  }
  const done = new Set<string>();
  await Promise.all([...latest].map(async ([k, c]) => {
    const it = c.item!;
    if (it.type === 'artifact') return;
    try {
      const post = await client.getPost(it.host, it.workspace, it.id, it.type);
      if (post.kind === it.type && post.replies.some((r) => r.from === 'agent' && r.at > c.ts)) done.add(k);
    } catch { /* leave it unhandled */ }
  }));
  return done;
}

export async function inboxCommand(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { since: { type: 'string' }, 'mark-read': { type: 'boolean' }, ids: { type: 'string' }, folder: { type: 'boolean' }, all: { type: 'boolean' }, hook: { type: 'string' } });
  if ((f.ids !== undefined || f.folder) && !f['mark-read']) throw new UsageError('--ids and --folder go with --mark-read');
  if (f.ids !== undefined && f.folder) throw new UsageError('--ids and --folder cannot be used together');
  if (f.hook !== undefined && f.hook !== 'claude' && f.hook !== 'codex') throw new UsageError('--hook is claude or codex');
  const hook = f.hook !== undefined;
  let host: string; let url: string; let items: Change[]; let now: string; let since: string; let running: Set<string> | null = null; let answered = new Set<string>();
  const workspace = workspaceFor(io.cwd);
  try {
    const { client, cfg } = clientFor(io);
    host = await hostOf(client, cfg);
    url = cfg.server!;
    since = f.since ?? readMarkers(io)[`${url}|${host}|${workspace}`]?.readTo ?? new Date(Date.now() - FIRST_LOOK_MS).toISOString();
    const r = await client.inbox({ since });
    // Resolve and filter the stored type before rendering a post with choices as an ask.
    items = r.items;
    now = r.now;
    answered = await answeredThreads(client, items).catch(() => new Set<string>());
    // Which sessions still run, for the hook's "ended" mark; any failure leaves it unknown.
    if (hook) running = await client.machines().then((m) => runningSessions(m.machines.find((x) => x.host === host)?.digest)).catch(() => null);
  } catch (e) {
    // A hook never fails a session start, and says nothing when it cannot read.
    if (hook) return EXIT.ok;
    throw e;
  }
  const key = `${url}|${host}|${workspace}`;
  const mine = harnessSession(io.env);
  const markers0 = readMarkers(io);
  // A change is read when the folder marker or its item's own mark is at or after it. A vote, note or pin carries its
  // board's feed post as its item (server reads/changes.ts boardItem), so a folder lists the votes on the boards put
  // from it; a change with no item counts as elsewhere, as today's (bin/inbox-commands.ts:64).
  const unread = (c: Change): boolean => {
    const w = c.item?.workspace;
    const m = markers0[`${url}|${host}|${w}`]; const i = c.item ? markers0[itemKey(url, host, c.item.workspace, c.item.id)] : undefined;
    const t = c.item ? markers0[itemKey(url, host, c.item.workspace, c.item.id, c.item.type)] : undefined;
    return (!m || c.ts > m.readTo) && (!i || c.ts > i.readTo) && (!t || c.ts > t.readTo);
  };
  // A thread the agent already answered after the person's last reply is handled: out of the list and the hook text.
  // An explicit --since still lists everything.
  const open = (c: Change): boolean => f.since !== undefined || !answered.has(threadKey(c));
  const hereAll = items.filter((c) => c.item?.workspace === workspace && (f.since !== undefined || unread(c)));
  const here = hereAll.filter(open);
  const elsewhere = items.filter((c) => c.item?.workspace !== workspace && (f.since !== undefined || unread(c)) && open(c));
  if (f['mark-read']) {
    if (f.folder) writeMarker(io, key, now);
    else {
      const ids = f.ids !== undefined ? f.ids.split(',').map((x) => x.trim()).filter(Boolean) : null;
      if (ids && !ids.length) throw new UsageError('--ids needs at least one item id');
      // Validate the entire list before changing any markers. An event ID
      // identifies one activity, while a marker belongs to a post or board.
      const local = items.filter(c => c.item?.workspace === workspace);
      const owners = (id: string): Set<string> => new Set(local.flatMap(c =>
        c.item?.id === id ? [JSON.stringify([c.item.type, c.item.session ?? null])] : []));
      for (const id of ids ?? []) {
        const count = owners(id).size;
        if (count > 1) throw new UsageError('Several threads share this item ID. Check the full keys and mark from the owning session. Nothing marked read.');
        if (count === 1) continue;
        const event = local.find(c => c.id === id);
        if (event?.item) {
          const target = event.item.id;
          const tip = SafeName.safeParse(target).success && owners(target).size === 1
            ? `Use --ids ${target}.` : 'Check the full keys and use the owning session.';
          throw new UsageError(`--ids takes item.id, not the event id. ${tip} Nothing marked read.`);
        }
        if (markers0[itemKey(url, host, workspace, id)]) continue;
        throw new UsageError('--ids needs an item.id from this folder. Run humanctl inbox --json here. For older replies include --since ISO in both calls. Nothing marked read.');
      }
      if (!ids && !mine) throw new UsageError(`--mark-read marks this session's items, and no session id is set (CLAUDE_CODE_SESSION_ID or CODEX_THREAD_ID). Pass --ids <id,id> or --folder.`);
      const handled = ids ? ids.map((id) => itemKey(url, host, workspace, id))
        : hereAll.filter((c) => c.item?.session === mine).map((c) => itemKey(url, host, workspace, c.item!.id, c.item!.type));
      for (const mark of new Set(handled)) writeMarker(io, mark, now);
    }
  }
  if (hook) {
    if (!here.length) return EXIT.ok;
    // Today's hook text (bin/inbox-commands.ts text(), as a hook runs it: no --all, nothing marked read),
    // with each item marked as this session's, another running session's, an ended session's or no session's.
    const lines = [
      `${CLI_NAME} inbox: ${here.length} unread from the human on this directory's items (${workspace} on ${host}) since ${since}.`,
      `Many sessions share this directory. Each item says whose it is${mine ? ` (this session is ${short(mine)})` : ''}.`,
      'In this directory:', ...inboxLines(here, (c) => OWNER_TAG[ownerOf(c, mine, running)](c), hookLine).map((l) => `- ${l}`),
      ...(elsewhere.length ? [`${elsewhere.length} more for other directories on this machine (${CLI_NAME} inbox --all).`] : []),
      `Leave the items marked another session alone. Check ownership before taking up other work. Only use the thread key at the start of the line, with the original server and token. Read ${CLI_NAME} posts replies <thread> --answer for the held answer and corrections. If a reply is appropriate, use ${CLI_NAME} posts reply <thread> "..." with that same key. Without a key, verify the destination separately. Once you handle all your items, use ${CLI_NAME} inbox --mark-read (marks only this session's items). Do not run --mark-read --folder or mark by ID here. Other sessions may share the folder and ID.`,
    ];
    io.out(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: lines.join('\n') } }));
    return EXIT.ok;
  }
  json(io, {
    ok: true, host, workspace, since, now, markedRead: !!f['mark-read'], ...(f['mark-read'] ? { markedScope: f.folder ? 'folder' : f.ids !== undefined ? 'ids' : 'session' } : {}),
    items: here.map(askAsToday).map(todayChange),
    ...(f.all ? { elsewhere: elsewhere.map(askAsToday).map(todayChange) } : { elsewhereCount: elsewhere.length }),
  });
  return EXIT.ok;
}
