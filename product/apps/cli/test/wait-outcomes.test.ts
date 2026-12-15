// `humanctl wait --post` and `humanctl ask get --wait` end in the same outcomes with the same kind, keys and exit
// codes (WaitOutcome, wait-answer.ts, io.ts). Each case runs through both commands against a fake server: in-process,
// no network, nothing read from the real ~/.humanctl.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXIT, exitFor, type Io } from '../src/io.ts';
import { workspaceFor } from '../src/origin.ts';
import { run } from '../src/run.ts';

const HOST = 'agent-box';
const ID = 'ship-it';
const now = '2026-12-12T10:00:00.000Z';

interface Answer { choiceId: string | null; note: string | null }
interface Close { status: string }
interface State { answer?: Answer; closed?: Close }
/** What one opening of the answer stream does. */
type Stream = 'hang' | 'answer' | 'closed' | 'empty' | { status: number; body?: unknown };

function postView(ws: string, s: State): unknown {
  return {
    key: `${HOST}/${ws}/${ID}`, kind: 'post', host: HOST, workspace: ws, id: ID, title: 'Ship it?', summary: null, body: null, agent: null,
    blocks: [{ type: 'choices', question: 'Ship it?', options: [{ id: 'yes', label: 'Yes', description: 'Go' }] }],
    status: null, needsYou: !s.answer && !s.closed, seenAt: null, createdAt: now, updatedAt: now,
    answer: s.answer ? { answerId: 'a1', voterId: 'robin', choiceId: s.answer.choiceId, note: s.answer.note, via: 'page', at: now, outcome: 'held' } : null,
    closed: s.closed ? { status: s.closed.status, proceededWith: null, note: null, at: now } : null,
    origin: { harness: null, project: null, session: null, repo: null, cwd: null },
    pinnedAt: null, savedAt: null, replies: [], machine: null, reactions: [], snoozedUntil: null, supersededAt: null, details: null, media: [],
  };
}

interface Run { code: number; out: Array<Record<string, unknown>>; opened: number }

/**
 * Runs `argv` against a fake server. `reads` is what each GET of the post returns, the last one repeating; `streams`
 * is what each opening of the answer stream does, the last one repeating.
 */
async function go(command: 'wait' | 'ask', extra: string[], reads: State[], streams: Stream[]): Promise<Run> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-wait-'));
  const ws = workspaceFor(home);
  const cfg = path.join(home, 'cli.json');
  fs.writeFileSync(cfg, JSON.stringify({ server: 'http://127.0.0.1:9', token: 'test-token', host: HOST }), { mode: 0o600 });
  let read = 0;
  let opened = 0;
  const enc = new TextEncoder();
  const fake = ((url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const u = new URL(String(url));
    if (u.pathname.endsWith('/answer/stream')) {
      const s = streams[Math.min(opened, streams.length - 1)]!;
      opened += 1;
      if (typeof s === 'object') return Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'too many waits', ...(s.body as object) }), { status: s.status, headers: { 'content-type': 'application/json' } }));
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode('event: ready\ndata: {}\n\n'));
          if (s === 'answer') c.enqueue(enc.encode('event: answer\nid: a1\ndata: {}\n\n'));
          if (s === 'closed') c.enqueue(enc.encode('event: closed\nid: c1\ndata: {}\n\n'));
          if (s === 'empty') c.close();
          init?.signal?.addEventListener('abort', () => { try { c.error(new DOMException('aborted', 'AbortError')); } catch { /* closed */ } });
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    }
    if (u.pathname === `/api/posts/${HOST}/${ws}/${ID}`) {
      const state = reads[Math.min(read, reads.length - 1)]!;
      read += 1;
      return Promise.resolve(new Response(JSON.stringify(postView(ws, state)), { status: 200, headers: { 'content-type': 'application/json' } }));
    }
    return Promise.resolve(new Response(JSON.stringify({ ok: false, error: `no route ${u.pathname}` }), { status: 404, headers: { 'content-type': 'application/json' } }));
  }) as typeof fetch;
  const out: string[] = [];
  const io: Io = { env: { HOME: home, HUMANCTL_CONFIG: cfg }, cwd: home, out: (l) => out.push(l), err: (l) => { if (process.env.DBG) console.log(l); }, readStdin: () => Promise.resolve(''), fetch: fake };
  const argv = command === 'wait' ? ['wait', '--post', ID, '--workspace', ws, ...extra] : ['ask', 'get', ID, '--workspace', '.', '--wait', ...extra];
  const code = await run(argv, io);
  return { code, out: out.map((l) => JSON.parse(l) as Record<string, unknown>), opened };
}

const BOTH = ['wait', 'ask'] as const;

describe.each(BOTH)('%s: one outcome per ending', (command) => {
  const T = ['--timeout', '0.4'];

  it('answered: kind answered, ok true, exit 0, choice and choiceId both present', async () => {
    const r = await go(command, T, [{}, { answer: { choiceId: 'yes', note: 'go' } }], ['answer']);
    expect(r.code).toBe(EXIT.ok);
    expect(r.out).toHaveLength(1);
    expect(r.out[0]).toMatchObject({ kind: 'answered', ok: true, status: 'answered', choice: 'yes', choiceId: 'yes', note: 'go', voter: 'robin' });
  });

  it('a note alone: choice null and choiceId __note__, in both', async () => {
    const r = await go(command, T, [{}, { answer: { choiceId: null, note: 'later' } }], ['answer']);
    expect(r.out[0]).toMatchObject({ kind: 'answered', choice: null, choiceId: '__note__', note: 'later' });
  });

  it('answered then closed: still answered, ok true, status answered, exit 0', async () => {
    const r = await go(command, T, [{}, { answer: { choiceId: 'yes', note: null }, closed: { status: 'withdrawn' } }], ['answer']);
    expect(r.code).toBe(EXIT.ok);
    expect(r.out[0]).toMatchObject({ kind: 'answered', ok: true, status: 'answered' });
    if (command === 'ask') expect(r.out[0]).toMatchObject({ ask: { status: 'answered' }, answer: { choiceId: 'yes' } });
  });

  it('closed: kind closed, ok false, exit 4, closed truthy and status the close status', async () => {
    const r = await go(command, T, [{}, { closed: { status: 'withdrawn' } }], ['closed']);
    expect(r.code).toBe(EXIT.closed);
    expect(r.out[0]).toMatchObject({ kind: 'closed', ok: false, status: 'withdrawn', closed: command === 'ask' ? true : { status: 'withdrawn' } });
  });

  it('closed, then reopened before the re-read: keeps waiting and times out', async () => {
    const r = await go(command, ['--timeout', '1.5'], [{}, {}], ['closed', 'hang']);
    expect(r.code).toBe(EXIT.timeout);
    expect(r.out[0]).toMatchObject({ kind: 'timeout', ok: false });
    expect(r.opened).toBeGreaterThan(1);
  });

  it('timeout: kind timeout, ok false, timedOut true, exit 3', async () => {
    const r = await go(command, T, [{}], ['hang']);
    expect(r.code).toBe(EXIT.timeout);
    expect(r.out).toHaveLength(1);
    expect(r.out[0]).toMatchObject({ kind: 'timeout', ok: false, timedOut: true, seconds: 0.4 });
  });

  it('hidden: kind hidden, ok false, exit 1', async () => {
    const r = await go(command, T, [{}], [{ status: 403, body: { error: 'this post is hidden', hidden: true } }]);
    expect(r.code).toBe(EXIT.failed);
    expect(r.out[0]).toMatchObject({ kind: 'hidden', ok: false, hidden: true });
  });

  it('503 too many waits, then success: the wait opens again and answers', async () => {
    const r = await go(command, ['--timeout', '5'], [{}, { answer: { choiceId: 'yes', note: null } }], [{ status: 503 }, 'answer']);
    expect(r.code).toBe(EXIT.ok);
    expect(r.opened).toBe(2);
    expect(r.out[0]).toMatchObject({ kind: 'answered' });
  });

  it('a 4xx that is not hidden stops the wait with exit 1 and prints no outcome', async () => {
    const r = await go(command, T, [{}], [{ status: 400 }]);
    expect(r.code).toBe(EXIT.failed);
    expect(r.out).toHaveLength(0);
  });

  it.each(['junk', '0', '-3', ''])('bad --timeout %j: usage error, exit 2, nothing printed', async (bad) => {
    const r = await go(command, [`--timeout=${bad}`], [{}], ['hang']);
    expect(r.code).toBe(EXIT.usage);
    expect(r.out).toHaveLength(0);
    expect(r.opened).toBe(0);
  });
});

describe('the exit-code map', () => {
  it('has one code per kind', () => {
    const base = { ok: false } as const;
    expect([
      exitFor({ kind: 'answered', ok: true, status: 'answered', choice: 'y', choiceId: 'y', note: null, voter: 'v', at: now }),
      exitFor({ kind: 'closed', ...base, closed: { status: 'withdrawn', proceededWith: null, note: null, at: now }, status: 'withdrawn' }),
      exitFor({ kind: 'timeout', ...base, timedOut: true, seconds: 1 }),
      exitFor({ kind: 'hidden', ...base, hidden: true, error: 'x' }),
    ]).toEqual([0, 4, 3, 1]);
  });
});
