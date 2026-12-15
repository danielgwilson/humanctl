// humanctl as-person reply <item> "text" | answer <item> [--choice ID] [--note TEXT] | seen <item> [--off]
//   | vote <board> <card> <answer>
//
// The person's side of a listening test. Each verb sends the request the page sends: the same route, the
// body checked by the same schema (packages/api), and the x-humanctl-client: page header, with no token. The server
// takes that as the person only where its page opens with no sign-in, which is a throwaway server on loopback
// (serve --dir). So the command checks first, and refuses (exit 1) any server that is not a loopback address whose
// GET /api/me answers a person without a token. It never sends a token, and the events carry no marker beyond what the
// page's own would.
//
// <item> is the feed's key (post:HOST/WORKSPACE/ID, as feed list and feed follow print it), or HOST/WORKSPACE/ID, or a
// bare ID with --host (else the settings' host) and --workspace (else this folder's).

import { CLIENT_HEADER, CLI_NAME, CardPathParams, AnswerRequest, Me, ReplyRequest, SeenRequest, VoteRequest, routes } from '@humanctl/api';
import type { z } from 'zod';

import { parse, UsageError } from '../args.ts';
import { readConfig } from '../config.ts';
import { EXIT, json, type Io } from '../io.ts';
import { safeWorkspace, workspaceFor } from '../origin.ts';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const KINDS = ['post', 'ask', 'note'] as const;
type Kind = typeof KINDS[number];
const USAGE = `as-person reply <item> "text" | answer <item> [--choice ID] [--note TEXT] | seen <item> [--off] | vote <board> <card> <answer>   (item: post:HOST/WORKSPACE/ID, or ID with --host and --workspace; --type post|ask|note)`;

class Refused extends Error {}

/** A loopback address: 127.0.0.0/8, ::1 or localhost. Anything else, a name included, is refused before a byte is sent. */
export const loopbackHost = (h: string): boolean => {
  const host = h.replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
};

interface Target { host: string; workspace: string; id: string; kind: Kind }

function itemOf(io: Io, arg: string | undefined, f: { host?: string | undefined; workspace?: string | undefined; type?: string | undefined }): Target {
  if (arg === undefined) throw new UsageError(USAGE);
  if (f.type !== undefined && !(KINDS as readonly string[]).includes(f.type)) throw new UsageError(`--type is one of ${KINDS.join(', ')}`);
  let kind = (f.type ?? 'post') as Kind;
  let rest = arg;
  const prefix = /^(post|ask|note):/.exec(arg);
  if (prefix) { kind = f.type === undefined ? (prefix[1] as Kind) : kind; rest = arg.slice(prefix[0].length); }
  const parts = rest.split('/');
  if (parts.length === 3 && parts.every((p) => ID_RE.test(p))) return { host: parts[0]!, workspace: parts[1]!, id: parts[2]!, kind };
  if (parts.length !== 1 || !ID_RE.test(rest)) throw new UsageError(`${arg} is not an item: ${USAGE}`);
  const host = f.host ?? readConfig(io.env).host;
  if (!host) throw new UsageError('the item is a bare id: give --host, or the feed key (post:HOST/WORKSPACE/ID)');
  return { host, workspace: f.workspace !== undefined ? safeWorkspace(f.workspace) : workspaceFor(io.cwd), id: rest, kind };
}

const seg = encodeURIComponent;
const itemPath = (t: Target, suffix: string): string => `/api/posts/${seg(t.host)}/${seg(t.workspace)}/${seg(t.id)}${suffix}${t.kind === 'post' ? '' : `?kind=${t.kind}`}`;

/** The server the run points at, once it is shown to be a throwaway: loopback, and a page that opens with no sign-in. */
async function throwaway(io: Io, f: typeof fetch): Promise<string> {
  const server = readConfig(io.env).server;
  if (!server) throw new UsageError(`no server set: start a throwaway (${CLI_NAME} serve --dir "$(mktemp -d)") and pass --server URL`);
  let url: URL;
  try { url = new URL(server); } catch { throw new UsageError(`the server ${server} is not a URL`); }
  if (!loopbackHost(url.hostname)) throw new Refused(`as-person acts as the person, so it goes only to a throwaway server on loopback; ${url.host} is not one`);
  const base = server.replace(/\/+$/, '');
  let me: Response;
  try { me = await f(`${base}/api/me`, { headers: { [CLIENT_HEADER]: 'page' }, redirect: 'manual' }); } catch (e) {
    throw new Refused(`no server answered at ${base}: ${(e as Error).message}`);
  }
  const body: unknown = me.ok ? await me.json().catch(() => null) : null;
  const who = Me.safeParse(body);
  if (!who.success || who.data.kind !== 'user') {
    throw new Refused(`${base} asks for a sign-in (GET /api/me answered ${me.status}); as-person works only on a throwaway server (${CLI_NAME} serve --dir)`);
  }
  return base;
}

async function send(f: typeof fetch, base: string, method: 'POST' | 'PUT', path: string, body: unknown): Promise<unknown> {
  const res = await f(`${base}${path}`, { method, headers: { [CLIENT_HEADER]: 'page', 'content-type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let parsed: unknown = null;
  try { parsed = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = parsed && typeof parsed === 'object' && 'error' in parsed && typeof parsed.error === 'string' ? parsed.error : `HTTP ${res.status}`;
    throw new Refused(`the server answered ${res.status}: ${msg}`);
  }
  return parsed;
}

/** The body as the page's schema reads it, or a usage error naming what is wrong. */
function checked<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new UsageError(r.error.issues.map((i) => `${i.path.join('.') || 'input'} ${i.message}`).join('; '));
  return r.data;
}

const itemFlags = { host: { type: 'string' }, workspace: { type: 'string' }, type: { type: 'string' } } as const;

async function run(verb: string, argv: string[], io: Io): Promise<unknown> {
  const f = io.fetch ?? fetch;
  switch (verb) {
    case 'reply': {
      const { values, positionals } = parse(argv, itemFlags, 2);
      const t = itemOf(io, positionals[0], values);
      const body = checked(ReplyRequest, { text: positionals[1] ?? '' });
      const out = await send(f, await throwaway(io, f), 'POST', itemPath(t, '/replies'), body);
      return { ok: true, id: t.id, workspace: t.workspace, ...(out as object) };
    }
    case 'answer': {
      const { values, positionals } = parse(argv, { ...itemFlags, choice: { type: 'string' }, note: { type: 'string' } }, 1);
      const t = itemOf(io, positionals[0], values);
      const body = checked(AnswerRequest, { ...(values.choice !== undefined ? { choiceId: values.choice } : {}), ...(values.note !== undefined ? { note: values.note } : {}) });
      const out = await send(f, await throwaway(io, f), 'POST', itemPath(t, '/answer'), body);
      return { ok: true, id: t.id, workspace: t.workspace, ...(out as object) };
    }
    case 'seen': {
      const { values, positionals } = parse(argv, { ...itemFlags, off: { type: 'boolean' } }, 1);
      const t = itemOf(io, positionals[0], values);
      const body = checked(SeenRequest, { on: values.off !== true });
      const post = await send(f, await throwaway(io, f), 'POST', itemPath(t, '/seen'), body) as { seenAt?: string | null; unread?: boolean } | null;
      return { ok: true, id: t.id, workspace: t.workspace, seenAt: post?.seenAt ?? null };
    }
    case 'vote': {
      const { positionals } = parse(argv, {}, 3);
      const [board, card, v] = positionals;
      if (board === undefined || card === undefined || v === undefined) throw new UsageError(USAGE);
      const params = checked(CardPathParams, { boardId: board, cardId: card });
      const body = checked(VoteRequest, { v });
      const out = await send(f, await throwaway(io, f), 'PUT', routes.vote.path.replace('{boardId}', seg(params.boardId)).replace('{cardId}', seg(params.cardId)), body);
      return { ok: true, ...(out as object) };
    }
    default:
      throw new UsageError(USAGE);
  }
}

export async function asPersonCommand(argv: string[], io: Io): Promise<number> {
  const [verb, ...rest] = argv;
  try {
    json(io, await run(verb ?? '', rest, io));
    return EXIT.ok;
  } catch (e) {
    if (e instanceof Refused) { io.err(`${CLI_NAME}: ${e.message}`); return EXIT.failed; }
    throw e;
  }
}
