// Option ids as today took them (lib/hub-store.ts:545): any text, trimmed, up to 64. An id with a space and one of
// 64 characters go through the whole loop: ask create posts them, the page's answer route takes one as the page
// sends it, and ask get --wait reads the same id back. A server on an ephemeral loopback port, a temp data folder
// and HOME; nothing touches ~/.humanctl or the live server.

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

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-option-ids-'));
const asks = path.join(home, 'asks');
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// The page's own headers; connection: close since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const page = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
let srv: ChildProcessWithoutNullStreams;
let url = '';

type Out = Record<string, unknown> & { ask?: { id: string; origin: { workspace: string }; response: { recommendedBy: string; options: Array<{ id: string }>; answer?: { choiceId: string } } } };
const cli = (args: string[]): { status: number | null; out: Out; err: string } => {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, encoding: 'utf8', timeout: 60_000 });
  let out: Out = {};
  try { out = JSON.parse(r.stdout) as Out; } catch { /* not JSON */ }
  return { status: r.status, out, err: r.stderr };
};

beforeAll(async () => {
  fs.mkdirSync(asks);
  expect(spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' }).status).toBe(0);
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', '0'], { env });
  url = (JSON.parse(await new Promise<string>((r) => readline.createInterface({ input: srv.stdout }).once('line', r))) as { listening: string }).listening;
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: page, body: JSON.stringify({ host: 'agent-box', scopes: ['post', 'answers.read', 'feed.read'] }) });
  env.HUMANCTL_SERVER = url;
  env.HUMANCTL_TOKEN = ((await issued.json()) as { token: string }).token;
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) { const done = new Promise((r) => srv.once('exit', r)); srv.kill('SIGTERM'); await done; }
  fs.rmSync(home, { recursive: true, force: true });
});

describe('option ids as today took them', () => {
  const long = `pick-${'x'.repeat(59)}`;
  const cases: Array<[string, string]> = [['use postgres', 'Which database?'], [long, 'Which long one?']];

  for (const [choice, title] of cases) {
    it(`posts, answers on the page and reads back "${choice.length > 20 ? `${choice.slice(0, 12)}… (${choice.length})` : choice}"`, async () => {
      expect(long).toHaveLength(64);
      const made = cli(['ask', 'create', '--workspace', asks, '--title', title, '--prompt', 'Pick one.', '--option', `${choice}|The first|as we know it`, '--option', 'other|Something else', '--recommended', choice, '--reason', 'it is known', '--json']);
      expect(made.status, made.err).toBe(0);
      const ask = made.out.ask!;
      expect(ask.response.options.map((o) => o.id)).toEqual([choice, 'other']);
      expect(ask.response.recommendedBy).toBe('agent');
      // The page answers with the id as the post's choices block holds it.
      const at = `${url}/api/posts/agent-box/${encodeURIComponent(ask.origin.workspace)}/${encodeURIComponent(ask.id)}`;
      const view = (await (await fetch(at, { headers: page })).json()) as { blocks: Array<{ type: string; options?: Array<{ id: string }>; recommended?: string }> };
      const choices = view.blocks.find((b) => b.type === 'choices')!;
      expect([choices.options!.map((o) => o.id), choices.recommended]).toEqual([[choice, 'other'], choice]);
      const answered = await fetch(`${at}/answer`, { method: 'POST', headers: page, body: JSON.stringify({ choiceId: choices.options![0]!.id }) });
      expect(answered.status).toBe(200);
      const got = cli(['ask', 'get', ask.id, '--workspace', asks, '--wait', '--timeout', '5', '--json']);
      expect(got.status, got.err).toBe(0);
      // Today's get --wait answer: { ok, ask, answer, waitedSeconds } (bin/hub-commands.ts ask get wait loop).
      expect(got.out).toMatchObject({ ok: true, ask: { id: ask.id }, answer: { choiceId: choice, via: 'hub', actor: 'human' } });
    }, 60_000);
  }

  it('refuses an id over 64 characters', () => {
    const made = cli(['ask', 'create', '--workspace', asks, '--title', 'Too long?', '--prompt', 'Pick one.', '--option', `${'y'.repeat(65)}|Long`, '--option', 'b|B', '--json']);
    expect(made.status).toBe(1);
    expect(made.err).toMatch(/over 64 characters/);
  });
});
