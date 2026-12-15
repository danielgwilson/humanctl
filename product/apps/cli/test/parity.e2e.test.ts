// Run compatibility forms against a server on an ephemeral port and a temporary home.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { hueOf } from '@humanctl/board/hue';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-parity-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };

let srv: ChildProcessWithoutNullStreams;
let url = '';
let ws = '';
const cli = (args: string[], input = '', extra: Record<string, string> = {}, cwd = home) => spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env: { ...env, ...extra }, cwd, input, encoding: 'utf8', timeout: 30_000 });
const out = (r: { stdout: string }) => JSON.parse(r.stdout) as Record<string, unknown>;

beforeAll(async () => {
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  url = (JSON.parse(await new Promise<string>((r) => readline.createInterface({ input: srv.stdout }).once('line', r))) as { listening: string }).listening;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  const { token } = (await (await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'parity-box', scopes: ['post', 'board.put', 'answers.read', 'feed.read'] }) })).json()) as { token: string };
  expect(cli(['config', '--server', url, '--token-stdin'], token).status).toBe(0);
  const p = out(cli(['post', 'Audit post', '--id', 'ap1', '--summary', 'It works.']));
  ws = String(p.workspace);
  fs.writeFileSync(path.join(home, 'shot.png'), PNG);
}, 60_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) { const done = new Promise((r) => srv.once('exit', r)); srv.kill('SIGTERM'); await done; }
  fs.rmSync(home, { recursive: true, force: true });
});

describe("today's forms the audit found different", () => {
  it('stops today\'s older names with today\'s line, exit 1, and posts nothing', async () => {
    const cases: [string[], string, Record<string, string>?][] = [
      [['post', 'update', 'ap1', '--summary', 'x'], 'humanctl post update is now humanctl posts update.'],
      [['hub', 'status'], 'humanctl hub status is now humanctl feed.'],
      [['note', 'Hello'], 'humanctl note is now humanctl post "message" [--status review|blocked|done] [--attach file].'],
      [['board', 'list'], 'humanctl board list is now humanctl boards list.'],
      [['feed', '--hub', 'http://x'], '--hub is now --server.'],
      [['feed'], 'HUMANCTL_HUB_URL is now HUMANCTL_SERVER; rename it where it is set.', { HUMANCTL_HUB_URL: 'http://x' }],
    ];
    for (const [argv, line, extra] of cases) {
      const r = cli(argv, '', extra);
      expect([r.status, r.stderr.trim()], argv.join(' ')).toEqual([1, line]);
    }
    const feed = (await (await fetch(`${url}/api/feed`, { headers: person })).json()) as { items: { id: string }[] };
    expect(feed.items.map((i) => i.id)).toEqual(['ap1']);
  }, 60_000);

  it('prints today\'s kinds and keys: follow and inbox events, feed and feed list', async () => {
    const follow = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'feed', 'follow', '--once', '--timeout', '20'], { env, cwd: home });
    const lines = readline.createInterface({ input: follow.stdout })[Symbol.asyncIterator]();
    await new Promise((r) => setTimeout(r, 2500));
    await fetch(`${url}/api/posts/parity-box/${ws}/ap1/replies`, { method: 'POST', headers: person, body: JSON.stringify({ text: 'first reply' }) });
    const change = JSON.parse(String((await lines.next()).value)) as Record<string, unknown>;
    expect(change).toMatchObject({ event: 'change', kind: 'reply', human: true, text: 'first reply', item: { type: 'post', id: 'ap1' }, cursor: expect.any(String) });
    const inbox = out(cli(['inbox'])) as { items: Record<string, unknown>[] };
    expect(inbox.items[0]).toMatchObject({ kind: 'reply', cursor: expect.any(String), text: 'first reply' });
    const status = out(cli(['feed']));
    expect(Object.keys(status)).toEqual(expect.arrayContaining(['url', 'counts', 'origins', 'queue', 'fleet', 'server', 'needsYou']));
    expect(status.counts).toMatchObject({ needsYou: 0, blocked: 0, decide: 0, needsWords: 0, review: 0 });
    const list = out(cli(['feed', 'list']));
    expect(list).toMatchObject({ url, posts: 1, feed: [{ type: 'post', id: 'ap1', host: 'parity-box', workspace: ws, title: 'Audit post', needsYou: false, replies: 1 }] });
  }, 60_000);

  it('hides and shows this machine\'s post, board and source, and lists them', async () => {
    expect(out(cli(['hide', 'ap1']))).toMatchObject({ ok: true, line: 'hidden: post ap1' });
    expect((await fetch(`${url}/api/posts/parity-box/${ws}/ap1`, { headers: person })).status).toBe(403);
    expect(out(cli(['hide', '--source', '--repo', 'kiln']))).toMatchObject({ line: 'hidden: source repo=kiln on this machine' });
    const list = out(cli(['hide', '--list'])) as { lines: string[] };
    expect(list.lines).toEqual(['1 hidden item, 0 waiting on the human', 'source  repo=kiln host=parity-box  (0 posts, 0 boards)', expect.stringMatching(/^post +ap1 +Audit post$/)]);
    expect(out(cli(['unhide', 'ap1']))).toMatchObject({ line: 'shown: post ap1' });
    expect((await fetch(`${url}/api/posts/parity-box/${ws}/ap1`, { headers: person })).status).toBe(200);
    expect(cli(['hide', 'lock']).status).toBe(2);
  }, 60_000);

  it('puts an artifact as today\'s skill teaches, for post --artifact', async () => {
    const put = cli(['artifact', 'put', 'shot.png', '--title', 'The shot', '--kind', 'preview']);
    expect(put.status, put.stderr).toBe(0);
    expect(out(put)).toMatchObject({ ok: true, artifact: { id: 'shot', title: 'The shot', kind: 'image' }, hub: { pushed: true, url } });
    expect(put.stderr).toMatch(/--kind is not kept by this server/);
    expect(cli(['post', 'With the shot', '--id', 'ap2', '--artifact', 'shot']).status).toBe(0);
    const view = (await (await fetch(`${url}/api/posts/parity-box/${ws}/ap2`, { headers: person })).json()) as { blocks: unknown[] };
    expect(view.blocks).toEqual([{ type: 'image', path: 'shot' }]);
    expect(cli(['artifact', 'list']).status).toBe(2);
  }, 60_000);

  it('takes init and status as today\'s scripts run them', () => {
    expect([cli(['init']).status, out(cli(['init'])).ok]).toEqual([0, true]);
    const s = cli(['status', '--json']);
    expect([s.status, s.stderr]).toEqual([1, expect.stringMatching(/feed list --needs-you/)]);
  });

  it('runs tokens and serve through the server\'s own command on this machine', async () => {
    const list = cli(['tokens', 'list', '--dir', data]);
    expect(list.status, list.stderr).toBe(0);
    expect((out(list).tokens as { host: string }[]).map((x) => x.host)).toEqual(['parity-box']);
    const made = cli(['tokens', 'new', '--host', 'second-box', '--dir', data]);
    expect(made.status, made.stderr).toBe(0);
    expect(out(made)).toMatchObject({ host: 'second-box', token: expect.stringMatching(/^hct_/) });
    expect(out(cli(['tokens', 'revoke', 'second-box', '--dir', data]))).toMatchObject({ ok: true, tokens: [{ host: 'second-box', revokedAt: expect.any(String) }] });
    expect(cli(['serve', 'some-folder']).status).toBe(1);
    // serve: a second server on its own data folder and an ephemeral port, through the CLI.
    const data2 = path.join(home, 'data2');
    expect(spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data2, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env }).status).toBe(0);
    const served = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'serve', '--bind', '127.0.0.1', '--port', '0', '--dir', data2], { env, cwd: home });
    const first = JSON.parse(await new Promise<string>((r) => readline.createInterface({ input: served.stdout }).once('line', r))) as { listening: string; data: string };
    expect(first).toMatchObject({ listening: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/), data: data2 });
    const done = new Promise((r) => served.once('exit', r));
    served.kill('SIGTERM');
    await done;
  }, 60_000);

  it("answers boards queue as today's: the queue, up next with each stint's board, and today's lines", () => {
    const board = { meta: { title: 'Queue board', voterMode: 'solo' }, sections: [{ id: 's', title: 'Pick names', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }] }] }] };
    fs.writeFileSync(path.join(home, 'queue-board.json'), JSON.stringify(board));
    expect(cli(['boards', 'put', 'queue-board.json', '--id', 'pq', '--repo', 'pottery']).status).toBe(0);
    const r = cli(['boards', 'queue', '--stints', '3']);
    expect(r.status, r.stderr).toBe(0);
    const o = out(r) as { queue: Array<Record<string, unknown>>; run: { stints: Array<Record<string, unknown>> }; scope: unknown; lines: string[]; url: string };
    expect(o).toMatchObject({ ok: true, url, scope: { host: 'parity-box' } });
    expect(o.queue.find((q) => q.id === 'pq')).toEqual({ id: 'pq', title: 'Queue board', url: '/taste/pq/', waiting: 2, cards: 2, voted: 0, round: 1, rounds: 1, repo: 'pottery' });
    const stint = o.run.stints.find((s) => s.boardId === 'pq');
    expect(stint).toMatchObject({ board: 'pq', boardId: 'pq', project: 'pottery', todo: 2, section: { title: 'Pick names' }, url: '/taste/pq?run=c1,c2' });
    // Today's hue: the repo's color (runHue(b.repo)), by the page's own function (the same hash and hues).
    expect([stint!.hue, stint!.hue]).toEqual([hueOf('pottery'), expect.not.stringMatching(/^gray$/)]);
    expect(o.run.stints.length).toBeLessThanOrEqual(3);
    expect(o.lines[0]).toBe('covers only the boards parity-box put: this machine reaches the server with a token scoped to it');
    expect(o.lines).toEqual(expect.arrayContaining([
      expect.stringMatching(/^ {2}\d {2}pq +2 to go {2}Queue board$/),
      expect.stringMatching(/^up next, one section of one board at a time \(\d+ cards on \d+ boards?\):$/),
      expect.stringMatching(new RegExp(`^ {2}\\d {2}pq +2 cards {2}Pick names +${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/taste/pq\\?run=c1,c2$`)),
    ]));
  }, 60_000);

  it("lists in a folder's session-start hook only the votes on boards put from that folder, as today's", async () => {
    // Today's vote changes carried the board's feed post as their item (lib/hub-taste.ts boardLogChange), and the hook
    // kept this folder's items (bin/inbox-commands.ts:64).
    const board = (title: string) => JSON.stringify({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] });
    const wheel = path.join(home, 'wheel'); const glaze = path.join(home, 'glaze');
    for (const [dir, id] of [[wheel, 'vk'], [glaze, 'vg']] as const) {
      fs.mkdirSync(dir, { recursive: true });
      const put = cli(['boards', 'put', '-', '--id', id], board(id), {}, dir);
      expect(put.status, put.stderr).toBe(0);
      const v = await fetch(`${url}/api/boards/${id}/votes/c1`, { method: 'PUT', headers: person, body: JSON.stringify({ v: 'agree' }) });
      expect(v.status, await v.text()).toBe(200);
    }
    const hook = (dir: string): string => {
      const r = cli(['inbox', '--json', '--hook', 'claude'], '', {}, dir);
      expect(r.status, r.stderr).toBe(0);
      return (JSON.parse(r.stdout) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    };
    const inWheel = hook(wheel);
    // Accept both the full vote summary and the earlier short form.
    expect(inWheel).toMatch(/(board|board) vk\b/);
    expect(inWheel).not.toMatch(/(board|board) vg\b/);
    const inGlaze = hook(glaze);
    expect(inGlaze).toMatch(/(board|board) vg\b/);
    expect(inGlaze).not.toMatch(/(board|board) vk\b/);
    // The vote's item is the board's feed post, in the folder that put it.
    const items = (out(cli(['inbox'], '', {}, wheel)) as { items: Array<{ kind: string; item?: { id: string } }> }).items;
    expect(items.filter((c) => c.kind === 'vote').map((c) => c.item?.id)).toEqual(['board-vk']);
  }, 60_000);

  it("sends the agent's session on a board put, for grouping on Taste, and keeps it off posts and the board's card", async () => {
    const board = (id: string) => JSON.stringify({ meta: { title: id, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] });
    const summary = async (id: string): Promise<Record<string, unknown>> =>
      ((await (await fetch(`${url}/api/boards`, { headers: person })).json()) as { boards: Array<Record<string, unknown>> }).boards.find((b) => b.boardId === id)!;
    expect(cli(['boards', 'put', '-', '--id', 'sess-cc'], board('sess-cc'), { CLAUDE_CODE_SESSION_ID: 'cc-session-1' }).status).toBe(0);
    expect(await summary('sess-cc')).toMatchObject({ session: 'cc-session-1' });
    expect(cli(['boards', 'put', '-', '--id', 'sess-codex'], board('sess-codex'), { CODEX_THREAD_ID: 'codex-thread-9' }).status).toBe(0);
    expect(await summary('sess-codex')).toMatchObject({ session: 'codex-thread-9' });
    // HUMANCTL_SESSION (today's) comes first; a put with none has no session.
    expect(cli(['boards', 'put', '-', '--id', 'sess-own'], board('sess-own'), { CLAUDE_CODE_SESSION_ID: 'cc-session-1', HUMANCTL_SESSION: 'mine' }).status).toBe(0);
    expect(await summary('sess-own')).toMatchObject({ session: 'mine' });
    expect(cli(['boards', 'put', '-', '--id', 'sess-none'], board('sess-none')).status).toBe(0);
    expect((await summary('sess-none')).session).toBeNull();
    // The board's feed card and a post sent in the same session carry no harness session: a post's session settles
    // that session's waiting posts.
    const card = (await (await fetch(`${url}/api/posts/parity-box/${ws}/board-sess-cc`, { headers: person })).json()) as { origin: Record<string, unknown> };
    expect(card.origin.session ?? null).toBeNull();
    const p = out(cli(['post', 'Session post', '--id', 'sess-post', '--summary', 'x'], '', { CLAUDE_CODE_SESSION_ID: 'cc-session-1' }));
    const post = (await (await fetch(`${url}/api/posts/parity-box/${String(p.workspace)}/sess-post`, { headers: person })).json()) as { origin: Record<string, unknown> };
    expect(post.origin.session ?? null).toBeNull();
  }, 60_000);
});
