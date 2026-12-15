// A terminal gets a few plain lines; a pipe or --json gets the same compact JSON as before.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { sessionsServiceCommand } from '../src/commands/sessions-service.ts';
import type { Io } from '../src/io.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hctl-tty-'));
afterAll(() => { fs.rmSync(home, { recursive: true, force: true }); });
const bin = path.join(home, 'bin');
const settings = path.join(home, 'config.json');
fs.writeFileSync(settings, JSON.stringify({ server: 'http://127.0.0.1:9', token: 'test' }));
fs.mkdirSync(bin, { recursive: true });
fs.writeFileSync(path.join(bin, 'humanctl'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });

function io(extra: Partial<Io>): { io: Io; out: string[] } {
  const out: string[] = [];
  return { out, io: { env: { HOME: home, HUMANCTL_CONFIG: settings, HUMANCTL_NO_SERVICE_MANAGER: '1', PATH: `${bin}${path.delimiter}/usr/bin:/bin` }, cwd: home, out: (l) => out.push(l), err: () => undefined, readStdin: () => Promise.resolve(''), ...extra } };
}

describe('sessions install output', () => {
  it('prints plain lines on a terminal (launch agent)', async () => {
    const t = io({ tty: true });
    expect(await sessionsServiceCommand('install', t.io, 'darwin')).toBe(0);
    expect(t.out).toEqual([
      `Installed launch agent: ${path.join(home, 'Library', 'LaunchAgents', 'humanctl.public.sessions-push.plist')}`,
      'Shares session activity across projects with http://127.0.0.1:9. No prompt excerpts or folder names.',
      `Runs: ${path.join(bin, 'humanctl')} sessions push --no-titles every 120 s`,
    ]);
  });

  it('prints JSON when piped, and with --json on a terminal', async () => {
    const piped = io({});
    await sessionsServiceCommand('install', piped.io, 'linux');
    expect(piped.out).toHaveLength(1);
    expect(JSON.parse(piped.out[0]!)).toMatchObject({ ok: true, every: 120, ran: [] });
    const forced = io({ tty: true, json: true });
    await sessionsServiceCommand('status', forced.io, 'linux');
    expect(forced.out).toHaveLength(1);
    expect(JSON.parse(forced.out[0]!)).toMatchObject({ ok: true });
  });

  it('lists the systemd units on a terminal, then status and uninstall', async () => {
    const t = io({ tty: true });
    await sessionsServiceCommand('install', t.io, 'linux');
    expect(t.out[0]).toBe('Installed systemd user timer:');
    expect(t.out[1]).toMatch(/^ {2}.*humanctl-public-sessions-push\.service$/);
    const s = io({ tty: true });
    await sessionsServiceCommand('status', s.io, 'linux');
    expect(s.out[0]).toMatch(/^Installed: .*\.service$/);
    const u = io({ tty: true });
    await sessionsServiceCommand('uninstall', u.io, 'linux');
    expect(u.out.map((l) => l.split(':')[0])).toEqual(['Removed', 'Removed']);
  });
});
