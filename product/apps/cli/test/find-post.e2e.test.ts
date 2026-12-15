// humanctl posts replies, reply, update and ask get find a post id in another folder of this host.
// Real server on an ephemeral loopback port and a real CLI process; HOME is a temp folder, nothing reads ~/.humanctl.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = fileURLToPathSafe(import.meta.resolve('@humanctl/server/main'));
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

function fileURLToPathSafe(u: string): string { return new URL(u).pathname; }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-e2e-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close gives each of the test's requests its own socket. spawnSync blocks this process's event loop
// while the CLI runs, so fetch's idle-socket timer cannot fire and fetch can reuse a socket just as the server shuts
// it: the server shuts an idle socket after 6 s (Node 24's keepAliveTimeout plus keepAliveTimeoutBuffer), and a
// request sent then fails with UND_ERR_SOCKET "other side closed" (main's CI at c6a8d62, after the third test's
// run of CLI calls).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };

let srv: ChildProcessWithoutNullStreams;
let url = '';

function cli(args: string[], stdin = ''): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, input: stdin, encoding: 'utf8', timeout: 30_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}


beforeAll(async () => {
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  const first = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 20_000);
    readline.createInterface({ input: srv.stdout }).once('line', (l) => { clearTimeout(t); resolve(l); });
    srv.once('exit', (code) => reject(new Error(`server exited ${String(code)}`)));
  });
  url = (JSON.parse(first) as { listening: string }).listening;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(url).not.toMatch(/:(4746|4748)$/);
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) {
    const done = new Promise((r) => srv.once('exit', r));
    srv.kill('SIGTERM');
    await done;
  }
  fs.rmSync(home, { recursive: true, force: true });
});


const dirOf = (name: string): string => { const d = path.join(home, name); fs.mkdirSync(d, { recursive: true }); return d; };
function inDir(cwd: string, args: string[], stdin = ''): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd, input: stdin, encoding: 'utf8', timeout: 30_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const doc = (title: string): string => JSON.stringify({ title, blocks: [{ type: 'text', text: 'body' }] });

describe('a post id from another folder', () => {
  it('finds it in the current folder, in one other folder, in two, and in none', async () => {
    const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'agent-box', scopes: ['post', 'answers.read'] }) });
    const { token } = (await issued.json()) as { token: string };
    expect(cli(['config', '--server', url, '--token-stdin'], token).status).toBe(0);

    const a = dirOf('folder-a');
    const b = dirOf('folder-b');
    const elsewhere = dirOf('elsewhere');

    // Current folder: the post made here is found here, and nothing is said about folders.
    expect(inDir(a, ['post', '-', '--id', 'mine'], doc('Mine')).status).toBe(0);
    const here = inDir(a, ['posts', 'replies', 'mine']);
    expect(here.status, here.err).toBe(0);
    expect(here.err).toBe('');

    // One other folder: used, and the folder is named on stderr.
    const one = inDir(elsewhere, ['posts', 'replies', 'mine']);
    expect(one.status, one.err).toBe(0);
    expect(one.err).toMatch(/mine is in folder folder-a-[0-9a-f]{6}, not elsewhere-[0-9a-f]{6}/);
    expect(JSON.parse(one.out)).toMatchObject({ ok: true, id: 'mine', workspace: expect.stringMatching(/^folder-a-/) });
    const read = inDir(elsewhere, ['posts', 'get', 'mine']);
    expect(read.status, read.err).toBe(0);
    expect(JSON.parse(read.out)).toMatchObject({ title: 'Mine', body: null, blocks: [{ type: 'text', text: 'body' }], replies: [] });
    const replied = inDir(elsewhere, ['posts', 'reply', 'mine', 'hello']);
    expect(replied.status, replied.err).toBe(0);
    expect(JSON.parse(replied.out)).toMatchObject({ ok: true, workspace: expect.stringMatching(/^folder-a-/) });
    const upd = inDir(elsewhere, ['posts', 'update', 'mine', '--summary', 'changed']);
    expect(upd.status, upd.err).toBe(0);
    expect(JSON.parse(upd.out)).toMatchObject({ workspace: expect.stringMatching(/^folder-a-/) });
    // --workspace still wins and is not looked up.
    const named = inDir(elsewhere, ['posts', 'replies', 'mine', '--workspace', 'nowhere']);
    expect(named.status).toBe(1);
    expect(named.err).toContain('no such post');

    // Two folders: exit 1 and each --workspace value to pass.
    expect(inDir(b, ['post', '-', '--id', 'mine'], doc('Mine too')).status).toBe(0);
    const two = inDir(elsewhere, ['posts', 'replies', 'mine']);
    expect(two.status).toBe(1);
    expect(two.out).toBe('');
    expect(two.err).toMatch(/mine is in 2 folders/);
    const ambiguous = inDir(elsewhere, ['posts', 'get', 'mine']);
    expect(ambiguous.status).toBe(1);
    expect(ambiguous.out).toBe('');
    const exact = inDir(b, ['posts', 'get', JSON.parse(read.out).key]);
    expect(exact.status, exact.err).toBe(0);
    expect(JSON.parse(exact.out)).toMatchObject({ title: 'Mine', summary: 'changed', replies: [{ text: 'hello' }] });
    expect(two.err).toMatch(/--workspace folder-a-[0-9a-f]{6}\n\s+--workspace folder-b-[0-9a-f]{6}/);
    // The current folder still wins when it is one of the two.
    expect(inDir(a, ['posts', 'replies', 'mine']).status).toBe(0);

    // None: today's message.
    const none = inDir(elsewhere, ['posts', 'replies', 'ghost']);
    expect(none.status).toBe(1);
    expect(none.err).toContain('no such post');
  }, 60_000);

  it('finds an ask from another folder with ask get', async () => {
    const a = dirOf('ask-a');
    const elsewhere = dirOf('ask-elsewhere');
    const made = inDir(a, ['ask', 'create', '--title', 'Ship it', '--prompt', 'Ship?', '--option', 'yes|Yes', '--option', 'no|No', '--id', 'ship-it', '--json']);
    expect(made.status, made.err).toBe(0);
    const got = inDir(elsewhere, ['ask', 'get', 'ship-it']);
    expect(got.status, got.err).toBe(0);
    expect(got.err).toMatch(/ship-it is in folder ask-a-[0-9a-f]{6}/);
    expect(JSON.parse(got.out)).toMatchObject({ id: 'ship-it' });
    const post = inDir(elsewhere, ['posts', 'get', 'ship-it', '--type', 'ask']);
    expect(post.status, post.err).toBe(0);
    expect(JSON.parse(post.out)).toMatchObject({ id: 'ship-it', kind: 'post', needsYou: true });
  }, 60_000);

  it('finds it for wait, hide, pin, save, snooze and their undo verbs', async () => {
    const a = dirOf('mark-a');
    const elsewhere = dirOf('mark-elsewhere');
    expect(inDir(a, ['post', '-', '--id', 'marked'], doc('Marked')).status).toBe(0);
    const verbs: string[][] = [
      ['hide', 'marked'],
      ['pin', 'marked'], ['unpin', 'marked'], ['save', 'marked'], ['unsave', 'marked'],
      ['snooze', 'marked', '--until', '2h'], ['unsnooze', 'marked'],
    ];
    for (const v of verbs) {
      // Current folder: no folder line.
      const here = inDir(a, v);
      expect(here.status, `${v.join(' ')} here: ${here.err}`).toBe(0);
      expect(here.err).not.toContain('is in folder');
      // Another folder: found and named.
      const there = inDir(elsewhere, v);
      expect(there.status, `${v.join(' ')} there: ${there.err}`).toBe(0);
      expect(there.err).toMatch(/marked is in folder mark-a-[0-9a-f]{6}, not mark-elsewhere-[0-9a-f]{6}/);
      // Unknown id: no such post.
      const none = inDir(elsewhere, [v[0]!, 'ghost', ...v.slice(2)]);
      expect(none.status, `${v.join(' ')} ghost`).not.toBe(0);
      expect(none.err).toMatch(/no such (post|item)/);
    }
    // unhide needs a hidden post.
    const unhid = inDir(elsewhere, ['unhide', 'marked']);
    expect(unhid.status, unhid.err).toBe(0);
    expect(unhid.err).toMatch(/marked is in folder mark-a-/);
    const pinned = inDir(elsewhere, ['pin', 'marked']);
    expect(JSON.parse(pinned.out)).toMatchObject({ ok: true, workspace: expect.stringMatching(/^mark-a-/) });
    const waited = inDir(elsewhere, ['wait', '--post', 'marked', '--timeout', '1']);
    expect(waited.err).toMatch(/marked is in folder mark-a-/);
    const waitNone = inDir(elsewhere, ['wait', '--post', 'ghost', '--timeout', '1']);
    expect(waitNone.err).not.toContain('is in folder');
  }, 120_000);
});
