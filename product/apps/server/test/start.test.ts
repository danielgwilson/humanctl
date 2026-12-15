// Refuse the live legacy store and folders inside or containing it. Exit with code 2 and a single line without
// writing anything.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { tempDir } from './helpers.ts';

const MAIN = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const server = (home: string, args: string[]) =>
  spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN, ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 20_000 });

/** Every path under the folders, with each file's hash and mtime: a new folder, file or change shows up. */
function tree(...dirs: string[]): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out.push(`${p}/`); walk(p); }
      else if (e.isFile()) out.push(`${p} ${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')} ${fs.statSync(p).mtimeMs}`);
      else out.push(`${p} (link)`);
    }
  };
  for (const d of dirs) walk(d);
  return out;
}

function refused(r: ReturnType<typeof server>, pattern: RegExp): void {
  expect(r.status, r.stderr).toBe(2);
  expect(r.stdout).toBe('');
  const lines = r.stderr.trim().split('\n');
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatch(pattern);
}

describe('starting the server', () => {
  it('rejects a data folder overlapping the legacy store without writing anything', () => {
    const home = tempDir('home');
    const live = path.join(home, '.humanctl', 'hub');
    fs.mkdirSync(path.join(live, 'boards'), { recursive: true });
    fs.writeFileSync(path.join(live, 'ingest.jsonl'), '{"kind":"note"}\n');
    const link = path.join(home, 'link-to-store');
    fs.symlinkSync(live, link);
    const before = tree(home);
    for (const [data, how] of [[live, 'it is'], [path.join(live, 'next'), 'it is inside'], [path.join(home, '.humanctl'), 'it contains'], [link, 'it is'], [path.join(home, '.HUMANCTL', 'HUB'), 'it is']] as const) {
      for (const cmd of [['serve', '--port', '0'], ['init', '--owner-email', 'o@example.test', '--owner-name', 'D'], ['backup'], ['token', 'issue', '--host', 'mac']]) {
        refused(server(home, [...cmd, '--data', data]), new RegExp(`^humanctl-server: refusing data folder .*: ${how} today's store`));
      }
    }
    refused(server(home, ['backup', '--data', path.join(home, 'data'), '--out', path.join(live, 'snap')]), /refusing backup folder .* it is inside today's store/);
    refused(server(home, ['import', '--data', path.join(home, 'data'), '--from', live, '--owner-email', 'o@example.test', '--owner-name', 'D']), /refusing store to import .* it is today's store/);
    expect(tree(home)).toEqual(before);
  }, 60_000);

  it('refuses a store that $HOME does not point at', () => {
    const a = tempDir('A');
    const b = tempDir('B');
    const store = path.join(a, '.humanctl', 'hub');
    fs.mkdirSync(store, { recursive: true });
    fs.writeFileSync(path.join(store, 'ingest.jsonl'), '{}\n');
    const before = tree(a, b);
    refused(server(b, ['init', '--data', store, '--owner-email', 'o@example.test', '--owner-name', 'D']), /refusing data folder .* it is today's store/);
    refused(server(b, ['init', '--data', a, '--owner-email', 'o@example.test', '--owner-name', 'D']), /refusing data folder .* it contains today's store/);
    expect(tree(a, b)).toEqual(before);
  }, 30_000);

  it('refuses to serve, back up or issue tokens from a folder that has no database, and makes no folder', () => {
    const home = tempDir('home');
    const data = path.join(home, 'data');
    refused(server(home, ['serve', '--data', data, '--port', '0']), /no data folder at .* run humanctl-server init/);
    refused(server(home, ['backup', '--data', data]), /no data folder at .*: run init first/);
    refused(server(home, ['token', 'issue', '--data', data, '--host', 'mac']), /no data folder at .*: run init first/);
    refused(server(home, ['serve', '--bogus']), /Unknown option '--bogus'/);
    expect(tree(home)).toEqual([]);
  }, 30_000);
});
