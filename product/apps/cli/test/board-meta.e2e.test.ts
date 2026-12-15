// boards archive, restore, tag and project, with real processes: the server on an ephemeral loopback port with a
// temp data folder and the CLI with an agent token. HOME is a temp
// folder; nothing reads or writes ~/.humanctl or contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-reput-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
let srv: ChildProcessWithoutNullStreams;
let url = '';

function cli(args: string[]): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}


const put = async (p: string, body: unknown) => {
  const r = await fetch(`${url}${p}`, { method: 'PUT', headers: person, body: JSON.stringify(body) });
  expect(r.status, p).toBe(200);
};
beforeAll(async () => {
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  url = (JSON.parse(await new Promise<string>((r) => readline.createInterface({ input: srv.stdout }).once('line', r))) as { listening: string }).listening;
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'board-box' }) });
  env.HUMANCTL_SERVER = url;
  env.HUMANCTL_TOKEN = ((await issued.json()) as { token: string }).token;
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) { const done = new Promise((r) => srv.once('exit', r)); srv.kill('SIGTERM'); await done; }
  fs.rmSync(home, { recursive: true, force: true });
});

const mini = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One', statement: 'One' }] }] }] });
const make = (id: string): void => {
  const file = path.join(home, `${id}.json`);
  fs.writeFileSync(file, JSON.stringify(mini(id)));
  const r = cli(['boards', 'put', file, '--id', id, '--repo', 'org/repo']);
  expect(r.status, r.err).toBe(0);
};
const ids = (r: { out: string }): string[] => (JSON.parse(r.out).boards as Array<{ boardId: string }>).map((b) => b.boardId);

describe('boards archive, restore, tag, project', () => {
  it('archives out of boards list and restores back; the vote stays', async () => {
    make('meta-a');
    await put('/api/boards/meta-a/votes/c1', { v: 'agree' });
    expect(ids(cli(['boards', 'list']))).toContain('meta-a');
    const a = cli(['boards', 'archive', 'meta-a']);
    expect(a.status, a.err).toBe(0);
    expect(JSON.parse(a.out)).toMatchObject({ ok: true, archived: true });
    expect(ids(cli(['boards', 'list']))).not.toContain('meta-a');
    expect(ids(cli(['boards', 'list', '--archived']))).toContain('meta-a');
    const read = (await (await fetch(`${url}/api/boards/meta-a`, { headers: person })).json()) as { voted: number };
    expect(read.voted).toBe(1);
    expect(cli(['boards', 'restore', 'meta-a']).status).toBe(0);
    expect(ids(cli(['boards', 'list']))).toContain('meta-a');
  }, 60_000);

  it('adds, removes, sets and clears tags', () => {
    make('meta-b');
    const tags = (args: string[]): string[] => { const r = cli(['boards', 'tag', 'meta-b', ...args]); expect(r.status, r.err).toBe(0); return JSON.parse(r.out).tags; };
    expect(tags(['#Hero', 'icons'])).toEqual(['hero', 'icons']);
    expect(tags(['icons', 'dark'])).toEqual(['hero', 'icons', 'dark']);
    expect(tags(['--remove', '#icons'])).toEqual(['hero', 'dark']);
    expect(tags(['--set', 'only'])).toEqual(['only']);
    expect(tags(['--clear'])).toEqual([]);
  }, 60_000);

  it('sets the project, which wins over the repo, and clears it', () => {
    make('meta-c');
    const shown = (): string | null => (JSON.parse(cli(['boards', 'list']).out).boards as Array<{ boardId: string; project: string | null }>).find((b) => b.boardId === 'meta-c')!.project;
    expect(shown()).toBe('org/repo');
    expect(JSON.parse(cli(['boards', 'project', 'meta-c', 'Brand']).out)).toMatchObject({ project: 'Brand', projectSet: 'Brand' });
    expect(shown()).toBe('Brand');
    expect(JSON.parse(cli(['boards', 'project', 'meta-c', '--clear']).out)).toMatchObject({ project: 'org/repo', projectSet: null });
  }, 60_000);

  it('refuses a bad tag, a missing argument and an unknown board without writing', () => {
    make('meta-d');
    const bad = cli(['boards', 'tag', 'meta-d', 'two words']);
    expect(bad.status).not.toBe(0);
    expect(bad.err).toContain('nothing was sent');
    expect(cli(['boards', 'tag', 'meta-d']).status).toBe(2);
    expect(cli(['boards', 'project', 'meta-d']).status).toBe(2);
    expect(cli(['boards', 'archive']).status).toBe(2);
    expect(cli(['boards', 'archive', 'no-such-board']).status).not.toBe(0);
    expect(JSON.parse(cli(['boards', 'list']).out).boards.find((b: { boardId: string }) => b.boardId === 'meta-d')).toMatchObject({ tags: [], archived: false });
  }, 60_000);
});
