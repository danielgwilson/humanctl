// humanctl login and logout through the real CLI, against a server with its token listener on ephemeral loopback
// ports, a temp data folder and HOME. Nothing reads or writes ~/.humanctl or contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-login-'));
const data = path.join(home, 'data');
const cfgFile = path.join(home, 'cli.json');
const secret = crypto.randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: cfgFile };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };
let srv: ChildProcessWithoutNullStreams;
let url = '';
let tokenUrl = '';

const cli = (args: string[]) => spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env, cwd: home, encoding: 'utf8', timeout: 30_000 });

/** Runs login; resolves its first line (the link) and, later, how it ended. */
function login(args: string[]): { first: Promise<string>; done: Promise<{ code: number | null; out: string; err: string }> } {
  const p = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'login', ...args], { env, cwd: home });
  let out = ''; let err = '';
  const first = new Promise<string>((resolve) => { readline.createInterface({ input: p.stdout }).once('line', resolve); });
  p.stdout.on('data', (b: Buffer) => { out += b.toString(); });
  p.stderr.on('data', (b: Buffer) => { err += b.toString(); });
  const done = new Promise<{ code: number | null; out: string; err: string }>((resolve) => { p.on('exit', (code) => resolve({ code, out, err })); });
  return { first, done };
}
const codeOf = (line: string): string => /\(code ([A-Z0-9]{4}-[A-Z0-9]{4})\)$/.exec(line)![1]!;
const decide = (code: string, how: 'allow' | 'deny') => fetch(`${url}/api/link/${code}/${how}`, { method: 'POST', headers: person });
const tokens = async (): Promise<Array<{ prefix: string; host: string; label: string | null; revokedAt: string | null }>> =>
  ((await (await fetch(`${url}/api/tokens`, { headers: person })).json()) as { tokens: Array<{ prefix: string; host: string; label: string | null; revokedAt: string | null }> }).tokens;
const file = (): Record<string, string> => { try { return JSON.parse(fs.readFileSync(cfgFile, 'utf8')) as Record<string, string>; } catch { return {}; } };

/** A free loopback port: the server restarts on the same ones, so a login waiting on them reaches it again. */
const freePort = (): Promise<number> => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); });
let ports: [number, number] = [0, 0];
async function serve(): Promise<void> {
  srv = spawn(NODE[0]!, [...NODE.slice(1), SERVER, 'serve', '--data', data, '--host', '127.0.0.1', '--port', String(ports[0]), '--ingest-port', String(ports[1]), '--ingest-bind', '127.0.0.1'], { env });
  const first = JSON.parse(await new Promise<string>((r) => readline.createInterface({ input: srv.stdout }).once('line', r))) as { listening: string; tokenOnly: string };
  url = first.listening; tokenUrl = first.tokenOnly;
  expect(`${url} ${tokenUrl}`).not.toMatch(/:(4746|4748|4747)\b/);
}
async function stop(): Promise<void> {
  if (srv && srv.exitCode === null) { const done = new Promise((r) => srv.once('exit', r)); srv.kill('SIGTERM'); await done; }
}

beforeAll(async () => {
  const init = spawnSync(NODE[0]!, [...NODE.slice(1), SERVER, 'init', '--data', data, '--owner-email', 'owner@example.test', '--owner-name', 'Robin'], { env, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  ports = [await freePort(), await freePort()];
  await serve();
}, 60_000);

afterAll(async () => {
  await stop();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('humanctl login', () => {
  it('prints the link, waits for approval, saves the token without printing it, and logout revokes it', async () => {
    const run = login(['--server', tokenUrl, '--host', 'e2e-box', '--label', 'e2e agents']);
    const line = await run.first;
    expect(line).toMatch(/^Open \S+\/link\/[A-Z0-9]{4}-[A-Z0-9]{4} and tap Allow \(code [A-Z0-9]{4}-[A-Z0-9]{4}\)$/);
    expect((await decide(codeOf(line), 'allow')).status).toBe(200);
    const end = await run.done;
    expect(end.code, end.err).toBe(0);
    expect(end.out.trim().split('\n').at(-1)).toBe('linked as e2e-box');
    expect(end.out + end.err).not.toMatch(/hct_[0-9a-f]{10}/);
    expect(file()).toMatchObject({ server: tokenUrl, host: 'e2e-box', token: expect.stringMatching(/^hct_[0-9a-f]{48}$/) });
    const check = cli(['config', '--check']);
    expect(check.status, check.stderr).toBe(0);
    expect(JSON.parse(check.stdout)).toMatchObject({ ok: true, host: 'e2e-box' });
    expect((await tokens()).find((t) => t.host === 'e2e-box')).toMatchObject({ label: 'e2e agents', revokedAt: null });

    // Logging in again replaces this machine's token: the old one is revoked, so the list keeps one per machine.
    const first = file().token!;
    const again = login([]);
    expect((await decide(codeOf(await again.first), 'allow')).status).toBe(200);
    expect((await again.done).code).toBe(0);
    expect(file().token).not.toBe(first);
    const listed = (await tokens()).filter((t) => t.host === 'e2e-box');
    expect(listed.map((t) => t.revokedAt === null)).toEqual([false, true]);

    const out = cli(['logout']);
    expect(out.status, out.stderr).toBe(0);
    expect(out.stdout.trim()).toMatch(/^logged out e2e-box: the token is revoked and gone from /);
    expect(file()).toEqual({ server: tokenUrl });
    expect((await tokens()).filter((t) => t.host === 'e2e-box').every((t) => t.revokedAt !== null)).toBe(true);
    expect(cli(['logout']).stdout.trim()).toBe('not logged in');
  }, 60_000);

  it('stops with nothing saved when the owner taps Deny', async () => {
    fs.rmSync(cfgFile, { force: true });
    const run = login(['--server', tokenUrl, '--host', 'denied-box']);
    expect((await decide(codeOf(await run.first), 'deny')).status).toBe(200);
    const end = await run.done;
    expect(end.code).toBe(1);
    expect(end.err).toMatch(/denied on the page; nothing was issued/);
    expect(file()).toEqual({});
    expect((await tokens()).some((t) => t.host === 'denied-box')).toBe(false);
  }, 30_000);

  it("doctor names humanctl login as the fix when this machine has no token", () => {
    fs.rmSync(cfgFile, { force: true });
    const r = cli(['doctor']);
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).checks.find((c: { name: string }) => c.name === 'config')).toMatchObject({ ok: false, fix: expect.stringMatching(/humanctl login --server URL/) });
  });

  it('keeps waiting through a server restart (a deploy), and the same run completes on Allow', async () => {
    fs.rmSync(cfgFile, { force: true });
    const run = login(['--server', tokenUrl, '--host', 'restart-box']);
    const code = codeOf(await run.first);
    // The deploy: the server stops, a poll or two fails, and it comes back on the same ports with the same data.
    await stop();
    await new Promise((r) => { setTimeout(r, 3000); });
    await serve();
    expect((await decide(code, 'allow')).status).toBe(200);
    const end = await run.done;
    expect(end.code, end.err).toBe(0);
    expect(end.out.trim().split('\n').at(-1)).toBe('linked as restart-box');
    expect(end.err).toMatch(/the server did not answer .*still waiting for the Allow/);
    expect(file()).toMatchObject({ host: 'restart-box', token: expect.stringMatching(/^hct_[0-9a-f]{48}$/) });
  }, 90_000);
});
