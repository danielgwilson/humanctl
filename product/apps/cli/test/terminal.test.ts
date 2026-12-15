// Colour (chalk), the spinner (ora) and per-command --help: off when not a terminal, JSON untouched, bad flags exit 2.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { parse, UsageError } from '../src/args.ts';
import { EXIT, report, type Io } from '../src/io.ts';
import { startProgress } from '../src/progress.ts';
import { run } from '../src/run.ts';
import { colourOn } from '../src/style.ts';

const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
// eslint-disable-next-line no-control-regex
const ESC = /\x1b/;
// eslint-disable-next-line no-control-regex
const CLEAR_LINE = /\x1b\[1G\x1b\[0K/g;

function io(extra: Partial<Io> = {}, stdin = '') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-term-'));
  const out: string[] = []; const err: string[] = []; const live: string[] = [];
  const x: Io = { env: { HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json') }, cwd: home, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: () => Promise.resolve(stdin), ...extra };
  return { io: x, out, err, live, home };
}

/** The real CLI with stdout and stderr piped, and colour forced on by the environment the way a CI log might. */
function spawnCli(args: string[], env: Record<string, string> = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-term-'));
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', CLI, ...args], {
    env: { PATH: process.env.PATH ?? '', HOME: home, HUMANCTL_CONFIG: path.join(home, 'cli.json'), FORCE_COLOR: '1', ...env },
    encoding: 'utf8', timeout: 30_000,
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

describe('colour', () => {
  it('is on only for a terminal with NO_COLOR unset or empty', () => {
    expect(colourOn({ isTTY: true }, {})).toBe(true);
    expect(colourOn({ isTTY: false }, {})).toBe(false);
    expect(colourOn({}, {})).toBe(false);
    expect(colourOn({ isTTY: true }, { NO_COLOR: '1' })).toBe(false);
    expect(colourOn({ isTTY: true }, { NO_COLOR: '' })).toBe(true);
    expect(colourOn({ isTTY: true }, { TERM: 'dumb' })).toBe(false);
  });

  it('colours the plain lines of report() on a terminal, and never the JSON', () => {
    const lines = () => ['claude-code: registered (a file)'];
    const plain = io({ tty: true });
    report(plain.io, { ok: true }, lines);
    expect(plain.out).toEqual(['claude-code: registered (a file)']);
    const coloured = io({ tty: true, colour: { out: true, err: true } });
    report(coloured.io, { ok: true }, lines);
    expect(coloured.out[0]).toMatch(ESC);
    expect(coloured.out[0]).toContain('claude-code');
    const piped = io({ colour: { out: true, err: true } });
    report(piped.io, { ok: true }, lines);
    expect(piped.out).toEqual(['{"ok":true}']);
    const asJson = io({ tty: true, json: true, colour: { out: true, err: true } });
    report(asJson.io, { ok: true }, lines);
    expect(asJson.out).toEqual(['{"ok":true}']);
  });
});

describe('a command with stdout piped', () => {
  it('prints no escape code even with FORCE_COLOR set, for JSON and for --help', () => {
    for (const args of [['version'], ['doctor'], ['wait', '--help']]) {
      const r = spawnCli(args);
      expect(r.out.length).toBeGreaterThan(0);
      expect(r.out).not.toMatch(ESC);
      expect(r.out).not.toMatch(/[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/);
    }
    expect(JSON.parse(spawnCli(['version']).out)).toHaveProperty('version');
  });
});

describe('the spinner', () => {
  it('writes nothing when stderr is not a terminal', async () => {
    const t = io();
    const p = startProgress(t.io, 'uploading');
    await new Promise((r) => setTimeout(r, 300));
    p.stop();
    expect(t.live).toEqual([]);
    expect(t.out).toEqual([]);
    expect(t.err).toEqual([]);
  });

  it('writes nothing when CI is set', async () => {
    const t = io();
    t.io.env = { ...t.io.env, CI: 'true' };
    t.io.live = { write: (s) => t.live.push(s) };
    const p = startProgress(t.io, 'uploading');
    await new Promise((r) => setTimeout(r, 300));
    p.stop();
    expect(t.live).toEqual([]);
  });

  it('draws on the live stream, stops cleanly, and never touches stdout', async () => {
    const t = io();
    t.io.live = { write: (s) => t.live.push(s) };
    const p = startProgress(t.io, 'uploading 1/2');
    p.say('uploading 2/2');
    await new Promise((r) => setTimeout(r, 450));
    p.stop();
    p.stop();
    expect(t.live.join('')).toContain('uploading');
    // Each redraw returns to column 1 and clears the line; the last write is the erase from stop().
    expect(t.live.join('')).toMatch(CLEAR_LINE);
    expect(t.live.join('').match(CLEAR_LINE)!.length).toBeGreaterThan(1);
    expect(t.live.join('').endsWith('\x1b[1G\x1b[0K')).toBe(true);
    expect(t.out).toEqual([]);
    expect(t.err).toEqual([]);
  });

  it('runs for a fetched --attach on a terminal and leaves stdout as one JSON line', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
    const srv = http.createServer((_q, res) => { setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }, 350); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/a.png`;
    const doc = JSON.stringify({ title: 'A picture', blocks: [{ type: 'text', text: 'x' }] });
    const argv = ['post', '-', '--dry-run', '--id', 'p1', '--workspace', 'w', '--attach', url];
    const tty = io({}, doc);
    tty.io.live = { write: (s) => tty.live.push(s) };
    expect(await run(argv, tty.io)).toBe(EXIT.ok);
    srv.close();
    expect(tty.live.join('')).toContain('fetching');
    expect(tty.out).toHaveLength(1);
    expect(tty.out[0]).not.toMatch(ESC);
    expect(JSON.parse(tty.out[0]!)).toMatchObject({ dryRun: true });
  });
});

describe('flags (commander)', () => {
  it('refuses an unknown flag with a line that names it, and exits 2', async () => {
    const t = io();
    expect(await run(['wait', '--bogus'], t.io)).toBe(EXIT.usage);
    expect(t.err.join('\n')).toContain("'--bogus'");
    expect(t.out).toEqual([]);
    const real = spawnCli(['boards', 'list', '--nope']);
    expect(real.status).toBe(EXIT.usage);
    expect(real.err).toContain('--nope');
    expect(real.out).toBe('');
  });

  it('refuses a missing value and an extra argument with usage errors', () => {
    expect(() => parse(['--out'], { out: { type: 'string' } })).toThrow(UsageError);
    expect(() => parse(['a', 'b'], {}, 1)).toThrow(/unexpected argument "b"/);
  });

  it('refuses a string flag whose value looks like a flag, unless written with =', () => {
    expect(() => parse(['--text', '--json'], { text: { type: 'string' } })).toThrow(/--text/);
    expect(parse(['--text=--json'], { text: { type: 'string' } }).values).toEqual({ text: '--json' });
  });

  it('reads values, repeated flags, booleans and a lone dash as parseArgs did', () => {
    const r = parse(['--a', '1', '--m=x', '--m', 'y', '--b', '-', 'p'], { a: { type: 'string' }, m: { type: 'string', multiple: true }, b: { type: 'boolean' } }, 2);
    expect(r.values).toEqual({ a: '1', m: ['x', 'y'], b: true });
    expect(r.positionals).toEqual(['-', 'p']);
    expect(parse(['--no-server'], { 'no-server': { type: 'boolean' } }).values).toEqual({ 'no-server': true });
  });
});

describe('per-command --help', () => {
  it.each(['post', 'wait'])('%s --help prints its usage and exits 0', async (cmd) => {
    for (const flag of ['--help', '-h']) {
      const t = io();
      expect(await run([cmd, flag], t.io)).toBe(EXIT.ok);
      expect(t.err).toEqual([]);
      expect(t.out[0]).toMatch(/^usage:\n {2}humanctl /);
      expect(t.out[0]).toMatch(new RegExp(`humanctl ${cmd}\\b`));
    }
  });

  it('prints only that command\'s lines, and is taken before flag parsing', async () => {
    const t = io();
    expect(await run(['wait', '--help', '--bogus'], t.io)).toBe(EXIT.ok);
    expect(t.out[0]).toContain('wait --board ID');
    expect(t.out[0]).not.toContain('humanctl login');
  });

  it('is found after other flags and their values, and not after --', async () => {
    for (const argv of [['post', 't', '--summary', 'x', '--help'], ['wait', '--board', 'a', '-h'], ['post', 't', '--dry-run', '-h']]) {
      const t = io();
      expect(await run(argv, t.io)).toBe(EXIT.ok);
      expect(t.out[0]).toMatch(/^usage:/);
    }
    // A word after a flag is its value, even when it spells help.
    const v = io();
    expect(await run(['wait', '--board', 'help', '--bogus'], v.io)).toBe(EXIT.usage);
    expect(await run(['post', '--', '--help'], io().io)).not.toBe(EXIT.ok);
  });

  it('works through the real CLI', () => {
    const r = spawnCli(['post', '--help']);
    expect(r.status).toBe(0);
    expect(r.out).toContain('--attach FILE|URL');
  });
});
