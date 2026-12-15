// Read a post, respond in its thread or withdraw its question.
//
//   humanctl posts get <id-or-key> [--type post|ask|note] [--workspace NAME]
//   humanctl posts reply <id-or-key> "text" [--type post|ask|note] [--agent NAME] [--workspace NAME]
//   humanctl posts replies <id-or-key> [--answer | --wait] [--after REPLY_ID] [--timeout 540] [--type ...] [--workspace NAME]
//   humanctl posts close <id> [--status withdrawn|expired] [--proceeded-with CHOICE] [--note TEXT] [--type post|ask] [--workspace NAME]
//
// As today's posts reply, posts replies (bin/hub-commands.ts:562-607) and ask close (RULE-09): a reply
// is the agent's, in the thread of one of this host's items; replies --wait holds one line open and prints the
// person's replies after the newest one present when it started (or --after), exit 3 on timeout; close withdraws
// a question, and a wait on it ends with exit 4.

import { ApiError, CLI_NAME, type PostView, ReplyView } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, report, timeoutSeconds, type Io } from '../io.ts';
import { resolveWorkspace } from '../find-post.ts';
import { safeWorkspace, workspaceFor } from '../origin.ts';
import { parseThreadKey } from '../thread-key.ts';
import { itemKey, writeMarker } from './inbox.ts';
import { postCommand, postsUpdate } from './post.ts';
import { voiceCommand } from './setup.ts';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const TYPES = ['post', 'ask', 'note'] as const;
const RETRY_MS = [500, 1000, 2000, 5000];

function target(io: Io, id: string | undefined, f: { type?: string | undefined; workspace?: string | undefined }, usage: string, allowKey = false) {
  const address = allowKey && id ? parseThreadKey(id) : null;
  if (address) {
    if (f.type !== undefined || f.workspace !== undefined) throw new UsageError('a full key already sets the type and workspace');
    return { ...address, explicit: true, key: id };
  }
  if (id === undefined || !ID_RE.test(id)) throw new UsageError(`posts ${usage}`);
  if (f.type !== undefined && !(TYPES as readonly string[]).includes(f.type)) throw new UsageError(`--type is one of ${TYPES.join(', ')}`);
  return { id, kind: (f.type ?? 'post') as typeof TYPES[number], workspace: f.workspace !== undefined ? safeWorkspace(f.workspace) : workspaceFor(io.cwd), explicit: f.workspace !== undefined, host: undefined, key: undefined };
}

type Target = ReturnType<typeof target>;

/** Without --workspace, the id may be in another folder of this host (find-post.ts). */
async function locate(io: Io, client: ReturnType<typeof clientFor>['client'], host: string, t: Target,
  kinds: readonly Target['kind'][] = t.kind === 'note' ? ['note'] : ['post', 'ask']): Promise<void> {
  if (t.host && t.host !== host) throw new UsageError('the thread belongs to another machine');
  if (t.explicit) return;
  t.workspace = await resolveWorkspace(io, client, host, t.id, t.workspace, kinds);
}

/**
 * --type ask: today's asks are posts with a choices block now (ask.ts), so an id with no imported ask behind it is the
 * post. Imported asks keep their stored kind.
 */
async function askOrPost(client: ReturnType<typeof clientFor>['client'], host: string, t: Target): Promise<PostView | undefined> {
  if (t.kind !== 'ask') return;
  try { return await client.getPost(host, t.workspace, t.id, 'ask'); } catch (e) {
    if (e instanceof ApiError && e.status === 404) t.kind = 'post'; else throw e;
  }
}

/** Use the same read for the full post and the thread. A full key pins the stored kind. */
async function readPost(client: ReturnType<typeof clientFor>['client'], host: string, t: Target): Promise<PostView> {
  const ask = t.key ? undefined : await askOrPost(client, host, t);
  const post = ask ?? await client.getPost(host, t.workspace, t.id, t.kind);
  if (post.key !== `${t.kind}:${host}/${t.workspace}/${t.id}` || post.kind !== t.kind
    || post.host !== host || post.workspace !== t.workspace || post.id !== t.id) {
    throw new Error('the server returned a different thread');
  }
  return post;
}

async function get(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { type: { type: 'string' }, workspace: { type: 'string' } }, 1);
  const t = target(io, positionals[0], f, 'get <id-or-key> [--type post|ask|note] [--workspace NAME]', true);
  const { client, cfg } = clientFor(io);
  const host = await hostOf(client, cfg);
  await locate(io, client, host, t, t.kind === 'ask' ? ['ask', 'post'] : [t.kind]);
  const post = await readPost(client, host, t);
  // A post made with --body or --summary stores the text in labeled blocks.
  // Keep all blocks in order, including anything with no label.
  const text = (role: 'summary' | 'body'): string | null => post[role] ?? (
    post.blocks.flatMap((b) => b.type === 'text' && b.role === role ? [b.text] : []).join('\n\n') || null
  );
  json(io, { ...post, summary: text('summary'), body: text('body') });
  return EXIT.ok;
}

async function reply(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { type: { type: 'string' }, agent: { type: 'string' }, workspace: { type: 'string' } }, 2);
  const t = target(io, positionals[0], f, 'reply <id-or-key> "text" [--type post|ask|note] [--agent NAME]', true);
  const text = (positionals[1] ?? '').trim();
  if (!text) throw new UsageError('posts reply <id> "text": the reply needs text');
  const { client, cfg } = clientFor(io);
  const host = await hostOf(client, cfg);
  await locate(io, client, host, t);
  if (!t.key) await askOrPost(client, host, t);
  const r = await client.reply(host, t.workspace, t.id, text, f.agent ?? io.env.HUMANCTL_AGENT, t.kind);
  // Answering a thread handles it: mark the item read for the folder, up to this reply.
  try { writeMarker(io, itemKey(cfg.server!, host, t.workspace, t.id, t.key ? t.kind : undefined), r.reply.at); } catch { /* the reply is sent; a marker failure is not an error */ }
  json(io, { ok: true, ...(t.key ? { key: t.key } : {}), id: t.id, workspace: t.workspace, reply: r.reply });
  return EXIT.ok;
}

const minute = (t: string): string => `${t.slice(0, 10)} ${t.slice(11, 16)}`;

/** Agent replies show the post's matching marks in UTC. A read mark takes precedence over acknowledgment. */
export function replyLine(r: ReplyView): string {
  const who = r.from === 'human' ? 'you' : (r.name ?? 'agent');
  const text = r.voice && !r.text ? '(voice)' : r.text.replace(/\s+/g, ' ');
  const state = r.from !== 'agent' || r.readAt === undefined ? ''
    : r.readAt ? `  [post marked read ${minute(r.readAt)}]`
      : r.seenAt ? `  [post acknowledged ${minute(r.seenAt)}, no later read mark]`
        : '  [no later post read mark]';
  return `${minute(r.at)} ${who}: ${text}${state}`;
}

async function replies(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { type: { type: 'string' }, workspace: { type: 'string' }, wait: { type: 'boolean' }, answer: { type: 'boolean' }, after: { type: 'string' }, timeout: { type: 'string' } }, 1);
  const t = target(io, positionals[0], f, 'replies <id-or-key> [--answer | --wait] [--after REPLY_ID] [--timeout 540]', true);
  if (f.answer && f.wait) throw new UsageError('--answer reads the current decision and cannot be combined with --wait');
  if (!f.wait && (f.after !== undefined || f.timeout !== undefined)) throw new UsageError('--after and --timeout go with --wait');
  const { client, cfg } = clientFor(io);
  const host = await hostOf(client, cfg);
  await locate(io, client, host, t);
  if (!f.wait) {
    const post = await readPost(client, host, t);
    const thread = { ok: true, ...(t.key ? { key: t.key } : {}), id: t.id, workspace: t.workspace, replies: post.replies };
    if (f.answer) {
      // The stored choice ID may predate edits. Never infer the original label from today's options.
      const a = post.answer;
      const answer = a?.outcome === 'held' ? { choiceId: a.choiceId, note: a.note, at: a.at } : null;
      json(io, { ...thread, key: post.key, answer, closed: post.closed, supersededAt: post.supersededAt, updatedAt: post.updatedAt });
    } else report(io, thread, () => post.replies.map(replyLine));
    return EXIT.ok;
  }
  if (!t.key) await askOrPost(client, host, t);
  const seconds = timeoutSeconds(f.timeout);
  const started = Date.now();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), seconds * 1000);
  const heard: ReplyView[] = [];
  let after = f.after;
  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        for await (const m of client.repliesStream(host, t.workspace, t.id, after, stop.signal, t.kind)) {
          attempt = 0;
          if (m.event === 'ready') {
            if (!heard.length && after === f.after) io.err(`${CLI_NAME}: waiting on a reply to ${t.id}`);
            continue;
          }
          if (m.event === 'reply') {
            const r = ReplyView.parse(JSON.parse(m.data));
            heard.push(r);
            after = r.replyId;
            continue;
          }
          if (m.event === 'done') {
            json(io, { ok: true, id: t.id, workspace: t.workspace, replies: heard, waitedSeconds: Math.round((Date.now() - started) / 1000) });
            return EXIT.ok;
          }
        }
      } catch (e) {
        if (stop.signal.aborted) break;
        if (e instanceof ApiError) throw e;
      }
      if (stop.signal.aborted) break;
      // A dropped line opens again from the newest reply heard, or the one the wait started after.
      if (after === undefined) {
        const post = await client.getPost(host, t.workspace, t.id, t.kind);
        after = post.replies.at(-1)?.replyId;
      }
      await new Promise((r) => setTimeout(r, RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]));
    }
    json(io, { ok: false, timedOut: true, id: t.id, after: after ?? null, waitedSeconds: Math.round((Date.now() - started) / 1000) });
    io.err(`${CLI_NAME}: no reply on ${t.id} after ${Math.round((Date.now() - started) / 1000)} s; run it again${after ? ` with --after ${after}` : ''} to keep waiting`);
    return EXIT.timeout;
  } finally {
    clearTimeout(timer);
  }
}

async function close(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { type: { type: 'string' }, workspace: { type: 'string' }, status: { type: 'string' }, 'proceeded-with': { type: 'string' }, note: { type: 'string' } }, 1);
  const t = target(io, positionals[0], f, 'close <id> [--status withdrawn|expired] [--proceeded-with CHOICE] [--note TEXT]');
  if (t.kind === 'note') throw new UsageError('a note has no question to close');
  if (f.status !== undefined && f.status !== 'withdrawn' && f.status !== 'expired') throw new UsageError('--status is withdrawn or expired');
  const { client, cfg } = clientFor(io);
  const host = await hostOf(client, cfg);
  await locate(io, client, host, t);
  await askOrPost(client, host, t);
  const r = await client.close(host, t.workspace, t.id, {
    ...(f.status ? { status: f.status as 'withdrawn' | 'expired' } : {}), ...(f['proceeded-with'] ? { proceededWith: f['proceeded-with'] } : {}), ...(f.note ? { note: f.note } : {}),
  }, t.kind);
  json(io, { ok: true, id: t.id, workspace: t.workspace, closed: r.closed, needsYou: r.needsYou });
  return EXIT.ok;
}

export async function postsCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub === 'get') return get(rest, io);
  if (sub === 'reply') return reply(rest, io);
  if (sub === 'replies') return replies(rest, io);
  if (sub === 'close') return close(rest, io);
  if (sub === 'voice') return voiceCommand(rest, io);
  // Today's long form of post, and today's update of a post's fields (post-flags.ts).
  if (sub === 'new') return postCommand(rest, io);
  if (sub === 'update') return postsUpdate(rest, io);
  throw new UsageError('posts takes new, get, update, reply, replies, close or voice');
}
