// sessions push and machines through the real CLI and a real server: the server on an ephemeral
// loopback port with a temp data folder, HOME a temp folder holding one Claude Code transcript, the
// CLI with a token for host mac. Nothing reads or writes ~/.humanctl, ~/.claude or ~/.codex, and
// nothing contacts the live server.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findCli, pushCommand, servicePath, serviceFiles } from '../src/commands/sessions-service.ts';

const SERVER = new URL(import.meta.resolve('@humanctl/server/main')).pathname;
const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning'];

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-sessions-e2e-'));
const data = path.join(home, 'data');
const secret = crypto.randomBytes(32).toString('hex');
const env = { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_PROXY_SECRET: secret, HUMANCTL_CONFIG: path.join(home, 'cli.json') };
// connection: close: a socket per request, since spawnSync stalls fetch's idle-socket timer (slice.e2e.test.ts).
const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': 'owner@example.test', 'content-type': 'application/json', 'x-humanctl-client': 'page', connection: 'close' };

let srv: ChildProcessWithoutNullStreams;
let url = '';

function cli(args: string[], stdin = '', extra: Record<string, string> = {}): { status: number | null; out: string; err: string } {
  const r = spawnSync(NODE[0]!, [...NODE.slice(1), CLI, ...args], { env: { ...env, ...extra }, cwd: home, input: stdin, encoding: 'utf8', timeout: 30_000 });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

/** One Claude Code session from a minute ago that ends on a question to the person. */
function writeTranscript(): void {
  const dir = path.join(home, '.claude', 'projects', '-home-me-code-kiln');
  fs.mkdirSync(dir, { recursive: true });
  const at = (s: number): string => new Date(Date.now() - s * 1000).toISOString();
  const lines = [
    { type: 'user', cwd: path.join(home, 'code', 'kiln'), sessionId: 'a1', timestamp: at(120), message: { role: 'user', content: 'Fix the deploy script so it waits for the health check' } },
    { type: 'assistant', cwd: path.join(home, 'code', 'kiln'), sessionId: 'a1', timestamp: at(60), message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'The script now waits. Should I merge it into main, or do you want to look first?' }], usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
  ];
  fs.writeFileSync(path.join(dir, '11111111-2222-3333-4444-555555555555.jsonl'), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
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
  const issued = await fetch(`${url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'mac', scopes: ['post', 'feed.read'] }) });
  const { token } = (await issued.json()) as { token: string };
  expect(cli(['config', '--server', url, '--token-stdin'], token).status).toBe(0);
  writeTranscript();
}, 30_000);

afterAll(async () => {
  if (srv && srv.exitCode === null) {
    const done = new Promise((r) => srv.once('exit', r));
    srv.kill('SIGTERM');
    await done;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

type Machine = { host: string; name: string | null; color: string | null; digest: { needsYou: number; titles: boolean; sessions: Record<string, unknown>[] } | null };
const machines = async (): Promise<Machine[]> => ((await (await fetch(`${url}/api/machines`, { headers: person })).json()) as { machines: Machine[] }).machines;

describe('sessions push', () => {
  it('keeps prompts and folders off the wire even for loopback, unless explicitly requested', async () => {
    const result = cli(['sessions', 'push']);
    expect(result.status, result.err).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ host: 'mac', sessions: 1, titles: false });
    const [summary] = await machines();
    expect(summary!.digest!.sessions[0]).toMatchObject({ state: 'need', title: '', repo: '', stateReason: '' });
    expect(JSON.stringify(summary)).not.toMatch(/Fix the deploy|kiln|Should I merge/);
    const r = cli(['sessions', 'push', '--titles']);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, pushed: true, host: 'mac', sessions: 1, titles: true, url });
    const [mac] = await machines();
    expect(mac).toMatchObject({ host: 'mac', digest: { needsYou: 1, titles: true } });
    const s = mac!.digest!.sessions[0]!;
    expect(s).toMatchObject({ harness: 'claude-code', id: '11111111-2222-3333-4444-555555555555', state: 'need', tier: 'hot', title: 'Fix the deploy script so it waits for the health check', repo: '' });
    // Even with excerpts enabled, omit folders and replies.
    expect(JSON.stringify(mac)).not.toContain(home);
    expect(JSON.stringify(mac)).not.toContain('Should I merge it');
  });

  it('--no-titles omits prompts and clear deletes the last summary', async () => {
    const r = cli(['sessions', 'push', '--no-titles']);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ titles: false, sessions: 1 });
    expect(JSON.stringify(await machines())).not.toMatch(/Fix the deploy|kiln/);
    const clear = cli(['sessions', 'clear']);
    expect(clear.status, clear.err).toBe(0);
    expect((await machines()).some((m) => m.digest)).toBe(false);
  });

  it('refuses unknown flags and subcommands with exit 2', () => {
    expect(cli(['sessions', 'push', '--host', 'x']).status).toBe(2);
    expect(cli(['sessions']).status).toBe(2);
    expect(cli(['sessions', 'push', '--titles', '--no-titles']).status).toBe(2);
  });

  it('--every pushes again until SIGTERM, then exits 0', async () => {
    const p = spawn(NODE[0]!, [...NODE.slice(1), CLI, 'sessions', 'push', '--every', '15'], { env, cwd: home });
    const lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator]();
    const first = await lines.next();
    expect(JSON.parse(String(first.value))).toMatchObject({ ok: true, pushed: true });
    const code = new Promise<number | null>((r) => p.on('exit', (c) => r(c)));
    p.kill('SIGTERM');
    expect(await code).toBe(0);
  });
});

describe('machines', () => {
  it('names this machine, lists it, and clears it', async () => {
    const set = cli(['machines', 'set', '--name', 'My  Mac', '--color', 'Indigo']);
    expect(set.status, set.err).toBe(0);
    expect(JSON.parse(set.out)).toMatchObject({ ok: true, machine: { host: 'mac', name: 'My Mac', color: 'indigo' } });
    const list = cli(['machines']);
    expect(JSON.parse(list.out)).toEqual({ ok: true, machines: [{ host: 'mac', name: 'My Mac', color: 'indigo' }] });
    expect(JSON.parse(cli(['machines', 'list']).out)).toEqual(JSON.parse(list.out));
    const clear = cli(['machines', 'set', 'mac', '--clear']);
    expect(JSON.parse(clear.out)).toMatchObject({ machine: { host: 'mac', name: null, color: null } });
    expect((await machines())[0]).toMatchObject({ name: null, color: null });
  });

  it("refuses another machine's name with this token, and bad flags before sending", () => {
    expect(cli(['machines', 'set', 'studio', '--name', 'Cloud']).status).toBe(1);
    expect(cli(['machines', 'set']).status).toBe(2);
    expect(cli(['machines', 'set', '--color', 'green']).status).toBe(2);
    expect(cli(['machines', 'set', '--name', 'x'.repeat(25)]).status).toBe(2);
    expect(cli(['machines', 'rename']).status).toBe(2);
  });
});

describe('sessions install (setup step 4: push every 120 s)', () => {
  // Never reaches the real systemd or launchd: the service manager is off and HOME is the temp folder. A stand-in
  // humanctl on PATH plays the installed CLI.
  const bin = path.join(home, 'bin');
  const cliBin = path.join(bin, 'humanctl');
  const off = { HUMANCTL_NO_SERVICE_MANAGER: '1', PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  const unitDir = path.join(home, '.config', 'systemd', 'user');
  const placeCli = (): void => { fs.mkdirSync(bin, { recursive: true }); fs.writeFileSync(cliBin, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); };

  it.skipIf(process.platform !== 'linux')('writes a systemd user timer that runs the installed CLI from PATH, says so in status, and removes it', () => {
    placeCli();
    expect(JSON.parse(cli(['sessions', 'status'], '', off).out).files.map((f: { state: string }) => f.state)).toEqual(['missing', 'missing']);
    const r = cli(['sessions', 'install'], '', off);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, every: 120, ran: [], destination: url, titles: false, command: `${cliBin} sessions push --no-titles`, installed: [path.join(unitDir, 'humanctl-public-sessions-push.service'), path.join(unitDir, 'humanctl-public-sessions-push.timer')] });
    const service = fs.readFileSync(path.join(unitDir, 'humanctl-public-sessions-push.service'), 'utf8');
    expect(service).toContain('Type=oneshot');
    expect(service).toContain(`ExecStart=${cliBin} sessions push --no-titles\n`);
    expect(service).toContain(`Environment=PATH=${bin}:/usr/local/bin:/usr/bin:/bin`);
    expect(service).toContain(`Environment=HUMANCTL_CONFIG=${path.join(home, 'cli.json')}`);
    expect(service).not.toContain(process.execPath);
    expect(service).not.toContain('hct_');
    const pin = /HUMANCTL_SESSIONS_PIN=([a-f0-9]{64})/.exec(service)![1]!;
    const timer = { ...off, HUMANCTL_SESSIONS_PIN: pin };
    expect(cli(['sessions', 'push', '--no-titles'], '', timer).status).toBe(0);
    expect(cli(['sessions', 'push', '--titles'], '', timer).status).toBe(2);
    expect(cli(['sessions', 'push'], '', { ...timer, HUMANCTL_TOKEN: 'other' }).status).toBe(2);
    const moved = path.join(home, 'moved.json');
    fs.writeFileSync(moved, JSON.stringify({ server: 'http://127.0.0.1:9', token: 'another-token' }));
    expect(cli(['sessions', 'push'], '', { ...timer, HUMANCTL_CONFIG: moved }).err).toContain('sharing paused');
    expect(cli(['sessions', 'install'], '', { ...off, HUMANCTL_SERVER: url }).status).toBe(2);
    expect(fs.readFileSync(path.join(unitDir, 'humanctl-public-sessions-push.timer'), 'utf8')).toContain('OnUnitActiveSec=120s');
    const st = JSON.parse(cli(['sessions', 'status'], '', off).out);
    expect(st).toMatchObject({ ok: true, command: { path: cliBin, found: true } });
    expect(st.files.map((f: { state: string }) => f.state)).toEqual(['installed', 'installed']);
    // The CLI the timer runs goes away: status says so and fails.
    fs.rmSync(cliBin);
    const lost = cli(['sessions', 'status'], '', off);
    expect(lost.status).toBe(1);
    expect(JSON.parse(lost.out)).toMatchObject({ ok: false, command: { path: cliBin, found: false }, fix: expect.stringContaining('sessions install') });
    placeCli();
    // Installing again rewrites the same files.
    expect(cli(['sessions', 'install'], '', off).status).toBe(0);
    const gone = cli(['sessions', 'uninstall'], '', off);
    expect(JSON.parse(gone.out)).toMatchObject({ ok: true, removed: [expect.stringContaining('.service'), expect.stringContaining('.timer')] });
    expect(fs.readdirSync(unitDir)).toEqual([]);
  });

  it.skipIf(process.platform !== 'linux')('refuses to install when humanctl is not on PATH', () => {
    fs.rmSync(bin, { recursive: true, force: true });
    const r = cli(['sessions', 'install'], '', { HUMANCTL_NO_SERVICE_MANAGER: '1', PATH: '/usr/bin:/bin' });
    expect(r.status).toBe(2);
    expect(r.err).toContain('humanctl is not on PATH');
    expect(fs.existsSync(path.join(unitDir, 'humanctl-public-sessions-push.timer'))).toBe(false);
  });

  it.skipIf(process.platform !== 'linux')('leaves another service alone even when its name matches', () => {
    placeCli();
    fs.mkdirSync(unitDir, { recursive: true });
    const file = path.join(unitDir, 'humanctl-public-sessions-push.timer');
    const before = '# Written by another tool';
    fs.writeFileSync(file, before);
    expect(cli(['sessions', 'install'], '', off).status).toBe(2);
    expect(cli(['sessions', 'uninstall'], '', off).status).toBe(2);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
  });

  it.skipIf(process.platform !== 'linux')('leaves alone a unit it did not write', () => {
    placeCli();
    fs.mkdirSync(unitDir, { recursive: true });
    fs.writeFileSync(path.join(unitDir, 'humanctl-public-sessions-push.timer'), '[Timer]\nOnUnitActiveSec=5s\n');
    const r = cli(['sessions', 'install'], '', off);
    expect(r.status).toBe(2);
    expect(r.err).toContain('not touched');
    expect(cli(['sessions', 'uninstall'], '', off).status).toBe(2);
    expect(fs.readFileSync(path.join(unitDir, 'humanctl-public-sessions-push.timer'), 'utf8')).toBe('[Timer]\nOnUnitActiveSec=5s\n');
    fs.rmSync(path.join(unitDir, 'humanctl-public-sessions-push.timer'));
  });

  it('writes a launch agent on a Mac that runs the installed CLI every 120 s', () => {
    const mac = '/home/dev/.nvm/versions/node/v24.12.0/bin/humanctl';
    expect(findCli(`/nope${path.delimiter}relative`)).toBeNull();
    const [plist] = serviceFiles('darwin', '/home/dev', pushCommand(mac), { PATH: servicePath(mac), HUMANCTL_CONFIG: '/home/dev/a&b.json' });
    expect(plist!.path).toBe('/home/dev/Library/LaunchAgents/humanctl.public.sessions-push.plist');
    expect(plist!.text).toContain('<key>Label</key><string>humanctl.public.sessions-push</string>');
    expect(plist!.text).toContain(`    <string>${mac}</string>\n    <string>sessions</string>\n    <string>push</string>\n    <string>--no-titles</string>\n`);
    expect(plist!.text).toContain('<key>PATH</key><string>/home/dev/.nvm/versions/node/v24.12.0/bin:/usr/local/bin:/usr/bin:/bin</string>');
    expect(plist!.text).toContain('<key>StartInterval</key><integer>120</integer>');
    expect(plist!.text).toContain('<key>HUMANCTL_CONFIG</key><string>/home/dev/a&amp;b.json</string>');
  });

  it('refuses extra arguments', () => {
    expect(cli(['sessions', 'install', '--every', '5'], '', off).status).toBe(2);
  });
});
