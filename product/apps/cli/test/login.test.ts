// humanctl login and logout against a scripted fetch: a link that answers linked with no token, offline logout, and a
// corrupt settings file. No server, no network; the settings file is in a temp dir.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loginCommand, logoutCommand } from '../src/commands/login.ts';
import type { Io } from '../src/io.ts';

const TOKEN = `hct_${'a'.repeat(48)}`;
let dir = '';
let cfg = '';
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-login-unit-')); cfg = path.join(dir, 'cli.json'); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const json = (b: unknown, status = 200): Response => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

function io(fetchFn: (url: string) => Response | Promise<Response>): { io: Io; out: string[]; err: string[] } {
  const out: string[] = []; const err: string[] = [];
  const i: Io = {
    env: { HOME: dir, HUMANCTL_CONFIG: cfg }, cwd: dir, out: (l) => out.push(l), err: (l) => err.push(l), readStdin: async () => '',
    fetch: (async (u: string | URL | Request) => fetchFn(String(u))) as typeof fetch,
  };
  return { io: i, out, err };
}

const START = { ok: true, code: 'ABCD-EFGH', url: 'http://x/link/ABCD-EFGH', poll: 'p', interval: 1, expiresIn: 600 };

describe('humanctl login', () => {
  it('ends with an error when the server says linked and sends no token', async () => {
    const t = io((u) => (u.endsWith('/api/link/start') ? json(START) : json({ ok: true, status: 'linked' })));
    const code = await loginCommand(['--server', 'http://x', '--host', 'h'], t.io);
    expect(code).toBe(1);
    expect(t.err.join('\n')).toMatch(/linked but sent no token/);
    expect(fs.existsSync(cfg)).toBe(false);
  }, 10_000);

  it('ends on the server saying expired', async () => {
    const t = io((u) => (u.endsWith('/api/link/start') ? json(START) : json({ ok: true, status: 'expired' })));
    expect(await loginCommand(['--server', 'http://x', '--host', 'h'], t.io)).toBe(3);
    expect(t.err.join('\n')).toMatch(/expired/);
  }, 10_000);

  it('stores the token and acknowledges the poll', async () => {
    const bodies: string[] = [];
    const t = io((u) => {
      if (u.endsWith('/api/link/start')) return json(START);
      return json({ ok: true, status: 'linked', token: TOKEN, host: 'h', scopes: [] });
    });
    const inner = t.io.fetch!;
    t.io.fetch = (async (u: string | URL | Request, init?: RequestInit) => { if (String(u).endsWith('/poll')) bodies.push(String(init?.body)); return inner(u, init); }) as typeof fetch;
    expect(await loginCommand(['--server', 'http://x', '--host', 'h'], t.io)).toBe(0);
    expect(JSON.parse(fs.readFileSync(cfg, 'utf8'))).toMatchObject({ token: TOKEN });
    expect(bodies.map((b) => JSON.parse(b))).toEqual([{ poll: 'p' }, { poll: 'p', ack: true }]);
  }, 10_000);
});

describe('humanctl logout', () => {
  it('clears the local token when the revoke cannot reach the server, and says so', async () => {
    fs.writeFileSync(cfg, JSON.stringify({ server: 'http://x', token: TOKEN, host: 'h' }));
    const t = io(() => { throw new TypeError('fetch failed'); });
    expect(await logoutCommand([], t.io)).toBe(0);
    expect(JSON.parse(fs.readFileSync(cfg, 'utf8'))).toEqual({ server: 'http://x' });
    expect(t.err.join('\n')).toMatch(/could not revoke the token on the server.*revoke it in Settings/);
    expect(t.out.join('\n')).toMatch(/NOT revoked on the server/);
  });

  it('clears the local token on a 500 from the server', async () => {
    fs.writeFileSync(cfg, JSON.stringify({ server: 'http://x', token: TOKEN }));
    const t = io(() => json({ ok: false, error: 'boom' }, 500));
    expect(await logoutCommand([], t.io)).toBe(0);
    expect(JSON.parse(fs.readFileSync(cfg, 'utf8'))).toEqual({ server: 'http://x' });
  });

  it('says a corrupt settings file is corrupt instead of "not logged in"', async () => {
    fs.writeFileSync(cfg, '{ not json');
    const t = io(() => json({}));
    await expect(logoutCommand([], t.io)).rejects.toThrow(/corrupt/);
    expect(t.out).toEqual([]);
    expect(fs.readFileSync(cfg, 'utf8')).toBe('{ not json');
  });
});
