// boards group, rename and merge, with real processes: the server on an ephemeral loopback port with a temp data
// folder and the CLI with an agent token. HOME is a temp folder; nothing reads or writes ~/.humanctl or contacts the
// live server.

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

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-groups-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
let srv: ChildProcessWithoutNullStreams;
let url = '';

function cli(args: string[]): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const api = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(`${url}${p}`, { method, headers: person, ...(body ? { body: JSON.stringify(body) } : {}) });
  return (await r.json()) as Record<string, unknown>;
};
type Card = { id: string; vote: string | null; note: string | null };
const cardsOf = (v: Record<string, unknown>) => (v.cardList as Card[]).map((c) => [c.id, c.vote, c.note]);
const board = (title: string, ids: string[]) => ({
  meta: { title, voterMode: 'solo' },
  sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: ids.map((id, i) => ({ id, n: i + 1, title: id, statement: id })) }] }],
});
const putBoard = (id: string, title: string, ids: string[]) => {
  const file = path.join(home, `${id}.json`);
  fs.writeFileSync(file, JSON.stringify(board(title, ids)));
  const r = cli(['boards', 'put', file, '--id', id]);
  expect(r.status, r.err).toBe(0);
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

describe('boards group, rename, merge', () => {
  it('groups and ungroups, and renames without touching an answer', async () => {
    putBoard('g-one', 'Part one', ['c1', 'c2']);
    putBoard('g-two', 'Part two', ['d1']);
    await api('PUT', '/api/boards/g-one/votes/c1', { v: 'agree' });
    const g = cli(['boards', 'group', 'g-two', '--first', 'g-one']);
    expect(g.status, g.err).toBe(0);
    expect(JSON.parse(g.out)).toEqual({ ok: true, boardId: 'g-two', group: 'g-one' });
    const rows = (await api('GET', '/api/boards')).boards as Array<{ boardId: string; group: string | null }>;
    expect(Object.fromEntries(rows.map((b) => [b.boardId, b.group]))).toMatchObject({ 'g-one': null, 'g-two': 'g-one' });
    const r = cli(['boards', 'rename', 'g-one', 'Part 1: the long one']);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ title: 'Part 1: the long one', was: 'Part one' });
    const view = await api('GET', '/api/boards/g-one');
    expect(view).toMatchObject({ title: 'Part 1: the long one', voted: 1 });
    expect(JSON.parse(cli(['boards', 'group', 'g-two', '--clear']).out).group).toBeNull();
  }, 60_000);

  it('merges one board into another and keeps the answers', async () => {
    putBoard('m-main', 'Main', ['a1']);
    putBoard('m-dup', 'Dup', ['b1', 'b2']);
    await api('PUT', '/api/boards/m-dup/votes/b1', { v: 'agree' });
    await api('PUT', '/api/boards/m-dup/notes/b2', { text: 'keep me' });
    const m = cli(['boards', 'merge', 'm-main', 'm-dup']);
    expect(m.status, m.err).toBe(0);
    expect(JSON.parse(m.out)).toMatchObject({ sitting: 2, cards: 2, votes: 1, notes: 0, pins: 1 });
    const view = await api('GET', '/api/boards/m-main');
    expect(cardsOf(view)).toEqual([['a1', null, null], ['b1', 'agree', null], ['b2', null, 'keep me']]);
    const dup = await api('GET', '/api/boards/m-dup?hidden=1');
    expect(cardsOf(dup)).toEqual([['b1', 'agree', null], ['b2', null, 'keep me']]);
  }, 60_000);

  it('stops on a bad call', () => {
    expect(cli(['boards', 'group', 'g-one']).status).toBe(2);
    expect(cli(['boards', 'group', 'g-one', '--first', 'g-one', '--clear']).status).toBe(2);
    expect(cli(['boards', 'merge', 'g-one']).status).toBe(2);
    expect(cli(['boards', 'rename', 'g-one']).status).toBe(2);
  }, 60_000);
});
