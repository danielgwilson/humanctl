// Start a temporary server with humanctl serve and post a board using the token from its first line.
// Open the board at 127.0.0.1 in Chrome without sign-in headers and vote on a card.

import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { CLIENT_HEADER, clientHeader } from '@humanctl/api/version';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const CLI = path.join(import.meta.dirname, '..', '..', 'cli', 'src', 'main.ts');
const NODE = [process.execPath, '--disable-warning=ExperimentalWarning', CLI];
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'humanctl-throwaway-page-'));
const env = { PATH: process.env.PATH ?? '', HOME: home };
let server: ChildProcessWithoutNullStreams;
let first: { listening: string; token: string };
let browser: Browser;

const board = { meta: { title: 'Lamps', voterMode: 'solo' }, sections: [{ id: 's', title: 'Lamps', families: [{ id: 'f', name: 'Lamps', judge: 'agree', items: [{ id: 'l1', n: 1, title: 'Brass' }, { id: 'l2', n: 2, title: 'Paper' }] }] }] };

beforeAll(async () => {
  server = spawn(NODE[0]!, [...NODE.slice(1), 'serve', '--port', '0', '--dir', path.join(home, 'scratch')], { env });
  first = await new Promise((resolve, reject) => {
    readline.createInterface({ input: server.stdout }).once('line', (l) => resolve(JSON.parse(l) as { listening: string; token: string }));
    let err = '';
    server.stderr.on('data', (d: Buffer) => { err += d.toString(); });
    server.once('exit', (code) => reject(new Error(`serve exited ${code}: ${err}`)));
  });
  const put = spawnSync(NODE[0]!, [...NODE.slice(1), 'boards', 'put', '-', '--id', 'lamps'], {
    env: { ...env, HUMANCTL_SERVER: first.listening, HUMANCTL_TOKEN: first.token }, cwd: home, input: JSON.stringify(board), encoding: 'utf8', timeout: 30_000,
  });
  if (put.status !== 0) throw new Error(`boards put: ${put.stderr}`);
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  browser = await chromium.launch(fs.existsSync(chrome) ? { executablePath: chrome } : {});
}, 60_000);

afterAll(async () => {
  await browser?.close();
  server?.kill('SIGTERM');
});

describe("a throwaway's page", () => {
  it('opens a board on 127.0.0.1 with no sign-in, and takes a vote', async () => {
    expect(first.listening).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const statuses: number[] = [];
    page.on('response', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) statuses.push(r.status()); });
    await page.goto(`${first.listening}/taste/lamps`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 15_000 });
    await expect(page.getByText('Brass').first().isVisible()).resolves.toBe(true);
    await page.getByRole('button', { name: 'Agree', exact: true }).click();
    const votes = async (): Promise<number> => ((await (await fetch(`${first.listening}/api/boards`, { headers: { authorization: `Bearer ${first.token}`, [CLIENT_HEADER]: clientHeader(), connection: 'close' } })).json()) as { boards: { voted: number }[] }).boards[0]!.voted;
    const end = Date.now() + 8000;
    while ((await votes()) < 1 && Date.now() < end) await page.waitForTimeout(200);
    expect(await votes()).toBe(1);
    expect(statuses.filter((s) => s === 401)).toEqual([]);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);
});
