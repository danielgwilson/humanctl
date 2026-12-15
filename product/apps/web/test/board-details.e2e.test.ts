// Keep the board details preference across upgrades. The hub:board-details key stores '0' for
// a hidden panel. Showing the panel removes the key.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const FOLDED = { meta: { title: 'Folds', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Cards', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player', desc: 'A **short** line.\n\n- one\n- two', why: 'It is on the board.' }] }] }] };
const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }, { id: 'c2', n: 2, title: 'A pasta maker' }] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const put = s.cli(['boards', 'put', '-', '--id', 'gift'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('the board details panel', () => {
  it("starts with details hidden for a saved zero, then I shows the panel and clears the key", async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    await ctx.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('hub:board-details', '0'); sessionStorage.setItem('seeded', '1'); } });
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/gift`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    expect(await page.getByPlaceholder('Comment on this card').count()).toBe(0);
    await page.keyboard.press('i');
    await page.getByPlaceholder('Comment on this card').first().waitFor({ timeout: 5000 });
    expect(await page.evaluate(() => localStorage.getItem('hub:board-details'))).toBeNull();
    // Hiding the panel again restores the saved zero.
    await page.keyboard.press('i');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => localStorage.getItem('hub:board-details'))).toBe('0');
    await page.reload();
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    expect(await page.getByPlaceholder('Comment on this card').count()).toBe(0);
    await ctx.close();
  }, 60_000);

  it('Space on a fold row opens that fold and leaves the panel showing; the summary line draws its bold', async () => {
    const put = s.cli(['boards', 'put', '-', '--id', 'folds'], JSON.stringify(FOLDED));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/folds`);
    await page.getByPlaceholder('Comment on this card').first().waitFor({ timeout: 10_000 });
    expect(await page.locator('.board-details-summary b').innerText()).toBe('short');
    const row = page.locator('summary', { hasText: 'More' });
    await row.focus();
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    expect(await page.getByPlaceholder('Comment on this card').count()).toBe(1);
    expect(await row.evaluate((el) => (el.parentElement as HTMLDetailsElement).open)).toBe(true);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    expect(await page.getByPlaceholder('Comment on this card').count()).toBe(1);
    expect(await row.evaluate((el) => (el.parentElement as HTMLDetailsElement).open)).toBe(false);
    await ctx.close();
  }, 60_000);
});
