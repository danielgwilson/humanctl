// feed follow --skip / --kinds (commands/feed.ts withKinds): in-process, with a fake stream and no server.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Change } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { FOLLOW_KINDS, keepFor, withKinds } from '../src/commands/feed.ts';
import { EXIT, type Io } from '../src/io.ts';
import { run } from '../src/run.ts';

const item = { type: 'post' as const, host: 'studio', workspace: 'app-1a2b', id: 'p1' };
const base = { ts: '2026-12-09T10:00:00.000Z', human: true };
const changes: Change[] = [
  { ...base, seq: 2, id: 'e2', kind: 'reply.add', item, text: 'hi' },
  { ...base, seq: 3, id: 'e3', kind: 'vote.set', vote: { board: 'b', card: 'c', n: 1, v: '1', action: 'vote' } },
  { ...base, seq: 4, id: 'e4', kind: 'board_note.set', text: 'n', vote: { board: 'b', card: 'c', n: 1, action: 'note' } },
  { ...base, seq: 5, id: 'e5', kind: 'post.seen', item, on: true },
  { ...base, seq: 6, id: 'e6', kind: 'ask.answer', item: { ...item, type: 'ask' }, choice: 'a' },
];

/** A stream that sends the changes after hello, then stays open until aborted. */
function fakeFetch(): typeof fetch {
  return ((u: string | URL | Request, init?: RequestInit): Promise<Response> => {
    // Notices look up titles with other calls; an empty answer is enough.
    if (!String(u).includes('/api/stream')) return Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(`event: hello\ndata: ${JSON.stringify({ cursor: '1', resumed: false })}\n\n`));
        for (const ch of changes) c.enqueue(enc.encode(`event: change\ndata: ${JSON.stringify(ch)}\n\n`));
        init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  }) as typeof fetch;
}

function io(): { io: Io; out: string[]; err: string[] } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-kinds-'));
  const out: string[] = [];
  const err: string[] = [];
  return {
    out, err,
    io: {
      env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: 'test-token' },
      cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve(''), fetch: fakeFetch(),
    },
  };
}

const kindsOf = (out: string[]): string[] => out.map((l) => JSON.parse(l) as { event: string; kind?: string }).filter((l) => l.event === 'change').map((l) => l.kind!);

describe('feed follow --skip and --kinds', () => {
  it('prints every kind with no flag', async () => {
    const t = io();
    await run(['feed', 'follow', '--timeout', '1'], t.io);
    expect(kindsOf(t.out)).toEqual(['reply', 'vote', 'board-note', 'post.ack', 'ask.answer']);
  });

  it('--skip drops the named kinds', async () => {
    const t = io();
    expect(await run(['feed', 'follow', '--timeout', '1', '--skip', 'vote,board-note'], t.io)).toBe(EXIT.ok);
    expect(kindsOf(t.out)).toEqual(['reply', 'post.ack', 'ask.answer']);
  });

  it('--kinds keeps only the named kinds', async () => {
    const t = io();
    await run(['feed', 'follow', '--timeout', '1', '--kinds', 'reply,ask.answer'], t.io);
    expect(kindsOf(t.out)).toEqual(['reply', 'ask.answer']);
  });

  it('works with --once: the first kept line ends it', async () => {
    const t = io();
    expect(await run(['feed', 'follow', '--once', '--skip', 'reply,vote'], t.io)).toBe(EXIT.ok);
    expect(kindsOf(t.out)).toEqual(['board-note']);
  });

  it('exits 3 on --timeout when the filter drops everything', async () => {
    const t = io();
    expect(await run(['feed', 'follow', '--timeout', '1', '--kinds', 'mark'], t.io)).toBe(EXIT.timeout);
    expect(kindsOf(t.out)).toEqual([]);
  });

  it('narrows --notices too', async () => {
    const t = io();
    await run(['feed', 'follow', '--timeout', '1', '--notices', '--json', '--kinds', 'vote'], t.io);
    const notices = t.out.map((l) => JSON.parse(l) as { event: string; kind?: string });
    expect(notices.length).toBeGreaterThan(0);
    expect(notices.every((n) => n.event === 'notice' && n.kind === 'board')).toBe(true);
  });

  it('an unknown kind is a usage error that lists the valid ones', async () => {
    const t = io();
    expect(await run(['feed', 'follow', '--skip', 'vote,nope'], t.io)).toBe(EXIT.usage);
    const msg = t.err.join('\n');
    expect(msg).toContain('nope');
    for (const k of FOLLOW_KINDS) expect(msg).toContain(k);
  });

  it('--skip with --kinds is a usage error', async () => {
    const t = io();
    expect(await run(['feed', 'follow', '--skip', 'vote', '--kinds', 'reply'], t.io)).toBe(EXIT.usage);
    expect(t.err.join('\n')).toContain('cannot be used together');
  });

  it('an empty list is a usage error', async () => {
    const t = io();
    expect(await run(['feed', 'follow', '--kinds', ''], t.io)).toBe(EXIT.usage);
  });
});

describe('withKinds', () => {
  it('composes with --here: a vote stays dropped, another folder stays dropped', () => {
    const { keep, includeVotes } = withKinds(keepFor(true, 'app-1a2b'), 'react', undefined);
    expect(includeVotes).toBe(true);
    expect(changes.filter(keep).map((c) => c.seq)).toEqual([2, 5, 6]);
    expect(changes.filter(withKinds(keepFor(true, 'other'), undefined, undefined).keep)).toEqual([]);
  });
});
