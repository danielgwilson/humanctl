// After a live update, animate each Taste progress bar from its previous value to the new value.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const items = [1, 2, 3, 4].map((n) => ({ id: `c${n}`, n, title: `Card ${n}` }));
const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items }] }] };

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

async function vote(card: string): Promise<void> {
  const r = await fetch(`${s.url}/api/boards/gift/votes/${card}`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'agree' }) });
  if (r.status !== 200) throw new Error(`vote: ${r.status}`);
}

/** The bar's fill (scaleX of its ::after) on each frame for `ms`, from the moment `start` runs. */
async function fills(page: Page, start: () => Promise<void>, ms = 1500): Promise<number[]> {
  await page.evaluate((ms) => {
    const w = window as unknown as { __fills: number[] };
    w.__fills = [];
    const t0 = performance.now();
    const tick = (): void => {
      const bar = document.querySelector('[data-slot="board-list"] .board-list-bar');
      if (bar) {
        const m = getComputedStyle(bar, '::after').transform;
        const a = m && m !== 'none' ? Number(m.slice(m.indexOf('(') + 1).split(',')[0]) : 0;
        w.__fills.push(Math.round(a * 1000) / 1000);
      }
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
  await start();
  await page.waitForTimeout(ms + 100);
  return page.evaluate(() => (window as unknown as { __fills: number[] }).__fills);
}

describe('the Taste bars', () => {
  it('glide to a value a live read brings while Taste shows', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await vote('c1');
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"] .board-list-bar').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    // A vote elsewhere, then a read (focus reads again, as a live change does).
    const seen = await fills(page, async () => {
      await vote('c2');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    });
    expect(seen[0]).toBe(0.25);
    expect(seen.at(-1)).toBe(0.5);
    expect(seen.some((f) => f > 0.25 && f < 0.5), JSON.stringify(seen)).toBe(true);
    await ctx.close();
  }, 60_000);

  it('animate from their prior values when returning from a board after voting', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    const bar = page.locator('[data-slot="board-list"] .board-list-bar');
    await bar.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    const before = await page.evaluate(() => { const m = getComputedStyle(document.querySelector('[data-slot="board-list"] .board-list-bar')!, '::after').transform; return Number(m.slice(m.indexOf('(') + 1).split(',')[0]); });
    // Open the board from its row, answer the top card with the arrow key, and come back.
    await page.locator('[data-slot="board-list"] .board-list-row').first().click();
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(800);
    const back = await fills(page, async () => { await page.goBack(); });
    await page.waitForURL(/\/taste$/);
    const after = back.at(-1)!;
    expect(after).toBeGreaterThan(before);
    expect(back[0] ?? before, JSON.stringify(back)).toBeLessThanOrEqual(before + 0.001);
    expect(back.some((f) => f > before + 0.001 && f < after - 0.001), JSON.stringify({ before, back })).toBe(true);
    await ctx.close();
  }, 60_000);

  it('glide from their last drawn value when the board was opened another way (a link, a feed card)', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"] .board-list-bar').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    const before = await page.evaluate(() => { const m = getComputedStyle(document.querySelector('[data-slot="board-list"] .board-list-bar')!, '::after').transform; return Number(m.slice(m.indexOf('(') + 1).split(',')[0]); });
    // An address the page goes to itself, as a feed card or a link does: no row tap saves the bars.
    await page.evaluate(() => { window.history.pushState({ humanctl: 'board' }, '', '/taste/gift'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(800);
    const back = await fills(page, async () => { await page.goBack(); });
    await page.waitForURL(/\/taste$/);
    const after = back.at(-1)!;
    expect(after).toBeGreaterThan(before);
    expect(back.some((f) => f > before + 0.001 && f < after - 0.001), JSON.stringify({ before, back })).toBe(true);
    await ctx.close();
  }, 60_000);
});
