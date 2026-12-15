// skill, hooks and doctor in temp HOME folders; nothing touches the real ~/.claude, ~/.codex or ~/.humanctl.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { run } from '../src/run.ts';
import { doctorCommand, hooksCommand, skillCommand } from '../src/commands/setup.ts';
import { EXIT, type Io } from '../src/io.ts';

function io(env: NodeJS.ProcessEnv = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-setup-'));
  const out: string[] = []; const err: string[] = [];
  const x: Io = { env: { HOME: home, PATH: process.env.PATH, HUMANCTL_CONFIG: path.join(home, '.humanctl', 'cli.json'), ...env }, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve('') };
  return { io: x, out, err, home };
}

function fakeCheckout(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-checkout-'));
  fs.mkdirSync(path.join(root, '.agents', 'skills', 'humanctl'), { recursive: true });
  fs.writeFileSync(path.join(root, '.agents', 'skills', 'humanctl', 'SKILL.md'), '# humanctl\n');
  return root;
}

describe('skill', () => {
  it('links the checkout\'s skill for each agent, and leaves someone\'s own copy without --force', async () => {
    const t = io();
    const root = fakeCheckout();
    fs.mkdirSync(path.join(t.home, '.agents', 'skills', 'humanctl'), { recursive: true });
    expect(await skillCommand(['install'], t.io, root)).toBe(EXIT.failed);
    const first = JSON.parse(t.out[0]!) as { targets: { agent: string; state: string }[] };
    expect(first.targets.map((x) => [x.agent, x.state])).toEqual([['claude-code', 'linked'], ['agents', 'copy'], ['codex', 'skipped']]);
    expect(fs.readlinkSync(path.join(t.home, '.claude', 'skills', 'humanctl'))).toBe(path.join(root, '.agents', 'skills', 'humanctl'));
    expect(await skillCommand(['install', '--force'], t.io, root)).toBe(EXIT.ok);
    expect(await skillCommand(['status'], t.io, root)).toBe(EXIT.ok);
    expect(JSON.parse(t.out.at(-1)!)).toMatchObject({ ok: true });
  });
});

describe('hooks', () => {
  it('preserves neighbors in a shared matcher and refuses malformed settings', async () => {
    const t = io({ PATH: '/usr/bin:/bin' });
    const file = path.join(t.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const shared = { type: 'command', command: '/opt/other/tool start' };
    const custom = { type: 'command', command: 'myhumanctl inbox --hook claude' };
    const hooks = [shared, { type: 'command', command: 'humanctl inbox --hook claude' }, custom];
    const doc = { hooks: { SessionStart: [{ matcher: 'startup', hooks }] } };
    fs.writeFileSync(file, JSON.stringify(doc));
    expect(await hooksCommand(['install'], t.io)).toBe(EXIT.ok);
    expect(fs.statSync(file).mode & 0o077).toBe(0);
    expect(await hooksCommand(['uninstall'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ hooks: { SessionStart: [{ matcher: 'startup', hooks: [shared, custom] }] } });
    expect(JSON.parse(fs.readFileSync(file + '.bak-humanctl', 'utf8'))).toEqual(doc);
    for (const broken of ['null', '[]', '{"hooks":{"SessionStart":"unrecognized"}}']) {
      fs.writeFileSync(file, broken);
      expect(await hooksCommand(['install'], t.io)).toBe(EXIT.failed);
      expect(fs.readFileSync(file, 'utf8')).toBe(broken);
    }
  });

  it("takes over today's SessionStart entry, keeps others, and removes only its own", async () => {
    const t = io({ PATH: '/usr/bin:/bin' });
    const file = path.join(t.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const todays = { matcher: 'startup', hooks: [{ type: 'command', command: '/usr/local/bin/humanctl inbox --hook claude' }] };
    const other = { matcher: 'startup', hooks: [{ type: 'command', command: '/opt/other/tool start' }] };
    fs.writeFileSync(file, JSON.stringify({ model: 'x', hooks: { SessionStart: [todays, other] } }));
    const commands = (): string[] => (JSON.parse(fs.readFileSync(file, 'utf8')) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } }).hooks.SessionStart.map((e) => e.hooks[0]!.command);
    // One entry per installation.
    expect(await hooksCommand(['install'], t.io)).toBe(EXIT.ok);
    expect((JSON.parse(fs.readFileSync(file, 'utf8')) as { model: string }).model).toBe('x');
    expect(commands()).toEqual(['/opt/other/tool start', 'humanctl inbox --json --hook claude']);
    expect(fs.existsSync(`${file}.bak-humanctl`)).toBe(true);
    expect(await hooksCommand(['install'], t.io)).toBe(EXIT.ok);
    expect(JSON.parse(t.out.at(-1)!).results[0].state).toBe('already installed');
    expect(await hooksCommand(['uninstall'], t.io)).toBe(EXIT.ok);
    expect(commands()).toEqual(['/opt/other/tool start']);
    expect(JSON.parse(t.out.at(-1)!).results[1]).toMatchObject({ agent: 'codex', state: 'skipped (no ~/.codex)' });
  });

  it("keeps a separate program's inbox hook", async () => {
    const t = io({ PATH: '/usr/bin:/bin' });
    const file = path.join(t.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const entry = (command: string) => ({ matcher: 'startup|resume', hooks: [{ type: 'command', command }] });
    fs.writeFileSync(file, JSON.stringify({ hooks: { SessionStart: [entry('/usr/local/bin/humanctl inbox --hook claude'), entry('other-program inbox --json --hook claude')] } }));
    expect(await hooksCommand(['install'], t.io)).toBe(EXIT.ok);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { hooks: { SessionStart: { hooks: { command: string }[] }[] } };
    expect(doc.hooks.SessionStart.map((e) => e.hooks[0]!.command)).toEqual(['other-program inbox --json --hook claude', 'humanctl inbox --json --hook claude']);
  });
});

describe('doctor', () => {
  it('says what is missing and how to fix it, and exits 1 when a check fails', async () => {
    const t = io();
    expect(await doctorCommand([], t.io, fakeCheckout())).toBe(EXIT.failed);
    const r = JSON.parse(t.out[0]!) as { ok: boolean; checks: { name: string; ok: boolean; detail: string; fix?: string }[] };
    expect(r.checks.map((c) => [c.name, c.ok])).toEqual([['skill', true], ['hooks', true], ['channel', true], ['sessions', true], ['config', false]]);
    expect(r.checks[2]).toMatchObject({ warn: false, detail: expect.stringContaining('optional Claude Code') });
    expect(r.checks[2]?.fix).toBeUndefined();
    expect(r.checks[2]?.detail).not.toContain('channel install');
    expect(r.checks[3]).toMatchObject({ ok: true, detail: 'optional session sharing off' });
    expect(r.checks[4]!.fix).toMatch(/humanctl start.*humanctl login --server URL/);
    const unreachable = io({ HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
    expect(await doctorCommand([], unreachable.io, null)).toBe(EXIT.failed);
    expect((JSON.parse(unreachable.out[0]!) as typeof r).checks.at(-1)).toMatchObject({ name: 'reach', ok: false });
  });

  it('warns when the server build differs from the checkout commit, and only then', async () => {
    const root = fakeCheckout();
    fs.mkdirSync(path.join(root, '.git'));
    fs.writeFileSync(path.join(root, '.git', 'HEAD'), `${'a'.repeat(40)}\n`);
    const run = async (healthz: () => Response, checkout: string | null = root): Promise<{ name: string; warn?: boolean; detail: string; fix?: string }[]> => {
      const t = io({ HUMANCTL_SERVER: 'http://hub.test', HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
      t.io.fetch = (async (url: string | URL | Request) => (String(url).endsWith('/healthz') ? healthz() : new Response('{}', { status: 500 }))) as typeof fetch;
      await doctorCommand([], t.io, checkout);
      return (JSON.parse(t.out[0]!) as { checks: { name: string; warn?: boolean; detail: string; fix?: string }[] }).checks;
    };
    const ok = (build?: string): Response => Response.json(build === undefined ? { ok: true } : { ok: true, build });
    const behind = (await run(() => ok('bbbbbbb'))).find((c) => c.name === 'build');
    expect(behind).toMatchObject({ warn: true, detail: 'this checkout is at aaaaaaa, the server runs bbbbbbb', fix: 'git pull --ff-only, then npm ci in product/' });
    for (const quiet of [await run(() => ok('a'.repeat(40))), await run(() => ok()), await run(() => ok('dev')), await run(() => ok('bbbbbbb'), null), await run(() => new Response('nope', { status: 503 }))]) {
      expect(quiet.find((c) => c.name === 'build')).toBeUndefined();
    }
    const notGit = fakeCheckout();
    expect((await run(() => ok('bbbbbbb'), notGit)).find((c) => c.name === 'build')).toBeUndefined();
  });
});

describe('version', () => {
  it('names the name, version, wire and the checkout commit', async () => {
    const t = io();
    expect(await run(['version'], t.io)).toBe(EXIT.ok);
    const v = JSON.parse(t.out[0]!) as { name: string; version: string; commit: string | null };
    expect(v).toMatchObject({ name: 'humanctl', version: expect.any(String) });
    expect(v.commit === null || /^[0-9a-f]{7}$/.test(v.commit)).toBe(true);
  });
  it('says whether sessions push sends titles to the configured server', async () => {
    const detail = async (server: string): Promise<{ ok: boolean; warn?: boolean; detail: string }> => {
      const t = io({ HUMANCTL_SERVER: server, HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
      await doctorCommand([], t.io, null);
      return (JSON.parse(t.out[0]!) as { checks: { name: string; ok: boolean; warn?: boolean; detail: string }[] }).checks.find((c) => c.name === 'titles')!;
    };
    expect(await detail('http://127.0.0.1:9')).toMatchObject({ ok: true, detail: expect.stringContaining('omit titles') });
    expect(await detail('http://example.invalid:9')).toMatchObject({ ok: true, detail: expect.stringContaining('omit titles') });
  });
});
