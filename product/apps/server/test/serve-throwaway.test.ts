// For `serve --dir DIR`, serve --throwaway initializes a new or empty folder and prints a machine token in the first
// JSON line. Without a specified port it chooses a free one. Reuse existing stores without issuing another token.
// Reject other nonempty folders with exit code 2 and leave them unchanged. Plain serve still requires an existing
// store.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

import { CLIENT_HEADER, clientHeader } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { loopbackBind } from '../src/config.ts';
import { tempDir } from './helpers.ts';

const MAIN = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning', MAIN];
const env = (home: string) => ({ PATH: process.env.PATH ?? '', HOME: home });

interface First { listening: string; data: string; token?: string; host?: string }

/** Starts serve, reads its first JSON line, runs the check, then stops it. */
async function served(home: string, args: string[], check: (first: First) => Promise<void>): Promise<void> {
  const child = spawn(NODE[0]!, [...NODE.slice(1), 'serve', ...args], { env: env(home) });
  try {
    const first = await new Promise<First>((resolve, reject) => {
      const lines = readline.createInterface({ input: child.stdout });
      lines.once('line', (l) => resolve(JSON.parse(l) as First));
      let err = '';
      child.stderr.on('data', (d: Buffer) => { err += d.toString(); });
      child.once('exit', (code) => reject(new Error(`serve exited ${code}: ${err}`)));
    });
    await check(first);
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => child.once('exit', r));
  }
}

/** Use the issued token to post to the throwaway server. */
async function postWith(first: First): Promise<number> {
  const res = await fetch(`${first.listening}/api/posts/${first.host}/scratch/hello`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${first.token}`, 'content-type': 'application/json', [CLIENT_HEADER]: clientHeader(), connection: 'close' },
    body: JSON.stringify({ document: { title: 'Hello', blocks: [{ type: 'text', text: 'From a throwaway.' }] } }),
  });
  return res.status;
}

const refused = (r: ReturnType<typeof spawnSync>, pattern: RegExp): void => {
  expect(r.status, String(r.stderr)).toBe(2);
  expect(String(r.stdout)).toBe('');
  expect(String(r.stderr).trim().split('\n')).toHaveLength(1);
  expect(String(r.stderr)).toMatch(pattern);
};
const serveSync = (home: string, args: string[]) => spawnSync(NODE[0]!, [...NODE.slice(1), 'serve', ...args], { env: env(home), encoding: 'utf8', timeout: 20_000 });

describe('serve --throwaway', () => {
  it('sets up a new folder with a token for this machine, on a free loopback port', async () => {
    const home = tempDir('throwaway');
    const dir = path.join(home, 'new', 'store');
    await served(home, ['--throwaway', '--data', dir], async (first) => {
      expect(first.listening).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(first.listening).not.toMatch(/:4747$/);
      expect(first.data).toBe(dir);
      expect(first.token).toMatch(/^hct_[0-9a-f]{48}$/);
      expect(first.host).toMatch(/^[a-z0-9][a-z0-9._-]*$/);
      expect(await postWith(first)).toBe(200);
    });
    expect(fs.existsSync(path.join(dir, 'humanctl.sqlite'))).toBe(true);
  }, 30_000);

  it('sets up an empty folder that exists, on the port given', async () => {
    const home = tempDir('throwaway');
    const dir = path.join(home, 'empty');
    fs.mkdirSync(dir);
    await served(home, ['--throwaway', '--data', dir, '--port', '0'], async (first) => {
      expect(first.token).toMatch(/^hct_/);
      expect(await postWith(first)).toBe(200);
    });
  }, 30_000);

  it('refuses a folder that holds files and leaves it as it was', () => {
    const home = tempDir('throwaway');
    const files = path.join(home, 'project');
    fs.mkdirSync(files);
    fs.writeFileSync(path.join(files, 'notes.md'), '# mine\n');
    refused(serveSync(home, ['--throwaway', '--data', files]), /holds files and no store; serve --throwaway sets one up only in a new or empty folder, never over other data/);
    expect(fs.readdirSync(files)).toEqual(['notes.md']);
  }, 30_000);

  it("refuses the server's own data folder whether or not it exists, by name in any case and by identity, and makes nothing", () => {
    const home = tempDir('throwaway');
    const live = path.join(home, '.humanctl', 'server');
    const SERVER_FOLDER = /refusing throwaway data folder .*: it (is|is inside) the server's own data folder \(\.humanctl\/public\/server or \.humanctl\/server\), which a throwaway never makes or serves/;
    const other = tempDir('other');
    const reserved = path.join(other, '.HuManCtl', 'Public', 'server');
    refused(serveSync(home, ['--throwaway', '--data', reserved]), SERVER_FOLDER);
    expect(fs.readdirSync(other)).toEqual([]);
    // Missing: the name alone refuses it, any case, at any spelling, and nothing is made.
    fs.mkdirSync(path.join(home, '.humanctl'));
    fs.symlinkSync(path.join(home, '.humanctl'), path.join(home, 'dot-link'));
    for (const dir of [live, path.join(home, '.humanctl', 'Server'), path.join(home, 'dot-link', 'server'), path.join(home, '.humanctl', 'x', '..', 'server'), path.join(live, 'sub')]) {
      refused(serveSync(home, ['--throwaway', '--data', dir]), SERVER_FOLDER);
    }
    refused(spawnSync(NODE[0]!, [...NODE.slice(1), 'serve', '--throwaway', '--data', '.humanctl/server'], { env: env(home), cwd: home, encoding: 'utf8', timeout: 20_000 }), SERVER_FOLDER);
    expect(fs.readdirSync(path.join(home, '.humanctl'))).toEqual([]);
    // Present, as the live unit serves it: refused through a symlink to it too, and left as it was.
    const init = spawnSync(NODE[0]!, [...NODE.slice(1), 'init', '--data', live, '--owner-email', 'owner@example.test', '--owner-name', 'Owner'], { env: env(home), encoding: 'utf8' });
    expect(init.status, init.stderr).toBe(0);
    fs.symlinkSync(live, path.join(home, 'server-link'));
    const before = fs.readdirSync(live).sort();
    for (const dir of [live, path.join(home, 'server-link')]) refused(serveSync(home, ['--throwaway', '--data', dir]), SERVER_FOLDER);
    expect(fs.readdirSync(live).sort()).toEqual(before);
  }, 30_000);

  it('serves a folder that holds a store as it is, with no new token', async () => {
    const home = tempDir('throwaway');
    const store = path.join(home, 'store');
    const init = spawnSync(NODE[0]!, [...NODE.slice(1), 'init', '--data', store, '--owner-email', 'owner@example.test', '--owner-name', 'Owner'], { env: env(home), encoding: 'utf8' });
    expect(init.status, init.stderr).toBe(0);
    await served(home, ['--throwaway', '--data', store, '--port', '0'], async (first) => {
      expect(first.data).toBe(store);
      expect(first).not.toHaveProperty('token');
    });
  }, 30_000);

  it('leaves a plain serve as it was: a folder with no store is refused and not made', () => {
    const home = tempDir('throwaway');
    const dir = path.join(home, 'missing');
    refused(serveSync(home, ['--data', dir, '--port', '0']), /no data folder|run init/);
    expect(fs.existsSync(dir)).toBe(false);
  }, 30_000);
});

describe('one server per data folder (a kernel lock on serve.lock)', () => {
  const store = (home: string): string => {
    const dir = path.join(home, 'store');
    const init = spawnSync(NODE[0]!, [...NODE.slice(1), 'init', '--data', dir, '--owner-email', 'owner@example.test', '--owner-name', 'Owner'], { env: env(home), encoding: 'utf8' });
    expect(init.status, init.stderr).toBe(0);
    return dir;
  };

  it('refuses a second serve on a folder a running server holds, by any spelling, and the first keeps serving', async () => {
    const home = tempDir('serve-lock');
    const dir = store(home);
    fs.symlinkSync(dir, path.join(home, 'link'));
    fs.mkdirSync(path.join(home, 'x'));
    await served(home, ['--data', dir, '--port', '0'], async (first) => {
      const second = (args: string[]) => spawnSync(NODE[0]!, [...NODE.slice(1), 'serve', ...args], { env: env(home), cwd: home, encoding: 'utf8', timeout: 20_000 });
      for (const args of [['--data', 'x/../store', '--port', '0'], ['--data', path.join(home, 'link'), '--port', '0'], ['--throwaway', '--data', dir]]) {
        refused(second(args), /another server is serving .*; stop it first, or pick another folder/);
      }
      expect((await fetch(`${first.listening}/healthz`, { headers: { connection: 'close' } })).status).toBe(200);
      // Nothing but the empty lock file: no pid, no marker.
      expect(fs.statSync(path.join(dir, 'serve.lock')).size).toBe(0);
    });
    await served(home, ['--data', dir, '--port', '0'], async (again) => { expect(again.data).toBe(dir); });
  }, 60_000);

  it('lets a new serve start after the one holding the folder was killed with SIGKILL', async () => {
    const home = tempDir('serve-lock');
    const dir = store(home);
    const killed = spawn(NODE[0]!, [...NODE.slice(1), 'serve', '--data', dir, '--port', '0'], { env: env(home) });
    await new Promise<void>((resolve, reject) => {
      readline.createInterface({ input: killed.stdout }).once('line', () => resolve());
      killed.once('exit', (code) => reject(new Error(`serve exited ${code}`)));
    });
    const gone = new Promise((r) => killed.once('exit', r));
    killed.kill('SIGKILL');
    await gone;
    await served(home, ['--data', dir, '--port', '0'], async (again) => {
      expect(again.data).toBe(dir);
      expect((await fetch(`${again.listening}/healthz`, { headers: { connection: 'close' } })).status).toBe(200);
    });
  }, 60_000);
});

describe("a throwaway page and person API on loopback without sign-in", () => {
  // As the page asks: its client header, and no sign-in headers.
  const me = (url: string, headers: Record<string, string> = {}) => fetch(`${url}/api/me`, { headers: { connection: 'close', 'x-humanctl-client': 'page', ...headers } });

  it('answers the browser on 127.0.0.1 as its placeholder owner, and a token or a proxy header still goes its own way', async () => {
    const home = tempDir('throwaway-open');
    await served(home, ['--throwaway', '--data', path.join(home, 'scratch')], async (first) => {
      const r = await me(first.listening);
      expect(r.status).toBe(200);
      expect(await r.json()).toMatchObject({ kind: 'user', email: 'owner@throwaway.invalid' });
      expect((await me(first.listening, { authorization: `Bearer ${first.token}`, [CLIENT_HEADER]: clientHeader() })).status).toBe(200);
      // An Authorization header that is no token never falls back to the local owner; nor does a proxy secret.
      expect((await me(first.listening, { authorization: 'Bearer nope', [CLIENT_HEADER]: clientHeader() })).status).toBe(401);
      expect((await me(first.listening, { 'x-humanctl-proxy-secret': 'x'.repeat(40), 'x-humanctl-email': 'owner@throwaway.invalid' })).status).toBe(401);
    });
  }, 30_000);

  it('keeps sign-in for a store with a real owner, served by --throwaway or by a plain serve', async () => {
    const home = tempDir('throwaway-open');
    const store = path.join(home, 'store');
    const init = spawnSync(NODE[0]!, [...NODE.slice(1), 'init', '--data', store, '--owner-email', 'owner@example.test', '--owner-name', 'Owner'], { env: env(home), encoding: 'utf8' });
    expect(init.status, init.stderr).toBe(0);
    await served(home, ['--throwaway', '--data', store, '--port', '0'], async (first) => { expect((await me(first.listening)).status).toBe(401); });
    await served(home, ['--data', store, '--port', '0'], async (first) => { expect((await me(first.listening)).status).toBe(401); });
  }, 30_000);

  it('keeps sign-in for a throwaway store served without --throwaway', async () => {
    const home = tempDir('throwaway-open');
    const dir = path.join(home, 'scratch');
    await served(home, ['--throwaway', '--data', dir], async () => undefined);
    await served(home, ['--data', dir, '--port', '0'], async (first) => { expect((await me(first.listening)).status).toBe(401); });
  }, 30_000);

  it('opens only on a loopback bind', () => {
    for (const h of ['127.0.0.1', '127.0.0.2', '::1', 'localhost']) expect(loopbackBind(h), h).toBe(true);
    for (const h of ['0.0.0.0', '::', '10.0.0.4', '100.64.0.42', '192.168.1.2']) expect(loopbackBind(h), h).toBe(false);
  });
});
