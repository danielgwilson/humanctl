// The channel adapter: the change-to-message mapping, the MCP handshake and push over a fake stream, and the
// registration in ~/.claude.json. No server, no network, a temp HOME.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Change } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { channelCommand, channelStatus } from '../src/channel/register.ts';
import { serveChannel, type ChannelState } from '../src/channel/server.ts';
import { toChannelMessage } from '../src/channel/message.ts';
import { describe as describeNotice, type Notice } from '../src/notices.ts';
import { workspaceFor } from '../src/origin.ts';
import type { Io } from '../src/io.ts';
import { doctorCommand } from '../src/commands/setup.ts';

const base = { seq: 7, ts: '2026-12-07T10:00:00.000Z', human: true, id: 'ev_1' };
const item = { type: 'post' as const, host: 'studio', workspace: 'app-1a2b', id: 'p1' };
const c = (x: Omit<Change, 'seq' | 'ts' | 'human' | 'id'> & { human?: boolean; seq?: number }): Change => ({ ...base, ...x });

const notice = (counts: Partial<Notice['counts']>): Notice => ({ kind: 'post', id: 'p1', host: 'studio', workspace: 'app-1a2b', counts: { replies: 0, reactions: 0, answers: 0, votes: 0, notes: 0, cardsVoted: 0, ...counts }, lastVoteAt: null, lastAt: '2026-12-07T10:00:00.000Z' });

describe('toChannelMessage', () => {
  it('maps a notice to the item, who, the counts and the command that reads the words', () => {
    const n = notice({ replies: 2 });
    expect(toChannelMessage(n, describeNotice(n, Date.now(), 'Fix it', null))).toEqual({
      content: 'post "Fix it": 2 replies. Read: humanctl posts replies post:studio/app-1a2b/p1',
      meta: { item: 'p1', thread: 'post:studio/app-1a2b/p1', item_type: 'post', from: 'person', replies: '2', answers: '0', votes: '0', notes: '0', read: 'humanctl posts replies post:studio/app-1a2b/p1', at: '2026-12-07T10:00:00.000Z' },
    });
  });
  it('sends nothing for a notice of reactions only, and uses identifier meta keys', () => {
    const r = notice({ reactions: 3 });
    expect(toChannelMessage(r, describeNotice(r, Date.now(), null, null))).toBeNull();
    const a = notice({ answers: 1 });
    const m = toChannelMessage(a, describeNotice(a, Date.now(), null, null))!;
    expect(Object.keys(m.meta).every((k) => /^[A-Za-z0-9_]+$/.test(k))).toBe(true);
  });
});

function tmpHome(): string { return fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-channel-')); }

/** A /api/stream that says hello then sends `events`, then stays open until aborted. */
function fakeFetch(events: Change[]): typeof fetch {
  return ((u: unknown, init?: RequestInit) => {
    if (!String(u).includes('/api/stream')) return Promise.resolve(new Response('{}', { status: 500 }));
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(ctl) {
        ctl.enqueue(enc.encode(`event: hello\ndata: ${JSON.stringify({ cursor: '1', resumed: false })}\n\n`));
        for (const e of events) ctl.enqueue(enc.encode(`event: change\nid: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`));
        init?.signal?.addEventListener('abort', () => ctl.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return Promise.resolve(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
  }) as typeof fetch;
}

function io(home: string, f: typeof fetch, cwd = home): { io: Io; out: string[]; err: string[] } {
  const out: string[] = []; const err: string[] = [];
  return { out, err, io: { env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: 't', PATH: '' }, cwd, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve(''), fetch: f } };
}

describe('serveChannel', () => {
  it("answers initialize as a channel, then pushes this folder's activity as one debounced notice", async () => {
    const home = tmpHome();
    const here = { ...item, workspace: workspaceFor(home) };
    const events = [c({ kind: 'reply.add', item: here, text: 'hello' }), c({ kind: 'reply.add', item: { ...item, workspace: 'elsewhere' }, text: 'not mine', seq: 8 }), c({ kind: 'post.seen', item: here, on: true, seq: 9 }), c({ kind: 'ask.answer', item: here, choice: 'a', seq: 10 })];
    const t = io(home, fakeFetch(events));
    let release: () => void = () => undefined;
    const closed = new Promise<void>((r) => { release = r; });
    const lines = (async function* () {
      yield JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2' } } });
      yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
      yield JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' });
      yield JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
      await closed;
    })();
    const state: ChannelState = { connected: false, gaps: 0, sent: 0 };
    const done = serveChannel(t.io, lines, (l) => t.out.push(l), state, { quietMs: 50, everyMs: 1000, tickMs: 20 });
    for (let i = 0; i < 100 && state.sent < 1; i++) await new Promise((r) => setTimeout(r, 10));
    release();
    expect(await done).toBe(0);
    expect(state.connected).toBe(true);
    const msgs = t.out.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(msgs[0]).toMatchObject({ id: 1, result: { protocolVersion: '2025-06-18', capabilities: { experimental: { 'claude/channel': {} } } } });
    expect(msgs.find((m) => m.id === 2)).toMatchObject({ result: {} });
    expect(msgs.find((m) => m.id === 3)).toMatchObject({ error: { code: -32601 } });
    const pushed = msgs.filter((m) => m.method === 'notifications/claude/channel');
    expect(msgs[0]).toMatchObject({ result: { instructions: expect.stringContaining('posts reply <thread>') } });
    expect(pushed[0]).toMatchObject({ params: { meta: { thread: `post:studio/${here.workspace}/p1` } } });
    expect(pushed.map((m) => (m.params as { content: string }).content)).toEqual([`post "p1": 1 reply, 1 answer. Read: humanctl posts replies post:studio/${here.workspace}/p1 --answer`]);
    expect(pushed).toHaveLength(1);
    expect(msgs.every((m) => m.jsonrpc === '2.0')).toBe(true);
  });
});

describe('a refused stream', () => {
  it('ends the server with exit 1 instead of answering pings on a dead channel', async () => {
    const home = tmpHome();
    const refuse = (() => Promise.resolve(new Response('{}', { status: 401 }))) as typeof fetch;
    const t = io(home, refuse);
    const lines = (async function* () {
      yield JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' });
      await new Promise(() => undefined);
    })();
    expect(await serveChannel(t.io, lines, (l) => t.out.push(l))).toBe(1);
    expect(t.err.join('\n')).toContain('channel is stopping');
  });
});

describe('channel install with claude on PATH', () => {
  it('registers and removes through claude mcp, and leaves ~/.claude.json to it', async () => {
    const home = tmpHome();
    const bin = path.join(home, 'bin');
    fs.mkdirSync(bin);
    const log = path.join(home, 'claude.log');
    fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`, { mode: 0o755 });
    const t = io(home, fakeFetch([]));
    t.io.env = { ...t.io.env, PATH: bin };
    expect(await channelCommand(['install'], t.io)).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toMatch(/^mcp add-json --scope user humanctl \{.*"args":\["channel","serve"\]/);
    expect(JSON.parse(t.out.at(-1)!)).toMatchObject({ state: expect.stringContaining('registered'), via: 'claude mcp' });
    expect(fs.existsSync(path.join(home, '.claude.json'))).toBe(false);
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { humanctl: { type: 'stdio', command: 'old', args: ['channel', 'serve'] } } }));
    expect(await channelCommand(['uninstall'], t.io)).toBe(0);
    expect(fs.readFileSync(log, 'utf8')).toContain('mcp remove --scope user humanctl');
    expect(JSON.parse(t.out.at(-1)!)).toMatchObject({ state: 'removed', via: 'claude mcp' });
  });

  it('stops with claude\'s own message when it fails', async () => {
    const home = tmpHome();
    const bin = path.join(home, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho nope >&2\nexit 1\n', { mode: 0o755 });
    const t = io(home, fakeFetch([]));
    t.io.env = { ...t.io.env, PATH: bin };
    expect(await channelCommand(['install'], t.io)).toBe(1);
    expect(t.err.join('\n')).toContain('nope');
  });
});

describe('channel install', () => {
  it('registers, is idempotent, keeps the rest of ~/.claude.json, and uninstalls', async () => {
    const home = tmpHome();
    const file = path.join(home, '.claude.json');
    fs.writeFileSync(file, JSON.stringify({ numStartups: 3, mcpServers: { other: { type: 'stdio', command: 'x' } } }), { mode: 0o600 });
    fs.chmodSync(file, 0o600);
    const t = io(home, fakeFetch([]));
    expect(channelStatus(t.io).state).toBe('not registered');
    expect(await channelCommand(['install'], t.io)).toBe(0);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { numStartups: number; mcpServers: Record<string, { args: string[] }> };
    expect(doc.numStartups).toBe(3);
    expect(JSON.parse(t.out.at(-1)!)).toMatchObject({ via: 'direct write' });
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.statSync(`${file}.bak-humanctl`).mode & 0o777).toBe(0o600);
    expect(doc.mcpServers.other).toBeDefined();
    expect(doc.mcpServers.humanctl!.args).toEqual(['channel', 'serve']);
    expect(fs.existsSync(`${file}.bak-humanctl`)).toBe(true);
    expect(channelStatus(t.io).state).toBe('registered');
    expect(await channelCommand(['install'], t.io)).toBe(0);
    expect(t.out.at(-1)).toContain('already registered');
    expect(await channelCommand(['uninstall'], t.io)).toBe(0);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.humanctl).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.other).toBeDefined();
  });

  it('preserves unrelated channel settings and never echoes malformed content', async () => {
    const home = tmpHome();
    const file = path.join(home, '.claude.json');
    const t = io(home, fakeFetch([]));
    for (const text of ['null', '{"mcpServers":[]}', '{"mcpServers":{"humanctl":{"command":"other"}}}', '{"private-value":broken}']) {
      fs.writeFileSync(file, text);
      for (const verb of ['install', 'uninstall']) expect(await channelCommand([verb], t.io)).toBe(1);
      expect(fs.readFileSync(file, 'utf8')).toBe(text);
      expect(t.err.join('')).not.toContain('private-value');
    }
  });

  it('does not touch an unreadable ~/.claude.json', async () => {
    const home = tmpHome();
    fs.writeFileSync(path.join(home, '.claude.json'), '{ nope');
    const t = io(home, fakeFetch([]));
    expect(await channelCommand(['install'], t.io)).toBe(1);
    expect(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).toBe('{ nope');
  });

  it('doctor reports it missing as info, and registered with a command that does not resolve', async () => {
    const home = tmpHome();
    const t = io(home, fakeFetch([]));
    // No server or token: doctor stops at the config check, after the channel one.
    t.io.env = { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), PATH: '' };
    await doctorCommand([], t.io, null);
    expect(t.out.join('\n')).toMatch(/"name":"channel","ok":true,"warn":false,"detail":"optional Claude Code/);
    expect(t.out.join('\n')).not.toMatch(/"fix":"humanctl channel install"/);
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { humanctl: { type: 'stdio', command: '/nope/humanctl', args: ['channel', 'serve'] } } }));
    expect(channelStatus(t.io)).toMatchObject({ state: 'registered', resolves: false });
  });
});
