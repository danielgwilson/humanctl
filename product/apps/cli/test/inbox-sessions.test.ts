// The inbox on a folder many sessions share: the hook marks each item as this session's, another running
// session's, an ended session's or no session's, and --mark-read marks only this session's items, named ids, or
// (with --folder) the whole folder. A stub server answers /api/inbox and /api/machines.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Change } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { runningSessions, ownerOf } from '../src/commands/inbox.ts';
import { EXIT, type Io } from '../src/io.ts';
import { originFor, workspaceFor } from '../src/origin.ts';
import { run } from '../src/run.ts';

const NOW = '2026-12-07T12:00:00.000Z';
const TOKEN = `hct_${'3'.repeat(48)}`;

interface Setup { io: Io; out: string[]; err: string[]; home: string; close: () => void; cwd: string }

/** The agent's replies on a post, by post id; /api/posts/... answers with a post carrying them. */
type Threads = Record<string, string[]>;
const postBody = (host: string, ws: string, id: string, agentAt: string[]): unknown => ({
  key: `${host}/${ws}/${id}`, kind: 'post', host, workspace: ws, id, title: null, summary: null, body: null, agent: null, blocks: [], status: null,
  needsYou: false, seenAt: null, createdAt: NOW, updatedAt: NOW, answer: null, closed: null,
  origin: { harness: null, project: null, session: null, repo: null, cwd: null }, pinnedAt: null, savedAt: null,
  replies: agentAt.map((at, i) => ({ replyId: `r${i}`, from: 'agent', name: null, text: 'done', voice: null, at })),
  machine: null, reactions: [], snoozedUntil: null, supersededAt: null, details: null, media: [],
});

async function setup(changes: (ws: string) => Change[], digest: unknown, env: NodeJS.ProcessEnv = {}, threads: Threads = {}): Promise<Setup> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-inbox-'));
  const cwd = path.join(home, 'shared');
  fs.mkdirSync(cwd);
  const ws = workspaceFor(cwd);
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url?.startsWith('/api/inbox')) res.end(JSON.stringify({ ok: true, now: NOW, host: 'mac', since: null, items: changes(ws), truncated: false }));
    else if (req.method === 'POST' && req.url?.endsWith('/replies')) res.end(JSON.stringify({ ok: true, reply: { replyId: 'r9', from: 'agent', name: null, text: 'done', voice: null, at: '2026-12-07T09:00:00.000Z' } }));
    else if (req.url?.startsWith('/api/posts/')) {
      const id = decodeURIComponent(req.url.split('?')[0]!.split('/').pop()!);
      if (threads[id]) res.end(JSON.stringify(postBody('mac', ws, id, threads[id]!)));
      else { res.statusCode = 404; res.end('{"ok":false,"error":"not found"}'); }
    } else if (req.url?.startsWith('/api/machines')) res.end(JSON.stringify({ ok: true, machines: [{ host: 'mac', name: null, color: null, digest }] }));
    else res.end('{"ok":true}');
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const config = path.join(home, 'cli.json');
  fs.writeFileSync(config, JSON.stringify({ server: url, token: TOKEN, host: 'mac' }));
  const out: string[] = []; const err: string[] = [];
  const io: Io = { env: { HOME: home, HUMANCTL_CONFIG: config, ...env }, cwd, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve('') };
  return { io, out, err, home, cwd, close: () => srv.close() };
}

const change = (ws: string, id: string, session: string | undefined, ts = '2026-12-07T11:00:00.000Z'): Change => ({
  seq: Number(id.replace(/\D/g, '')) || 1, ts, human: true, id: `ev_${id}`, kind: 'reply.add', text: `re ${id}`,
  item: { type: 'post', host: 'mac', workspace: ws, id, ...(session ? { session } : {}) },
});

const T0 = Date.now();
const digest = {
  ts: new Date(T0).toISOString(), needsYou: 0, working: 1, titles: true,
  sessions: [
    { harness: 'claude-code', repo: 'r', title: 't', stateReason: '', contextPct: null, costUSD: null, id: 'running-other-1234', state: 'work', tier: 'hot', lastActiveMs: T0 - 60_000 },
    { harness: 'claude-code', repo: 'r', title: 't', stateReason: '', contextPct: null, costUSD: null, id: 'old-idle-session-9', state: 'idle', tier: 'hot', lastActiveMs: T0 - 5 * 3600_000 },
  ],
};
const mixed = (ws: string): Change[] => [
  change(ws, 'p1', 'mine-session-0001'), change(ws, 'p2', 'running-other-1234'), change(ws, 'p3', 'gone-session-77777'),
  change(ws, 'p4', 'old-idle-session-9'), change(ws, 'p5', undefined),
];
const hookText = (out: string[]): string => (JSON.parse(out[0]!) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
const ME = { CLAUDE_CODE_SESSION_ID: 'mine-session-0001' };

describe('who owns an item', () => {
  it('reads running sessions from a fresh digest, and none from a stale or missing one', () => {
    expect([...runningSessions(digest, T0)!]).toEqual(['running-other-1234']);
    expect(runningSessions(digest, T0 + 4 * 3600_000)).toBeNull();
    expect(runningSessions(null)).toBeNull();
  });
  it("matches a Codex thread id to the digest's rollout-<timestamp>-<uuid> id", () => {
    const uuid = '0197a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    const d = { ts: new Date(T0).toISOString(), sessions: [{ id: `rollout-2026-12-07T10-00-00-${uuid}`, state: 'work', tier: 'hot', lastActiveMs: T0 }] };
    const running = runningSessions(d, T0);
    expect(ownerOf(change('w', 'p1', uuid), 'me', running)).toBe('other');
    expect(ownerOf(change('w', 'p1', '0197ffff-c3d4-7e5f-8a9b-0c1d2e3f4a5b'), 'me', running)).toBe('ended');
  });
  it('classifies this, other, ended and none; with no digest every other session counts as running', () => {
    const run1 = runningSessions(digest, T0);
    const c = (s?: string): Change => change('w', 'p1', s);
    expect([c('me'), c('running-other-1234'), c('gone'), c()].map((x) => ownerOf(x, 'me', run1))).toEqual(['this', 'other', 'ended', 'none']);
    expect(ownerOf(c('gone'), 'me', null)).toBe('other');
  });
});

describe('the session-start hook on a shared folder', () => {
  it('keeps the stored thread key through the hook and a session mark', async () => {
    const t = await setup((ws) => (['post', 'ask', 'note'] as const).map((type, i) => ({
      ...change(ws, 'p1', i === 0 ? ME.CLAUDE_CODE_SESSION_ID : 'running-other-1234'), seq: i + 1,
      item: { host: 'mac', workspace: ws, type, id: 'p1', ...(type === 'post' ? { ask: true } : {}),
        session: i === 0 ? ME.CLAUDE_CODE_SESSION_ID : 'running-other-1234' },
    })), digest, ME);
    const w = workspaceFor(t.cwd);
    try {
      expect(await run(['inbox', '--hook', 'codex'], t.io)).toBe(EXIT.ok);
      const hook = hookText(t.out);
      expect(hook).toContain(`[thread post:mac/${w}/p1]`);
      expect(hook).toContain(`[thread ask:mac/${w}/p1]`);
      expect(hook).toContain(`[thread note:mac/${w}/p1]`);
      expect(hook).toContain('posts reply <thread>');
      expect(hook).not.toContain('posts reply <id>');
      expect(hook).not.toContain('inbox --mark-read --ids');
      expect(await run(['inbox', '--mark-read'], t.io)).toBe(EXIT.ok);
      expect(await run(['inbox'], t.io)).toBe(EXIT.ok);
      expect(JSON.parse(t.out.pop()!).items).toMatchObject([{ seq: 2 }, { seq: 3 }]);
    } finally { t.close(); }
  });

  it('a full-key reply handles only its stored kind even when the thread cannot be read', async () => {
    const t = await setup((ws) => (['post', 'ask', 'note'] as const).map((type, i) => ({
      ...change(ws, 'p1', undefined, '2026-12-07T08:00:00.000Z'), seq: i + 1,
      item: { host: 'mac', workspace: ws, type, id: 'p1', ...(type === 'post' ? { ask: true } : {}) },
    })), digest, ME);
    try {
      expect(await run(['posts', 'reply', `post:mac/${workspaceFor(t.cwd)}/p1`, 'done'], t.io)).toBe(EXIT.ok);
      expect(await run(['inbox'], t.io)).toBe(EXIT.ok);
      expect(JSON.parse(t.out.pop()!).items).toMatchObject([{ seq: 2, item: { type: 'ask' } }, { seq: 3, item: { type: 'note' } }]);
    } finally { t.close(); }
  });

  it('an agent reply to a post does not settle another item with the same id', async () => {
    const t = await setup((ws) => (['post', 'ask', 'note'] as const).map((type, i) => ({
      ...change(ws, 'p1', undefined), seq: i + 1, item: { host: 'mac', workspace: ws, type, id: 'p1' },
    })), digest, ME, { p1: ['2026-12-07T11:59:00.000Z'] });
    try {
      expect(await run(['inbox'], t.io)).toBe(EXIT.ok);
      expect(JSON.parse(t.out[0]!).items).toMatchObject([{ seq: 2 }, { seq: 3 }]);
    } finally { t.close(); }
  });

  it('marks each item with its owner and says what to act on', async () => {
    const t = await setup(mixed, digest, ME);
    expect(await run(['inbox', '--json', '--hook', 'claude'], t.io)).toBe(EXIT.ok);
    t.close();
    const text = hookText(t.out);
    const line = (id: string): string => text.split('\n').find((l) => l.includes(`post ${id} `))!;
    expect(line('p1')).toContain('[this session]');
    expect(line('p2')).toMatch(/\[another session running-: leave it\]/);
    expect(line('p3')).toMatch(/\[session gone-ses has ended: act on it\]/);
    expect(line('p4')).toContain('has ended');
    expect(line('p5')).toContain('[no session recorded: act on it]');
    expect(text).toContain('Leave the items marked another session');
    expect(text).toContain('inbox --mark-read (marks only this session');
    expect(text).toContain('Do not run --mark-read --folder');
  });

  it('leaves other sessions alone when the machine sent no digest', async () => {
    const t = await setup(mixed, null, ME);
    await run(['inbox', '--json', '--hook', 'claude'], t.io);
    t.close();
    expect(hookText(t.out)).not.toContain('has ended');
    expect(hookText(t.out)).toContain('[another session gone-ses: leave it]');
  });
});

describe('--mark-read', () => {
  const unreadIds = async (t: Setup): Promise<string[]> => {
    t.out.length = 0;
    await run(['inbox'], t.io);
    return (JSON.parse(t.out[0]!) as { items: Array<{ item: { id: string } }> }).items.map((c) => c.item.id);
  };

  it("marks only this session's items, and the others stay unread", async () => {
    const t = await setup(mixed, digest, ME);
    expect(await run(['inbox', '--mark-read'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out[0]!)).toMatchObject({ markedRead: true, markedScope: 'session' });
    expect(await unreadIds(t)).toEqual(['p2', 'p3', 'p4', 'p5']);
    t.close();
  });

  it('rejects event IDs and wrong-folder IDs before writing any marks', async () => {
    const t = await setup(mixed, digest, ME);
    try {
      expect(await run(['inbox', '--mark-read', '--ids', 'p3,ev_p5'], t.io)).toBe(EXIT.usage);
      expect(t.err.join(' ')).toContain('Use --ids p5');
      expect(await run(['inbox', '--mark-read', '--ids', 'elsewhere'], t.io)).toBe(EXIT.usage);
      expect(await unreadIds(t)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    } finally { t.close(); }
  });

  it('a real item ID wins over an event ID, and marking it twice is harmless', async () => {
    const t = await setup(ws => [...mixed(ws), change(ws, 'ev_p5', 'other')], digest, ME);
    try {
      for (let i = 0; i < 2; i++) expect(await run(['inbox', '--mark-read', '--ids', 'ev_p5'], t.io)).toBe(EXIT.ok);
      expect(await unreadIds(t)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    } finally { t.close(); }
  });

  it('does not suggest or mark a shared item ID, or print an untrusted ID', async () => {
    const t = await setup(ws => [...mixed(ws), change(ws, 'p5', 'other'), { ...change(ws, 'unsafe name', 'other'), id: 'ev_wrong' }], digest, ME);
    try {
      for (const id of ['ev_p5', 'p5', 'ev_wrong']) expect(await run(['inbox', '--mark-read', '--ids', id], t.io)).toBe(EXIT.usage);
      expect(t.err.join(' ')).not.toMatch(/Use --ids|unsafe name/);
      expect(await unreadIds(t)).toHaveLength(7);
    } finally { t.close(); }
  });

  it('marks the named ids only', async () => {
    const t = await setup(mixed, digest, ME);
    expect(await run(['inbox', '--mark-read', '--ids', 'p3, p5'], t.io)).toBe(EXIT.ok);
    expect(await unreadIds(t)).toEqual(['p1', 'p2', 'p4']);
    t.close();
  });

  it('marks the whole folder only with --folder', async () => {
    const t = await setup(mixed, digest, ME);
    expect(await run(['inbox', '--mark-read', '--folder'], t.io)).toBe(EXIT.ok);
    expect(await unreadIds(t)).toEqual([]);
    t.close();
  });

  it('refuses a bare --mark-read with no session id, and --ids or --folder without --mark-read', async () => {
    const t = await setup(mixed, digest);
    expect(await run(['inbox', '--mark-read'], t.io)).toBe(EXIT.usage);
    expect(t.err.join('\n')).toMatch(/no session id is set/);
    expect(await run(['inbox', '--ids', 'p1'], t.io)).toBe(EXIT.usage);
    expect(await run(['inbox', '--mark-read', '--ids', 'p1', '--folder'], t.io)).toBe(EXIT.usage);
    expect(await unreadIds(t)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    t.close();
  });
});

describe('a thread the agent already answered', () => {
  const at = (h: number): string => `2026-12-07T${String(h).padStart(2, '0')}:00:00.000Z`;
  const personReplies = (...hours: number[]) => (ws: string): Change[] => hours.map((h, i) => ({ ...change(ws, 'p1', undefined, at(h)), seq: i + 1, id: `ev_${i}` }));
  const text = (t: Setup): string => (t.out[0] ? hookText(t.out) : '');

  it('person reply then agent reply: out of inbox and the hook', async () => {
    const t = await setup(personReplies(8), null, ME, { p1: [at(9)] });
    expect(await run(['inbox', '--hook', 'claude'], t.io)).toBe(EXIT.ok);
    expect(t.out).toEqual([]);
    t.out.length = 0;
    await run(['inbox'], t.io);
    t.close();
    expect(JSON.parse(t.out[0]!)).toMatchObject({ items: [] });
  });

  it('person reply, agent reply, person reply: listed and acted on', async () => {
    const t = await setup(personReplies(8, 10), null, ME, { p1: [at(9)] });
    await run(['inbox', '--hook', 'claude'], t.io);
    t.close();
    expect(text(t)).toContain('post p1 ');
    expect(text(t)).toContain('[no session recorded: act on it]');
  });

  it('an agent reply before the person reply does not count, and an unreadable thread stays listed', async () => {
    const early = await setup(personReplies(8), null, ME, { p1: [at(7)] });
    await run(['inbox', '--hook', 'claude'], early.io);
    early.close();
    expect(text(early)).toContain('post p1 ');
    const gone = await setup(personReplies(8), null, ME, {});
    await run(['inbox', '--hook', 'claude'], gone.io);
    gone.close();
    expect(text(gone)).toContain('post p1 ');
  });

  it('--since still lists an answered item', async () => {
    const t = await setup(personReplies(8), null, ME, { p1: [at(9)] });
    await run(['inbox', '--since', at(0)], t.io);
    t.close();
    expect((JSON.parse(t.out[0]!) as { items: unknown[] }).items).toHaveLength(1);
  });

  it('posts reply marks the item read for the folder', async () => {
    const t = await setup(personReplies(8), null, ME, { p1: [at(9)] });
    const ws = workspaceFor(t.cwd);
    t.out.length = 0;
    // A reply of 09:00 UTC is the stub's answer: the marker for the item is set to it.
    expect(await run(['posts', 'reply', 'p1', 'done', '--workspace', ws], t.io)).toBe(EXIT.ok);
    t.close();
    const marks = JSON.parse(fs.readFileSync(path.join(t.home, 'cli-inbox.json'), 'utf8')) as Record<string, { readTo: string }>;
    expect(Object.entries(marks).filter(([k]) => k.endsWith(`|${ws}|item:p1`)).map(([, v]) => v.readTo)).toEqual([at(9)]);
  });
});

describe('the origin a post sends', () => {
  it('records the harness session apart from the session --status done settles', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'h-1' };
    const o = originFor(env, '/tmp/x', { withHarnessSession: true });
    expect(o.harnessSession).toBe('h-1');
    expect(o.session).toBeUndefined();
    expect(originFor({ ...env, HUMANCTL_SESSION: 's' }, '/tmp/x', { withHarnessSession: true })).toMatchObject({ session: 's', harnessSession: 'h-1' });
    expect(originFor({ CODEX_THREAD_ID: 't-9' }, '/tmp/x', { withHarnessSession: true }).harnessSession).toBe('t-9');
    expect(originFor(env, '/tmp/x').harnessSession).toBeUndefined();
  });
});
