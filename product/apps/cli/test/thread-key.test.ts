// Use the command printed for a notice. Folder tags and stored kinds can both collide.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PostView } from '@humanctl/api';
import { afterEach, expect, it } from 'vitest';

import { toChannelMessage } from '../src/channel/message.ts';
import { EXIT, type Io } from '../src/io.ts';
import { describe, type Notice } from '../src/notices.ts';
import { workspaceFor } from '../src/origin.ts';
import { run } from '../src/run.ts';

const at = '2026-12-12T10:00:00.000Z';
const home = new Set<string>();
afterEach(() => {
  for (const h of home) fs.rmSync(h, { force: true, recursive: true });
  home.clear();
});

function fixture(missing = false, result: 'held' | 'absent' | 'note' | 'conflict' = 'held') {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-threads-'));
  home.add(folder);
  const calls: string[] = []; const out: string[] = [];
  const io: Io = {
    env: { HOME: folder, HUMANCTL_CONFIG: path.join(folder, 'cfg'), HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: 'fixture' },
    cwd: '/another', out: (l) => out.push(l), err: () => undefined, readStdin: () => Promise.resolve(''),
    fetch: async (u, init) => {
      const url = new URL(String(u));
      if (url.pathname === '/api/me') return Response.json({ kind: 'token', auth: 'token', host: 'desk', tokenId: 'fixture', scopes: [] });
      calls.push(`${init?.method} ${url.pathname}${url.search}`);
      if (url.pathname === '/api/hosts/desk/posts/q') return Response.json({ matches: [
        { kind: 'ask', workspace: workspaceFor('/another') }, { kind: 'post', workspace: 'citrus' },
      ] });
      const kind = (url.searchParams.get('kind') ?? 'post') as PostView['kind'];
      const reply = { replyId: 'r', from: 'human', name: null, voice: null, text: `Stop ${kind}`, at };
      if (missing && kind !== 'post') return Response.json({ ok: false, error: 'absent' }, { status: 404 });
      if (init?.method === 'POST') return Response.json({ ok: true, reply: { ...reply, from: 'agent', text: 'done' } });
      return Response.json({
        key: `${kind}:desk/citrus/q`, kind, host: 'desk', workspace: 'citrus', id: 'q', title: null,
        summary: kind === 'ask' ? 'Prompt' : null, body: kind === 'note' ? 'Note' : null,
        agent: null, blocks: kind === 'post' ? [
          { type: 'text', role: 'summary', text: 'Switch tables.' },
          { type: 'text', role: 'body', text: 'Move seats 4 to 6 at 6:45.' },
          { type: 'image', path: 'plan', caption: 'Table pairs' },
        ] : [], status: null, needsYou: false, seenAt: null, createdAt: at, updatedAt: at, closed: null,
        origin: { harness: null, project: null, session: null, repo: null, cwd: null }, pinnedAt: null, savedAt: null,
        machine: null, reactions: [], snoozedUntil: null, supersededAt: null, details: null, media: [], replies: [reply],
        answer: kind === 'note' || result === 'absent' ? null : {
          answerId: 'a', voterId: 'v', choiceId: result === 'note' ? null : 'b',
          note: 'Here only', via: 'page', at, outcome: result === 'conflict' ? 'conflict' : 'held',
        },
      });
    },
  };
  return { calls, out, io };
}

function message(kind: string, answers = 0, replies = 1) {
  const n: Notice = { id: 'q', host: 'desk', workspace: 'citrus', kind, ...(kind === 'post' ? { ask: true } : {}),
    counts: { replies, answers, votes: 0, notes: 0, reactions: 0, cardsVoted: 0 }, lastAt: at, lastVoteAt: null };
  return toChannelMessage(n, describe(n, 0, null, null))!.meta;
}

it.each(['note', 'ask', 'post'])('reads and replies to exactly the stored %s from another directory', async (kind) => {
  const t = fixture();
  const meta = message(kind);
  const key = `${kind}:desk/citrus/q`;
  expect(meta.thread).toBe(key);
  expect(meta.item_type).toBe(kind === 'note' ? kind : 'ask');
  expect(await run(meta.read!.split(' ').slice(1), t.io)).toBe(EXIT.ok);
  expect(JSON.parse(t.out.pop()!)).toMatchObject({ replies: [{ text: `Stop ${kind}` }] });
  expect(await run(['posts', 'reply', meta.thread!, 'done'], t.io)).toBe(EXIT.ok);
  const q = kind === 'post' ? '' : `?kind=${kind}`;
  expect(t.calls).toEqual([`GET /api/posts/desk/citrus/q${q}`, `POST /api/posts/desk/citrus/q/replies${q}`]);
});

it.each(['note', 'ask', 'post'])('posts get reads the stored %s without changing inbox marks or fetching files', async (kind) => {
  const t = fixture();
  const key = `${kind}:desk/citrus/q`;
  expect(await run(['posts', 'get', key, '--json'], t.io)).toBe(EXIT.ok);
  expect(JSON.parse(t.out.pop()!)).toMatchObject({
    key, kind, replies: [{ text: `Stop ${kind}` }],
    blocks: kind === 'post' ? [{ text: 'Switch tables.' }, { text: 'Move seats 4 to 6 at 6:45.' }, { type: 'image', path: 'plan', caption: 'Table pairs' }] : [],
    summary: { post: 'Switch tables.', ask: 'Prompt', note: null }[kind],
    body: { post: 'Move seats 4 to 6 at 6:45.', ask: null, note: 'Note' }[kind],
    answer: kind === 'note' ? null : { outcome: 'held', choiceId: 'b', note: 'Here only' },
  });
  expect(t.calls).toEqual([`GET /api/posts/desk/citrus/q${kind === 'post' ? '' : `?kind=${kind}`}`]);
  expect(fs.readdirSync(t.io.env.HOME!)).toEqual([]);
});

it('finds a post even if this folder has a different kind with the same ID', async () => {
  const t = fixture();
  expect(await run(['posts', 'get', 'q', '--type', 'post'], t.io)).toBe(EXIT.ok);
  expect(t.calls).toEqual(['GET /api/hosts/desk/posts/q', 'GET /api/posts/desk/citrus/q']);
  expect(JSON.parse(t.out.pop()!)).toMatchObject({ key: 'post:desk/citrus/q' });
});

it('refuses a different post returned for the requested key', async () => {
  const t = fixture();
  expect(await run(['posts', 'get', 'post:desk/other/q'], t.io)).toBe(EXIT.failed);
  expect(t.out).toEqual([]);
});

it('rejects missing ids and unsupported flags before reading', async () => {
  const t = fixture();
  for (const args of [[], ['q', '--wait'], ['q', '--hidden'], ['q', 'other']]) {
    expect(await run(['posts', 'get', ...args], t.io)).toBe(EXIT.usage);
  }
  expect(t.calls).toEqual([]);
});

it('does not fall back to a post when an imported ask is gone', async () => {
  const t = fixture(true);
  expect(await run(['posts', 'get', 'ask:desk/citrus/q'], t.io)).toBe(EXIT.failed);
  expect(await run(['posts', 'replies', 'ask:desk/citrus/q'], t.io)).toBe(EXIT.failed);
  expect(await run(['posts', 'reply', 'ask:desk/citrus/q', 'done'], t.io)).toBe(EXIT.failed);
  expect(t.calls.every((c) => c.endsWith('?kind=ask'))).toBe(true);
});

it.each([['post', 0], ['ask', 1]] as const)('reads the held answer and any later words together for a %s', async (kind, replies) => {
  const t = fixture();
  const meta = message(kind, 1, replies);
  expect(meta.thread).toBe(`${kind}:desk/citrus/q`);
  expect(await run(meta.read!.split(' ').slice(1), t.io)).toBe(EXIT.ok);
  const result = JSON.parse(t.out.pop()!);
  expect(result.answer).toEqual({ choiceId: 'b', note: 'Here only', at });
  expect(result.replies).toMatchObject([{ text: `Stop ${kind}` }]);
  expect(t.calls).toHaveLength(1);
});

it.each(['absent', 'conflict', 'note'] as const)('shows a %s answer without inventing a choice', async (state) => {
  const t = fixture(false, state);
  expect(await run(message('post', 1, 0).read!.split(' ').slice(1), t.io)).toBe(EXIT.ok);
  expect(JSON.parse(t.out.pop()!).answer).toEqual(state === 'note' ? { choiceId: null, note: 'Here only', at } : null);
});

it('does not turn a request to read a decision into a wait for a new reply', async () => {
  const t = fixture();
  expect(await run(['posts', 'replies', 'post:desk/citrus/q', '--answer', '--wait'], t.io)).toBe(EXIT.usage);
  expect(t.calls).toEqual([]);
});

it('rejects malformed, conflicting and cross-machine addresses before reading or replying', async () => {
  const t = fixture();
  for (const args of [['post:elsewhere/w/q'], ['note:desk/w/q', '--workspace', 'citrus'], ['ask:desk/w/q', '--type', 'post'], ['post:desk/w/q/r'], ['post:desk/w/!'], ['ask:desk//q']]) {
    expect(await run(['posts', 'get', ...args], t.io)).toBe(EXIT.usage);
    expect(await run(['posts', 'replies', ...args], t.io)).toBe(EXIT.usage);
    expect(await run(['posts', 'reply', ...args, 'done'], t.io)).toBe(EXIT.usage);
  }
  expect(t.calls).toEqual([]);
});
