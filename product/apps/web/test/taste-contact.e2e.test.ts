// A run can land after the list or change while Up next is held.
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const [id, title] of [['pools', 'Tide pools'], ['port', 'Harbor']] as const) {
    const board = { meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: 'Walks', families: [
      { id: 'f', name: 'Routes', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Coast path' }] },
    ] }] };
    expect(s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board)).status).toBe(0);
  }
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

it('keeps a late run from taking a tap on the list, then lets the next tap through', async () => {
  const ctx = await signedIn(browser, s, 'phone-956');
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const page = await ctx.newPage();
  try {
    const opened: string[] = [];
    page.on('request', (r) => { if (r.url().endsWith('/opened')) opened.push(r.url()); });
    await page.route('**/api/taste-run', async (route) => {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await page.goto(s.url + '/taste');
    await page.locator('[data-slot="taste-top"]').waitFor();
    const row = page.locator('.board-list-row').first();
    await row.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const point = await row.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    });
    const touch = await ctx.newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    release();
    const next = page.getByRole('button', { name: /^Up next:/ });
    await next.waitFor();
    expect(await next.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    expect(page.url()).toBe(s.url + '/taste');
    expect(await page.evaluate(() => localStorage.getItem('hub:run' + ':' + document.documentElement.dataset.humanctlProfile))).toBeNull();
    expect(opened).toEqual([]);
    await row.tap();
    await page.waitForURL(/\/taste\/(port|pools)$/);
    await expect.poll(() => opened.length).toBe(1);
  } finally {
    release();
    // Navigation can start a final intercepted refresh. Let that response finish before disposal.
    await page.unrouteAll({ behavior: 'wait' });
    await ctx.close();
  }
});

it('does not start a replacement run when Space is released', async () => {
  const ctx = await signedIn(browser, s, 'laptop-797');
  const page = await ctx.newPage();
  try {
    await page.goto(s.url + '/taste');
    const next = page.getByRole('button', { name: /^Up next:/ });
    const pools = (await next.innerText()).includes('Harbor');
    const title = pools ? 'Tide pools' : 'Harbor';
    const id = pools ? 'pools' : 'port';
    await next.focus();
    await page.keyboard.down('Space');
    expect(await next.evaluate((el) => document.activeElement === el)).toBe(true);
    // A startup refresh can ask again before keydown. Only replace the run while Space is held.
    await page.route('**/api/taste-run', async (route) => {
      const response = await route.fetch();
      const data = await response.json() as { run: { next: { boardId: string; title: string } } };
      Object.assign(data.run.next, { boardId: id, title });
      await route.fulfill({ response, json: data });
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await next.filter({ hasText: title }).waitFor();
    await page.keyboard.up('Space');
    expect(page.url()).toBe(s.url + '/taste');
    expect(await page.evaluate(() => localStorage.getItem('hub:run' + ':' + document.documentElement.dataset.humanctlProfile))).toBeNull();
    await next.press('Space');
    await page.waitForURL(s.url + '/taste/' + id + '?run=c1');
  } finally {
    // Navigation can start a final intercepted refresh. Let that response finish before disposal.
    await page.unrouteAll({ behavior: 'wait' });
    await ctx.close();
  }
});

it('keeps a press on a group from opening the only Board left in it', async () => {
  const ctx = await signedIn(browser, s, 'phone-956');
  const page = await ctx.newPage();
  try {
    let together = true;
    await page.route('**/api/boards', async (route) => {
      const response = await route.fetch();
      const data = await response.json() as { boards: Array<{ boardId: string; group?: string }> };
      if (!together) data.boards = data.boards.filter((b) => b.boardId === 'port');
      for (const board of data.boards) board.group = 'port';
      await route.fulfill({ response, json: data });
    });
    await page.goto(s.url + '/taste');
    const group = page.getByRole('button', { name: /^Harbor/, expanded: false });
    await group.focus();
    await page.keyboard.down('Space');
    together = false;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await group.waitFor({ state: 'detached' });
    await page.keyboard.up('Space');
    expect(page.url()).toBe(s.url + '/taste');
    await page.locator('.board-list-row', { hasText: 'Harbor' }).tap();
    await page.waitForURL(s.url + '/taste/port');
  } finally {
    // Navigation can start a final intercepted refresh. Let that response finish before disposal.
    await page.unrouteAll({ behavior: 'wait' });
    await ctx.close();
  }
});
