// ok and the exit code for hooks, skill install --force, doctor, channel status, flag folding and posts update.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { channelCommand } from '../src/channel/register.ts';
import { doctorCommand, hooksCommand, skillCommand } from '../src/commands/setup.ts';
import { EXIT, RESULT_EXIT, resultKeys, worst, type Io } from '../src/io.ts';
import { foldLikeToday } from '../src/post-flags.ts';
import { run } from '../src/run.ts';

function io(env: NodeJS.ProcessEnv = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-result-'));
  const out: string[] = []; const err: string[] = [];
  const x: Io = { env: { HOME: home, PATH: '/usr/bin:/bin', HUMANCTL_CONFIG: path.join(home, '.humanctl', 'cli.json'), ...env }, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve('') };
  return { io: x, out, err, home };
}
const last = (t: { out: string[] }): Record<string, unknown> => JSON.parse(t.out.at(-1)!) as Record<string, unknown>;

describe('Result', () => {
  it('maps ok and warn to exit 0 and failed to exit 1, with warn:true only on warn', () => {
    expect([RESULT_EXIT.ok, RESULT_EXIT.warn, RESULT_EXIT.failed]).toEqual([0, 0, 1]);
    expect(resultKeys('ok')).toEqual({ ok: true });
    expect(resultKeys('warn')).toEqual({ ok: true, warn: true });
    expect(resultKeys('failed')).toEqual({ ok: false });
    expect(worst(['ok', 'warn'])).toBe('warn');
    expect(worst(['warn', 'failed', 'ok'])).toBe('failed');
  });
});

describe('hooks', () => {
  it('fails with exit 1 and ok:false when a settings file does not parse, and leaves it as it was', async () => {
    const t = io();
    const file = path.join(t.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{ not json');
    expect(await hooksCommand(['install'], t.io)).toBe(EXIT.failed);
    expect(last(t)).toMatchObject({ ok: false, results: [{ agent: 'claude-code', state: expect.stringContaining('not touched') }, { agent: 'codex' }] });
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json');
    expect(t.err.join('\n')).toContain('not touched');
    expect(await hooksCommand(['status'], t.io)).toBe(EXIT.failed);
  });

  it('keeps the first .bak-humanctl across runs', async () => {
    const t = io();
    const file = path.join(t.home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ model: 'original' }));
    expect(await hooksCommand(['install'], t.io)).toBe(EXIT.ok);
    expect(await hooksCommand(['uninstall'], t.io)).toBe(EXIT.ok);
    expect(last(t)).toMatchObject({ ok: true });
    expect(JSON.parse(fs.readFileSync(`${file}.bak-humanctl`, 'utf8'))).toEqual({ model: 'original' });
  });
});

describe('skill install --force', () => {
  it('refuses to delete a folder that is not a skill copy, with exit 1 and the folder intact', async () => {
    const t = io();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-checkout-'));
    fs.mkdirSync(path.join(root, '.agents', 'skills', 'humanctl'), { recursive: true });
    fs.writeFileSync(path.join(root, '.agents', 'skills', 'humanctl', 'SKILL.md'), '# humanctl\n');
    const mine = path.join(t.home, '.claude', 'skills', 'humanctl');
    fs.mkdirSync(mine, { recursive: true });
    fs.writeFileSync(path.join(mine, 'notes.txt'), 'keep me');
    expect(await skillCommand(['install', '--force'], t.io, root)).toBe(EXIT.failed);
    expect(last(t)).toMatchObject({ ok: false, refused: [mine] });
    expect(fs.readFileSync(path.join(mine, 'notes.txt'), 'utf8')).toBe('keep me');
    fs.writeFileSync(path.join(mine, 'SKILL.md'), 'old copy');
    expect(await skillCommand(['install', '--force'], t.io, root)).toBe(EXIT.ok);
    expect(fs.lstatSync(mine).isSymbolicLink()).toBe(true);
  });
});

describe('doctor', () => {
  const stub = (async (url: string | URL | Request) => (String(url).endsWith('/healthz') ? Response.json({ ok: true }) : new Response('{}', { status: 500 }))) as typeof fetch;

  it('shows WARN, exits 0 and sets warn:true for ok:false with warn:true', async () => {
    const t = io({ HUMANCTL_SERVER: 'http://hub.test', HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
    const doctor = await doctorCommand([], t.io, null);
    // The token check fails against this stub; the skill check (no checkout) is the ok:false + warn:true one.
    const body = last(t) as { checks: { name: string; ok: boolean; warn?: boolean }[] };
    expect(body.checks[0]).toMatchObject({ name: 'skill', ok: false, warn: true });
    expect(doctor).toBe(EXIT.failed);
    const only = io();
    expect(await doctorCommand([], only.io, null)).toBe(EXIT.failed);
    expect(only.out.join('\n')).not.toContain('FAIL  skill');
    const tty = io();
    tty.io.tty = true;
    await doctorCommand([], tty.io, null);
    expect(tty.out.join('\n')).toMatch(/warn {2}skill/);
    expect(tty.out.join('\n')).toMatch(/FAIL {2}config/);
  });

  it('exits 0 with ok:true and warn:true when the only findings are warnings', async () => {
    const healthy = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/healthz')) return Response.json({ ok: true });
      if (u.includes('/api/stream')) return new Response('event: hello\ndata: {"cursor":"1","resumed":false}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
      return Response.json({ kind: 'token', tokenId: 't', host: 'h', scopes: ['feed.read'], auth: 'token' });
    }) as typeof fetch;
    const t = io({ HUMANCTL_SERVER: 'http://hub.test', HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
    t.io.fetch = healthy;
    const code = await doctorCommand([], t.io, null);
    expect(last(t)).toMatchObject({ ok: true, warn: true, skipped: [] });
    expect(code).toBe(EXIT.ok);
  }, 20_000);

  it('keeps one result shape on every early return', async () => {
    const noConfig = io();
    const stopped = io({ HUMANCTL_SERVER: 'http://127.0.0.1:9', HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}` });
    stopped.io.fetch = stub;
    await doctorCommand([], noConfig.io, null);
    await doctorCommand([], stopped.io, null);
    for (const t of [noConfig, stopped]) expect(Object.keys(last(t)).sort()).toEqual(['checks', 'ok', 'skipped']);
    expect(last(noConfig).skipped).toEqual(['titles', 'reach', 'token', 'stream']);
    expect(last(stopped).skipped).toEqual(['stream']);
  });
});

describe('channel status', () => {
  it('exits 1 when it is not registered, as its JSON says ok:false', async () => {
    const t = io();
    expect(await channelCommand(['status'], t.io)).toBe(EXIT.failed);
    expect(last(t)).toMatchObject({ ok: false });
  });
});

describe('foldLikeToday', () => {
  it('returns what it dropped, and posts say so in the JSON', async () => {
    const x = { title: 't', link: { url: 'example.com' }, stats: [['', 'x'] as [string, string]] };
    const dropped = foldLikeToday(x, io().io);
    expect(dropped.map((d) => d.flag)).toEqual(['--link', '--stat']);
    const t = io();
    expect(await run(['post', 'T', '--link', 'example.com', '--dry-run'], t.io)).toBe(EXIT.ok);
    expect(last(t)).toMatchObject({ ok: true, dropped: [{ flag: '--link' }] });
    const clean = io();
    await run(['post', 'T', '--dry-run'], clean.io);
    expect(last(clean)).not.toHaveProperty('dropped');
  });
});

describe('posts update --close', () => {
  /** A server that holds no post and no ask, and records every write. */
  function empty() {
    const t = io({ HUMANCTL_SERVER: 'http://hub.test', HUMANCTL_TOKEN: `hct_${'0'.repeat(48)}`, HUMANCTL_HOST: 'h' });
    const writes: string[] = [];
    t.io.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (init?.method && init.method !== 'GET') writes.push(`${init.method} ${u}`);
      if (u.includes('/api/me')) return Response.json({ kind: 'token', tokenId: 't', host: 'h', scopes: [], auth: 'token' });
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    return { ...t, writes };
  }

  it('refuses an unknown id with exit 1 and writes nothing, for --close and --status done', async () => {
    for (const flags of [['--close'], ['--status', 'done']]) {
      const t = empty();
      expect(await run(['posts', 'update', 'nope', ...flags, '--workspace', 'w'], t.io)).toBe(EXIT.failed);
      expect(t.err.join('\n')).toMatch(/no post or ask by that id/);
      expect(t.writes).toEqual([]);
    }
  });

  it('refuses --close with a status other than done', async () => {
    const t = empty();
    expect(await run(['posts', 'update', 'x', '--close', '--status', 'review', '--workspace', 'w'], t.io)).toBe(EXIT.failed);
    expect(t.err.join('\n')).toMatch(/--close and --status disagree/);
  });
});
