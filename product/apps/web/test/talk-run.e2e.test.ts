// Keep recording when Continue opens the next board. Each piece belongs to the board where it was
// recorded. Use a fake Chrome microphone. The server returns 202 before transcription begins.

import { chromium, type Browser } from 'playwright-core';
import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { signedIn, startSlice, type Slice } from './harness.ts';

let live: Slice | undefined;
let browser: Browser;

const board = (title: string, ids: string[]) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: `${title} cards`, families: [{ id: 'f', name: title, judge: 'agree', items: ids.map((id, i) => ({ id, n: i + 1, title: `${title} ${i + 1}` })) }] }] });

beforeAll(async () => {
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  browser = await chromium.launch({ ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
}, 60_000);

afterEach(async () => {
  await live?.close();
  live = undefined;
});

afterAll(async () => {
  await browser?.close();
});

/**
 * Start with fresh boards and a new server even for retries. Earlier votes would change the board
 * order or leave a retry with no unanswered cards.
 */
async function fresh(boards: Array<[id: string, title: string, cards: string[]]>): Promise<Slice> {
  if (live) await live.close();
  const s = await startSlice();
  live = s;
  for (const [id, title, ids] of boards) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(title, ids)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  return s;
}

describe("the talk track across a run's handoff", () => {
  it('keeps recording through Continue, and sends each piece to the board it was recorded on', async () => {
    const s = await fresh([['first', 'Gifts', ['a1', 'a2']], ['second', 'Trips', ['b1', 'b2']]]);
    const ctx = await signedIn(browser, s, 'phone-956');
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const sent: string[] = [];
    page.on('response', (r) => { if (r.request().method() === 'POST' && r.url().includes('/talk')) sent.push(`${new URL(r.url()).pathname} ${r.status()}`); });
    let loads = 0;
    page.on('load', () => { loads += 1; });

    await page.goto(`${s.url}/taste/first?run=a1,a2`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Record a talk track' }).click();
    const stop = page.getByRole('button', { name: 'Stop the talk track' });
    await stop.waitFor({ timeout: 5000 });
    for (let i = 0; i < 2; i += 1) {
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: 'Agree', exact: true }).click();
    }
    // The handoff: Continue opens the next board's stint in place.
    const go = page.getByRole('button', { name: 'Continue' });
    await go.waitFor({ timeout: 10_000 });
    await go.click();
    await page.waitForURL(/\/taste\/second\?run=/, { timeout: 10_000 });
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    // Still recording on the next board, with no new page load.
    await stop.waitFor({ timeout: 5000 });
    await page.waitForTimeout(1500);
    await stop.click();
    const end = Date.now() + 8000;
    while (sent.length < 2 && Date.now() < end) await page.waitForTimeout(100);
    expect(sent).toEqual(['/api/boards/first/talk 202', '/api/boards/second/talk 202']);
    expect(loads).toBe(1);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 90_000);

  it('still lands a piece on its board when the board is hidden from another device mid-piece, with the hidden flag', async () => {
    const s = await fresh([['hide-me', 'Lamps', ['l1', 'l2']]]);
    const ctx = await signedIn(browser, s, 'phone-956');
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const sent: string[] = [];
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (r.request().method() === 'POST' && u.pathname.endsWith('/talk')) sent.push(`${u.pathname}${u.search} ${r.status()}`);
    });
    await page.goto(`${s.url}/taste/hide-me`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Record a talk track' }).click();
    const stop = page.getByRole('button', { name: 'Stop the talk track' });
    await stop.waitFor({ timeout: 5000 });
    await page.waitForTimeout(1500);
    // Hidden from another device while the piece is open: the piece in hand asked without ?hidden=1.
    const hid = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'board', boardId: 'hide-me', hidden: true }) });
    expect(hid.status).toBe(200);
    // Stop manually if the page has not already stopped after detecting the hidden board.
    await page.waitForTimeout(1500);
    if (await stop.isVisible()) await stop.click();
    const end = Date.now() + 8000;
    while (!sent.some((x) => x.endsWith(' 202')) && Date.now() < end) await page.waitForTimeout(100);
    // Refused as hidden, then sent again once with the board's hidden flag, and taken.
    expect(sent).toEqual(['/api/boards/hide-me/talk 403', '/api/boards/hide-me/talk?hidden=1 202']);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 90_000);
});
