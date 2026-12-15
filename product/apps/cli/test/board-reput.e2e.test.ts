// A re-put of a board id that has answers, with real processes: the server on an ephemeral loopback port with a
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
const board = (cards: Array<[string, number]>) => ({
  meta: { title: 'Reput', voterMode: 'solo' },
  sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: cards.map(([id, n]) => ({ id, n, title: id, statement: id })) }] }],
});
let seq = 0;
/** Puts `cards` as a fresh board id, then answers the given cards: a vote on the first, a note on the second. */
async function seeded(cards: Array<[string, number]>, answered: { vote?: string[]; note?: string[] }): Promise<string> {
  const id = `reput-${++seq}`;
  const file = path.join(home, `${id}.json`);
  fs.writeFileSync(file, JSON.stringify(board(cards)));
  const first = cli(['boards', 'put', file, '--id', id]);
  expect(first.status, first.err).toBe(0);
  expect(JSON.parse(first.out).changes).toMatchObject({ existing: false });
  for (const c of answered.vote ?? []) await put(`/api/boards/${id}/votes/${c}`, { v: 'agree' });
  for (const c of answered.note ?? []) await put(`/api/boards/${id}/notes/${c}`, { text: 'a note' });
  return id;
}
const next = (id: string, cards: Array<[string, number]>, ...flags: string[]) => {
  const file = path.join(home, `${id}-next.json`);
  fs.writeFileSync(file, JSON.stringify(board(cards)));
  return cli(['boards', 'put', file, '--id', id, ...flags]);
};
const cardsOf = async (id: string): Promise<string[]> => {
  const r = await fetch(`${url}/api/boards/${id}`, { headers: person });
  return ((await r.json()) as { cardList: Array<{ id: string }> }).cardList.map((c) => c.id);
};
const C12: Array<[string, number]> = [['c1', 1], ['c2', 2]];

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

describe('boards put on an id the server has', () => {
  it('reports no change as an empty list', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const r = next(id, C12);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out).changes).toEqual({ existing: true, added: [], removed: [], renumbered: [], blocked: [] });
  }, 60_000);

  it('adds a card and reports it', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const r = next(id, [...C12, ['c3', 3]]);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out).changes).toMatchObject({ added: [{ id: 'c3', n: 3 }], removed: [], renumbered: [], blocked: [] });
  }, 60_000);

  it('refuses to remove a voted card, sends nothing and names it', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const r = next(id, [['c2', 2], ['c3', 3]]);
    expect(r.status).toBe(1);
    expect(r.out).toBe('');
    expect(r.err).toContain('c1: missing from this board, 1 answer');
    expect(r.err).toContain('nothing was sent');
    expect(await cardsOf(id)).toEqual(['c1', 'c2']);
  }, 60_000);

  it('refuses to remove a card with only a note', async () => {
    const id = await seeded(C12, { note: ['c2'] });
    const r = next(id, [['c1', 1]]);
    expect(r.status).toBe(1);
    expect(r.err).toContain('c2: missing from this board, 1 answer');
  }, 60_000);

  it('removes an unvoted card and reports it', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const r = next(id, [['c1', 1]]);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out).changes).toMatchObject({ removed: [{ id: 'c2', from: 2, to: null, answers: 0 }], blocked: [] });
    expect(await cardsOf(id)).toEqual(['c1']);
  }, 60_000);

  it('refuses to renumber a voted card', async () => {
    const id = await seeded(C12, { vote: ['c2'] });
    const r = next(id, [['c2', 1], ['c1', 2]]);
    expect(r.status).toBe(1);
    expect(r.err).toContain('c2: number 2 became number 1, 1 answer');
    expect(r.err).not.toContain('  c1:');
  }, 60_000);

  it('renumbers an unvoted card and reports it', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const r = next(id, [['c1', 1], ['c2', 5]]);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out).changes).toMatchObject({ renumbered: [{ id: 'c2', from: 2, to: 5, answers: 0 }], blocked: [] });
  }, 60_000);

  it('goes ahead with --force and keeps the vote in the store and in the export', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const r = next(id, [['c2', 1], ['c3', 2]], '--force');
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out).changes).toMatchObject({ removed: [{ id: 'c1', answers: 1 }], renumbered: [{ id: 'c2', from: 2, to: 1 }], blocked: [{ id: 'c1' }] });
    expect(await cardsOf(id)).toEqual(['c2', 'c3']);
    const votes = (await (await fetch(`${url}/api/boards/${id}/votes`, { headers: person })).json()) as { votes: Array<{ cardId: string }> };
    expect(votes.votes.map((v) => v.cardId)).toEqual(['c1']);
    const out = path.join(home, `${id}-export`);
    const ex = cli(['boards', 'export', id, '--out', out]);
    expect(ex.status, ex.err).toBe(0);
    const files = fs.readdirSync(out, { recursive: true }).map(String);
    expect(files.some((f) => f.endsWith(path.join('votes', 'c1.json')))).toBe(true);
  }, 60_000);

  it('--dry-run prints the list and sends nothing, and exits 1 when it would be refused', async () => {
    const id = await seeded(C12, { vote: ['c1'] });
    const bad = next(id, [['c2', 2]], '--dry-run');
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.out)).toMatchObject({ ok: false, dryRun: true, changes: { removed: [{ id: 'c1', answers: 1 }] } });
    const ok = next(id, [...C12, ['c3', 3]], '--dry-run');
    expect(ok.status, ok.err).toBe(0);
    expect(JSON.parse(ok.out)).toMatchObject({ ok: true, dryRun: true, changes: { added: [{ id: 'c3' }] } });
    expect(await cardsOf(id)).toEqual(['c1', 'c2']);
  }, 60_000);
});
