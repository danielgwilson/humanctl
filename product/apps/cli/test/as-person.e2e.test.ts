// `as-person` end to end with real processes: a throwaway server (serve --dir) on an ephemeral loopback port takes each
// verb, a signed-in server (proxy secret, no local owner) and a non-loopback address are refused. HOME is a temp
// folder; nothing reads or writes ~/.humanctl or contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-asperson-'));
const base: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
let throwaway: ChildProcessWithoutNullStreams;
let signedIn: ChildProcessWithoutNullStreams;
let url = '';
let signedInUrl = '';
let host = '';
let token = '';

function cli(args: string[], env: Record<string, string> = {}, input?: string): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env: { ...base, ...env }, cwd: home, encoding: 'utf8', timeout: 60_000, ...(input !== undefined ? { input } : {}) });
  return { status: r.status, out: r.stdout, err: r.stderr };
}
const agent = (args: string[], input?: string) => cli(args, { HUMANCTL_SERVER: url, HUMANCTL_TOKEN: token }, input);
const person = (args: string[], server = url) => cli(['as-person', ...args], { HUMANCTL_SERVER: server });
const first = (child: ChildProcessWithoutNullStreams): Promise<Record<string, string>> => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('server did not start')), 20_000);
  readline.createInterface({ input: child.stdout }).once('line', (l) => { clearTimeout(t); resolve(JSON.parse(l) as Record<string, string>); });
  child.once('exit', (code) => reject(new Error(`server exited ${String(code)}`)));
});
const stop = async (child: ChildProcessWithoutNullStreams | undefined): Promise<void> => {
  if (child && child.exitCode === null) { const done = new Promise((r) => child.once('exit', r)); child.kill('SIGTERM'); await done; }
};

beforeAll(async () => {
  throwaway = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'serve', '--port', '0', '--dir', path.join(home, 'scratch')], { env: base });
  const a = await first(throwaway);
  url = a.listening!; host = a.host!; token = a.token!;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  // A server that asks for a sign-in: an owner and a proxy secret, and no --throwaway.
  const data = path.join(home, 'signed-in');
  const env = { ...base, HUMANCTL_PROXY_SECRET: 'a'.repeat(64) };
  expect(spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Owner'], { env }).status).toBe(0);
  signedIn = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  signedInUrl = (await first(signedIn)).listening!;
}, 40_000);

afterAll(async () => {
  await stop(throwaway);
  await stop(signedIn);
  fs.rmSync(home, { recursive: true, force: true });
});

describe('as-person on a throwaway server', () => {
  it('replies, answers, marks seen and votes, and the agent hears each', () => {
    const post = { title: 'Pick one', blocks: [{ type: 'text', text: 'Which?' }, { type: 'choices', question: 'Which?', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }] };
    fs.writeFileSync(path.join(home, 'post.json'), JSON.stringify(post));
    expect(agent(['post', 'post.json', '--id', 'p1']).status).toBe(0);
    // The workspace is the folder's name, so address the item by the key the feed prints.
    const item = (JSON.parse(agent(['feed', 'list']).out) as { items: { key: string }[] }).items[0]!.key;
    expect(item).toMatch(new RegExp(`^post:${host}/.+/p1$`));

    const reply = person(['reply', item, 'test reply']);
    expect(reply.status, reply.err).toBe(0);
    expect(JSON.parse(reply.out)).toMatchObject({ ok: true, reply: { from: 'human', text: 'test reply' } });
    const replies = JSON.parse(agent(['posts', 'replies', 'p1']).out) as { replies: { from: string; text: string }[] };
    expect(replies.replies.map((r) => [r.from, r.text])).toEqual([['human', 'test reply']]);

    const answer = person(['answer', item, '--choice', 'a', '--note', 'because']);
    expect(answer.status, answer.err).toBe(0);
    expect(JSON.parse(answer.out)).toMatchObject({ ok: true, answer: { choiceId: 'a', note: 'because', via: 'page' } });

    const seen = person(['seen', item]);
    expect(seen.status, seen.err).toBe(0);
    expect(JSON.parse(seen.out)).toMatchObject({ ok: true });
    expect(person(['seen', item, '--off']).status).toBe(0);

    const board = { meta: { title: 'Board', voterMode: 'solo' }, sections: [{ id: 's', title: 'S', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] };
    fs.writeFileSync(path.join(home, 'board.json'), JSON.stringify(board));
    expect(agent(['boards', 'put', 'board.json', '--id', 'bd']).status).toBe(0);
    const vote = person(['vote', 'bd', 'c1', 'agree']);
    expect(vote.status, vote.err).toBe(0);
    expect(JSON.parse(vote.out)).toMatchObject({ ok: true, boardId: 'bd', cardId: 'c1', v: 'agree' });
    expect(agent(['wait', '--board', 'bd', '--card', 'c1', '--timeout', '5']).status).toBe(0);
  }, 90_000);

  it('refuses a bad body with a usage error and a missing item with exit 1', () => {
    expect(person(['reply', 'post:h/w/x', '  ']).status).toBe(2);
    expect(person(['answer', 'post:h/w/x']).status).toBe(2);
    expect(person(['bogus']).status).toBe(2);
    expect(person(['reply', `post:${host}/w/nope`, 'hi']).status).toBe(1);
  });
});

describe('as-person refusals', () => {
  it('refuses a server that is not loopback, without sending anything', () => {
    const r = person(['reply', 'post:h/w/x', 'hi'], 'http://example.com:4393');
    expect(r.status).toBe(1);
    expect(r.err).toMatch(/only to a throwaway server on loopback/);
    expect(person(['vote', 'b', 'c', 'agree'], 'http://127.0.0.1.example.com').status).toBe(1);
  });

  it('refuses a loopback server whose page asks for a sign-in', () => {
    const r = person(['reply', 'post:h/w/x', 'hi'], signedInUrl);
    expect(r.status).toBe(1);
    expect(r.err).toMatch(/asks for a sign-in/);
  });

  it('refuses with no server set', () => {
    expect(cli(['as-person', 'reply', 'post:h/w/x', 'hi']).status).toBe(2);
  });
});
