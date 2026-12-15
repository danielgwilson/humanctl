// The skill's throwaway server, as today's skill writes it: `humanctl serve --port N --dir "$(mktemp -d)"`, then
// `HUMANCTL_SERVER=... humanctl post ...`. serve --dir hands the folder to the server as a throwaway, whose first
// line carries a token for this machine, and a post with that token lands. A folder that holds files is refused.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { describe, expect, it } from 'vitest';

const CLI = path.join(import.meta.dirname, '..', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning', CLI];

describe('serve --dir', () => {
  it('starts a throwaway server whose token takes a post', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-cli-throwaway-'));
    const dir = path.join(home, 'scratch-server');
    const env = { PATH: process.env.PATH ?? '', HOME: home };
    const child = spawn(NODE[0]!, [...NODE.slice(1), 'serve', '--port', '0', '--dir', dir], { env });
    try {
      const first = await new Promise<{ listening: string; token: string; host: string }>((resolve, reject) => {
        readline.createInterface({ input: child.stdout }).once('line', (l) => resolve(JSON.parse(l) as { listening: string; token: string; host: string }));
        let err = '';
        child.stderr.on('data', (d: Buffer) => { err += d.toString(); });
        child.once('exit', (code) => reject(new Error(`serve exited ${code}: ${err}`)));
      });
      expect(first.listening).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(first.token).toMatch(/^hct_/);
      const post = spawnSync(NODE[0]!, [...NODE.slice(1), 'post', 'Hello from a throwaway', '--summary', 'One line.'], {
        env: { ...env, HUMANCTL_SERVER: first.listening, HUMANCTL_TOKEN: first.token }, cwd: home, encoding: 'utf8', timeout: 30_000,
      });
      expect(post.status, post.stderr).toBe(0);
      expect(JSON.parse(post.stdout)).toMatchObject({ ok: true, key: expect.stringMatching(new RegExp(`^post:${first.host}/`)) });
    } finally {
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r));
    }
  }, 60_000);

  it('refuses a folder that holds files, and leaves it as it was', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-cli-throwaway-'));
    const project = path.join(home, 'project');
    fs.mkdirSync(project);
    fs.writeFileSync(path.join(project, 'notes.md'), '# mine\n');
    const r = spawnSync(NODE[0]!, [...NODE.slice(1), 'serve', '--port', '0', '--dir', project], { env: { PATH: process.env.PATH ?? '', HOME: home }, encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/holds files and no store/);
    expect(fs.readdirSync(project)).toEqual(['notes.md']);
  }, 60_000);
});
