// feed follow's reconnect loop (commands/feed.ts followStream) and the notice flush: in-process, fake fetch, fake timers.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ApiError, type Change, type PostView } from '@humanctl/api';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { classifyError } from '../src/commands/feed.ts';
import { EXIT, type Io } from '../src/io.ts';
import { Notices } from '../src/notices.ts';
import { workspaceFor } from '../src/origin.ts';
import { run } from '../src/run.ts';

const enc = new TextEncoder();
const hello = (cursor: number, resumed: boolean): string => `event: hello\ndata: ${JSON.stringify({ cursor: String(cursor), resumed })}\n\n`;
const sse = (text: string, hold = false, signal?: AbortSignal | null): Response => new Response(new ReadableStream<Uint8Array>({
  start(c) {
    c.enqueue(enc.encode(text));
    if (!hold) c.close();
    else signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
  },
}), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const fail = (status: number): Response => new Response(JSON.stringify({ error: 'no' }), { status, headers: { 'content-type': 'application/json' } });

function harness(handler: (n: number, url: URL, init?: RequestInit) => Response): { io: Io; out: string[]; urls: URL[] } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-retry-'));
  const out: string[] = [];
  const urls: URL[] = [];
  const f = ((u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof u === 'string' ? u : u instanceof URL ? u.href : u.url);
    urls.push(url);
    return Promise.resolve(handler(urls.length, url, init));
  }) as typeof fetch;
  const io: Io = {
    env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: 't' },
    cwd: home, out: (l) => out.push(l), err: () => undefined, readStdin: () => Promise.resolve(''), fetch: f,
  };
  return { io, out, urls };
}
const fake = (): void => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); };

describe('classifyError', () => {
  it('ends on 400 and the auth statuses, retries 429, 5xx and network errors', () => {
    for (const s of [400, 401, 403, 404, 426]) expect(classifyError(new ApiError(s, 'x'))).toBe('fatal');
    for (const s of [408, 425, 429, 500, 503]) expect(classifyError(new ApiError(s, 'x'))).toBe('retry');
    expect(classifyError(new Error('terminated'))).toBe('retry');
  });
});

describe('feed follow reconnects', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('sends since=0 after a hello with cursor 0, and prints no gap', async () => {
    fake();
    const h = harness((n, _u, init) => (n === 1 ? sse(hello(0, false)) : sse(hello(0, true), true, init?.signal)));
    const done = run(['feed', 'follow', '--timeout', '5'], h.io);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await done).toBe(EXIT.timeout);
    expect(h.urls[0]!.searchParams.has('since')).toBe(false);
    expect(h.urls[1]!.searchParams.get('since')).toBe('0');
    expect(h.out.filter((l) => l.includes('"gap"'))).toEqual([]);
  });

  it('recovers an answer after drops just after hello and partway through replay', async () => {
    fake();
    const item = { type: 'post' as const, host: 'h', workspace: 'w', id: 'p1' };
    const ts = '2026-12-07T10:00:00.000Z';
    const changes: Change[] = [
      { seq: 5, ts, id: 'e5', item, kind: 'post.put', human: false },
      { seq: 7, ts, id: 'e7', item, kind: 'post.answer', human: true, choice: 'yes' },
    ];
    const h = harness((n, url, init) => {
      if (n === 1) return sse(hello(3, false));
      const pending = changes.filter((c) => c.seq > Number(url.searchParams.get('since')));
      // Drop before any changes, then after the filtered change. Seq 8 is outside this machine's scope.
      const replay = pending.slice(0, n - 2).map((c) => `event: change\ndata: ${JSON.stringify(c)}\n\n`).join('');
      return sse(hello(8, true) + replay, n >= 4, init?.signal);
    });
    const done = run(['feed', 'follow', '--once', '--timeout', '5'], h.io);
    await vi.advanceTimersByTimeAsync(6000);
    expect(h.urls.map((u) => u.searchParams.get('since'))).toEqual([null, '3', '3', '5']);
    expect(await done).toBe(EXIT.ok);
    expect(JSON.parse(h.out.at(-1)!)).toMatchObject({ event: 'change', kind: 'ask.answer', cursor: '7', choice: 'yes' });
  });

  it('starts at the new cursor after a gap the server cannot replay', async () => {
    fake();
    const h = harness((n, _url, init) => n === 1 ? sse(hello(3, false)) : sse(hello(500, n > 2), n > 2, init?.signal));
    const done = run(['feed', 'follow', '--timeout', '5'], h.io);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await done).toBe(EXIT.timeout);
    expect(h.urls.map((u) => u.searchParams.get('since'))).toEqual([null, '3', '500']);
    expect(h.out.filter((l) => l.includes('"gap"'))).toHaveLength(1);
  });

  it('ends on a 400 without retrying', async () => {
    fake();
    const h = harness(() => fail(400));
    const done = run(['feed', 'follow'], h.io).then(() => 'returned', () => 'threw');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await done).not.toBe('hang');
    expect(h.urls).toHaveLength(1);
  });

  it('retries a 429 with growing waits', async () => {
    fake();
    const h = harness((n, _u, init) => (n <= 2 ? fail(429) : sse(hello(1, false), true, init?.signal)));
    const done = run(['feed', 'follow', '--timeout', '30'], h.io);
    await vi.advanceTimersByTimeAsync(900);
    expect(h.urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200); // 1 s wait
    expect(h.urls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1700);
    expect(h.urls).toHaveLength(2); // second wait is 2 s
    await vi.advanceTimersByTimeAsync(400);
    expect(h.urls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await done).toBe(EXIT.timeout);
    expect(h.out.map((l) => (JSON.parse(l) as { event: string }).event)).toEqual(['down', 'up']);
  });

  it('stops at the deadline inside a backoff sleep', async () => {
    fake();
    const h = harness(() => fail(503));
    let finished = false;
    const done = run(['feed', 'follow', '--timeout', '3'], h.io).then((c) => { finished = true; return c; });
    // Waits are 1, 2, 5 s: attempt 3 fails at t=3 s; the 5 s sleep must not run to t=8 s.
    await vi.advanceTimersByTimeAsync(3500);
    expect(finished).toBe(true);
    expect(await done).toBe(EXIT.timeout);
  });

  it('prints down and up with --notices, as plain lines', async () => {
    fake();
    const h = harness((n, _u, init) => (n === 1 ? fail(503) : sse(hello(1, false), true, init?.signal)));
    const done = run(['feed', 'follow', '--notices', '--timeout', '5'], h.io);
    await vi.advanceTimersByTimeAsync(6000);
    await done;
    expect(h.out.some((l) => l.startsWith('stream down'))).toBe(true);
    expect(h.out).toContain('stream up');
  });
});

describe('notice commit and flush', () => {
  afterEach(() => { vi.useRealTimers(); });
  const MIN = 60_000;
  const reply = (id: string, host: string, workspace: string, seq: number): Change =>
    ({ seq, ts: '2026-12-07T10:00:00.000Z', human: true, id: `e${seq}`, kind: 'reply.add', item: { type: 'post', host, workspace, id }, text: 'hi' });

  it('keeps a notice due until commit, and keeps changes that came meanwhile', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(reply('p1', 'h', 'w', 1), 0);
    const first = n.due(2 * MIN);
    expect(first).toHaveLength(1);
    expect(n.due(2 * MIN)).toHaveLength(1); // the writer threw: still due
    n.add(reply('p1', 'h', 'w', 2), 2 * MIN);
    n.commit(first, 2 * MIN);
    const next = n.due(4 * MIN);
    expect(next).toHaveLength(1);
    expect(next[0]!.counts.replies).toBe(1);
    n.commit(next, 4 * MIN);
    expect(n.due(30 * MIN)).toEqual([]);
  });

  it('tells the same post id in two workspaces apart', () => {
    const n = new Notices({ quietMs: MIN, everyMs: 10 * MIN });
    n.add(reply('p1', 'h', 'w1', 1), 0);
    n.add(reply('p1', 'h', 'w2', 2), 0);
    n.add(reply('p1', 'h2', 'w1', 3), 0);
    const due = n.due(2 * MIN);
    expect(due.map((d) => `${d.host}/${d.workspace}`).sort()).toEqual(['h/w1', 'h/w2', 'h2/w1']);
  });

  it('reads the named thread even when the current folder has the same id', async () => {
    fake();
    const ts = '2026-12-07T10:00:00.000Z';
    const post = (workspace: string, title: string, kind: PostView['kind'] = 'post'): PostView => ({
      key: `${kind}:h/${workspace}/status`, host: 'h', workspace, id: 'status', title, kind, summary: null, body: null,
      agent: null, blocks: [], status: null, needsYou: false, seenAt: null, createdAt: ts, updatedAt: ts, answer: null,
      closed: null, origin: { harness: null, project: null, session: null, repo: null, cwd: null },
      pinnedAt: null, savedAt: null, machine: null, reactions: [], snoozedUntil: null, supersededAt: null, details: null, media: [],
      replies: [{ replyId: title, from: 'human', name: null, text: `For ${title}`, voice: null, at: ts }],
    });
    const here = workspaceFor('/atlas');
    const items = [post('citrus', 'Citrus'), post(here, 'Atlas'), post(here, 'Note', 'note')];
    const stream = items.map((p, i) => {
      const change = reply(p.id, p.host, p.workspace, i + 1);
      change.item!.type = p.kind;
      return `event: change\ndata: ${JSON.stringify(change)}\n\n`;
    }).join('');
    const h = harness((_n, url, init) => {
      if (url.pathname === '/api/stream') return sse(hello(0, false) + stream, true, init?.signal);
      if (url.pathname === '/api/feed') return Response.json({ items, next: null, needsYou: 0 });
      if (url.pathname === '/api/me') return Response.json({ kind: 'token', auth: 'token', host: 'h', tokenId: 'fixture', scopes: [] });
      if (url.pathname === '/api/hosts/h/posts/status') return Response.json({ matches: items.map(({ workspace, kind }) => ({ workspace, kind })) });
      const found = items.find((p) => url.pathname === `/api/posts/h/${p.workspace}/status` && p.kind === (url.searchParams.get('kind') ?? 'post'));
      return found ? Response.json(found) : fail(404);
    });
    h.io.cwd = '/atlas';
    const done = run(['feed', 'follow', '--notices', '--json', '--timeout', '1'], h.io);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toBe(EXIT.ok);
    const lines = h.out.splice(0).map((l) => JSON.parse(l) as { title: string; read: string });
    const opened = [];
    for (const line of lines) {
      expect(await run(line.read.split(' ').slice(1), h.io)).toBe(EXIT.ok);
      const result = JSON.parse(h.out.pop()!) as { replies: { text: string }[] };
      opened.push([line.title, result.replies[0]!.text]);
    }
    expect(opened).toEqual([['Citrus', 'For Citrus'], ['Atlas', 'For Atlas'], ['Note', 'For Note']]);
  });

  it('keeps an imported ask and a post with choices distinct even without a feed title', async () => {
    fake();
    const stream = [{ type: 'ask' }, { type: 'post', ask: true }].map((item, i) =>
      `event: change\ndata: ${JSON.stringify({ ...reply('q', 'h', 'w', i + 1), item: { ...item, host: 'h', workspace: 'w', id: 'q' } })}\n\n`).join('');
    const h = harness((_n, url, init) => url.pathname === '/api/stream' ? sse(hello(0, false) + stream, true, init?.signal) : fail(500));
    const done = run(['feed', 'follow', '--notices', '--json', '--timeout', '1'], h.io);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toBe(EXIT.ok);
    expect(h.out.map((l) => JSON.parse(l))).toMatchObject([
      { kind: 'ask', title: null, counts: { replies: 1 }, read: 'humanctl posts replies ask:h/w/q' },
      { kind: 'ask', title: null, counts: { replies: 1 }, read: 'humanctl posts replies post:h/w/q' },
    ]);
  });

  it('shows current progress on a first note and a last undo, unless votes were filtered out', async () => {
    fake();
    const ts = '2026-12-07T10:00:00.000Z';
    const board = (boardId: string, voted: number) => ({
      boardId, voted, cards: 4, host: 'h', title: boardId, summary: null, agent: null, createdAt: ts, updatedAt: ts,
      project: null, projectSet: null, tags: [], archived: false, lastVoteAt: ts, sitting: 1, sittings: 1,
      waiting: 4 - voted, later: 0, fresh: null, change: null, openedAt: null,
    });
    const changes = [
      { kind: 'vote.set', vote: { board: 'done', card: 'last', action: 'vote', v: 'yes' } },
      { kind: 'vote.set', vote: { board: 'open', card: 'last', action: 'undo', v: '' } },
      { kind: 'pin.set', vote: { board: 'done', card: 'last', action: 'pin', pin: 1 } },
      { kind: 'pin.set', vote: { board: 'late', card: 'first', action: 'pin', pin: 1 },
        item: { type: 'post', id: 'board-late', host: 'h', workspace: workspaceFor('/atlas') } },
      { kind: 'vote.set', vote: { board: 'empty', card: 'first', action: 'undo', v: '' },
        item: { type: 'post', id: 'board-empty', host: 'h', workspace: 'elsewhere' } },
    ];
    const stream = changes.map((c, i) => `event: change\ndata: ${JSON.stringify({ ...c, seq: i + 1, ts, human: true, id: `e${i}` })}\n\n`).join('');
    const follow = async (...flags: string[]) => {
      const h = harness((_n, url, init) => url.pathname === '/api/stream' ? sse(hello(0, false) + stream, true, init?.signal)
        : Response.json({ boards: [board('open', 2), board('empty', 0), board('late', 3), board('done', 4)] }));
      h.io.cwd = '/atlas';
      const done = run(['feed', 'follow', '--notices', '--json', '--timeout', '1', ...flags], h.io);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await done).toBe(EXIT.ok);
      expect(h.urls.map((u) => u.pathname)).toEqual(['/api/stream', '/api/boards']);
      return h.out.map((l) => JSON.parse(l));
    };
    const late = { id: 'late', total: 4, counts: { votes: 0, notes: 1, cardsVoted: 3 }, line: expect.stringContaining('3 of 4 cards voted') };
    expect(await follow()).toMatchObject([
      { id: 'done', counts: { votes: 1, notes: 1, cardsVoted: 4 }, line: expect.stringContaining('4 of 4 cards voted') },
      { id: 'open', counts: { votes: 0, cardsVoted: 2 }, line: expect.stringContaining('2 of 4 cards voted') },
      late,
      { id: 'empty', total: 4, counts: { votes: 0, cardsVoted: 0 }, line: expect.stringContaining('0 of 4 cards voted') },
    ]);
    expect(await follow('--here')).toMatchObject([late]);
    expect(await follow('--here', '--kinds', 'vote,board-note')).toMatchObject([late]);
    const notes = ['done', 'late'].map((id) => ({
      id, total: null, counts: { votes: 0, notes: 1, cardsVoted: 0 }, lastVoteAt: null,
      line: `board "${id}": 1 note. Read: humanctl boards score ${id} --cards`,
    }));
    expect(await follow('--skip', 'vote')).toMatchObject(notes);
    expect(await follow('--kinds', 'board-note')).toMatchObject(notes);
  });

  it('suggests a working read of this board even if its summary fails', async () => {
    fake();
    const change = { seq: 1, id: 'e1', ts: '2026-12-07T10:00:00.000Z', human: true, kind: 'vote.set', vote: { board: 'b1', card: 'c1', action: 'vote', v: 'yes' } };
    const h = harness((_n, url, init) => {
      if (url.pathname === '/api/stream') return sse(hello(0, false) + `event: change\ndata: ${JSON.stringify(change)}\n\n`, true, init?.signal);
      if (url.pathname === '/api/boards') return fail(503);
      if (init?.method !== 'GET' || url.pathname + url.search !== '/api/boards/b1/score?cards=1') return fail(404);
      return Response.json({ ok: true, score: {
        id: 'b1', title: 'Board', agent: null, voter: 'owner', cards: 1, sealed: 0,
        you: { voted: 1, notes: 1, noted: 1, middle: 0, minutes: 1, days: 1 }, predictions: { called: 0, same: 0, near: 0, far: 0 },
        chance: 0, sections: [], kinds: [], matrix: [], answers: 1,
        list: [{ id: 'c1', title: 'Card', section: '', judge: 'simple', answers: ['yes', 'no'], vote: 'yes', step: null, note: true }],
      } });
    });
    const done = run(['feed', 'follow', '--notices', '--json', '--timeout', '1'], h.io);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toBe(EXIT.ok);
    const line = JSON.parse(h.out.shift()!) as { read: string };
    expect(line).toMatchObject({ total: null, title: null, line: expect.stringContaining('1 vote observed') });
    expect(await run(line.read.split(' ').slice(1), h.io)).toBe(EXIT.ok);
    expect(JSON.parse(h.out.shift()!)).toMatchObject({ score: { id: 'b1', list: [{ id: 'c1', vote: 'yes', note: true }] } });
    expect(h.urls).toHaveLength(3);
  });

  it('flushes pending notices when the stream ends with an error', async () => {
    fake();
    const change = { seq: 1, ts: '2026-12-07T10:00:00.000Z', human: true, id: 'e1', kind: 'reply.add', item: { type: 'post', host: 'h', workspace: 'w', id: 'p9' }, text: 'hi' };
    const h = harness((n, url) => {
      if (url.pathname.endsWith('/stream')) return n === 1 ? sse(hello(0, false) + `event: change\ndata: ${JSON.stringify(change)}\n\n`) : fail(400);
      return fail(500);
    });
    const done = run(['feed', 'follow', '--notices', '--timeout', '30'], h.io).then((c) => c, () => 'threw');
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(h.out.some((l) => l.startsWith('post "p9": 1 reply'))).toBe(true);
  });
});
