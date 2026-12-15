// Render the cached board list and last-open board before the server responds (lib/boards-copy.ts).
// A successful response replaces the copy. A failure leaves it visible with a warning. Ignore copies
// older than a day or owned by another user. Reading the cache must never cause a write.

import type { Browser, BrowserContext, Page, Request } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Plans', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it this week' }, { id: 'c2', n: 2, title: 'Cut the beta' }] }] }] });
const put = (id: string, title: string): void => {
  const r = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(title)));
  if (r.status !== 0) throw new Error(`boards put: ${r.err}`);
};

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  put('copy-a', 'Copy alpha');
  put('copy-b', 'Copy beta');
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const ROWS = '[data-slot="board-list"] .board-list-row';
const LIST_KEY = 'humanctl:boards-copy:v1';
const BOARD_KEY = 'humanctl:board-copy:v1';

/** A context that has seen Taste and a board once, so a copy of each is on the device. */
async function visited(): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await signedIn(browser, s, 'phone-956');
  const page = await ctx.newPage();
  await page.goto(`${s.url}/taste`);
  await page.locator(ROWS).first().waitFor();
  await page.goto(`${s.url}/taste/copy-a`);
  await page.getByText('Ship it this week').first().waitFor();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k + ':' + document.documentElement.dataset.humanctlProfile) !== null, BOARD_KEY)).toBe(true);
  return { ctx, page };
}

/** Holds the page's reads of the feed and boards until `release()`, or fails them with `abort`. */
async function hold(ctx: BrowserContext, how: 'hold' | 'abort'): Promise<{ release: () => void }> {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await ctx.route(/\/api\/(feed|boards)(\/[^/?]+)?(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') { await route.continue(); return; }
    if (how === 'abort') { await route.abort('connectionrefused'); return; }
    await gate;
    await route.continue();
  });
  return { release };
}

const writes = (page: Page): Request[] => {
  const seen: Request[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && !/\/api\/taste-run$/.test(r.url())) seen.push(r); });
  return seen;
};

describe('the board list copy', () => {
  it('draws the list before the read lands, then the read replaces it', async () => {
    const { ctx, page } = await visited();
    const gate = await hold(ctx, 'hold');
    const sent = writes(page);
    await page.goto(`${s.url}/taste`);
    await page.locator(ROWS).first().waitFor();
    expect(await page.locator(ROWS).count()).toBe(2);
    expect(await page.locator(ROWS).first().textContent()).toMatch(/Copy (alpha|beta)/);
    // Nothing is written while only the copy is on screen.
    expect(sent).toEqual([]);
    // A board put while the read is held shows only once the read lands.
    put('copy-c', 'Copy gamma');
    gate.release();
    await expect.poll(() => page.locator(ROWS).count()).toBe(3);
    await ctx.close();
  }, 60_000);

  it('keeps the list when the read fails, and says it is a saved list', async () => {
    const { ctx, page } = await visited();
    await hold(ctx, 'abort');
    const sent = writes(page);
    await page.goto(`${s.url}/taste`);
    await page.locator(ROWS).first().waitFor();
    await expect.poll(() => page.getByText(/showing a saved list/).count()).toBeGreaterThan(0);
    expect(await page.locator(ROWS).count()).toBeGreaterThanOrEqual(2);
    expect(sent).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('does not draw a copy older than a day or one from another person', async () => {
    const { ctx, page } = await visited();
    await hold(ctx, 'hold');
    const good = await page.evaluate((k) => localStorage.getItem(k + ':' + document.documentElement.dataset.humanctlProfile), LIST_KEY);
    const aged = { at: Date.now() - 25 * 60 * 60 * 1000 };
    const other = { person: 'someone-else' };
    for (const patch of [aged, other]) {
      await page.evaluate(([key, p]) => {
        const c = JSON.parse(localStorage.getItem(key + ':' + document.documentElement.dataset.humanctlProfile) ?? 'null') as object;
        localStorage.setItem(key + ':' + document.documentElement.dataset.humanctlProfile, JSON.stringify({ ...c, ...(p as object) }));
      }, [LIST_KEY, patch] as const);
      await page.goto(`${s.url}/taste`);
      await page.waitForTimeout(1500);
      expect(await page.locator(ROWS).count()).toBe(0);
      expect(await page.getByText('Loading').count()).toBeGreaterThan(0);
      // A copy that may not be drawn is taken off the device.
      expect(await page.evaluate((k) => localStorage.getItem(k + ':' + document.documentElement.dataset.humanctlProfile), LIST_KEY)).toBeNull();
      // Put a good copy back for the next case.
      await page.evaluate(([key, v]) => localStorage.setItem(key + ':' + document.documentElement.dataset.humanctlProfile, v as string), [LIST_KEY, good] as const);
    }
    await ctx.close();
  }, 90_000);
});

describe('the last-open board copy', () => {
  it('draws the board before the read lands, keeps it when the read fails, and writes nothing', async () => {
    const { ctx, page } = await visited();
    const gate = await hold(ctx, 'hold');
    const sent = writes(page);
    await page.goto(`${s.url}/taste/copy-a`);
    await page.getByText('Ship it this week').first().waitFor({ timeout: 5000 });
    expect(sent).toEqual([]);
    gate.release();
    await page.waitForTimeout(500);
    // The read that landed marks the board opened, as it does without a copy; from here, only a copy is on screen.
    sent.length = 0;
    await ctx.unroute(/\/api\/(feed|boards)(\/[^/?]+)?(\?.*)?$/);
    await hold(ctx, 'abort');
    await page.goto(`${s.url}/taste/copy-a`);
    await page.getByText('Ship it this week').first().waitFor({ timeout: 5000 });
    await expect.poll(() => page.getByText(/showing the copy this device saved/).count()).toBeGreaterThan(0);
    expect(sent).toEqual([]);
    await ctx.close();
  }, 90_000);

  it('does not draw another board from the copy', async () => {
    const { ctx, page } = await visited();
    await hold(ctx, 'hold');
    await page.goto(`${s.url}/taste/copy-b`);
    await page.waitForTimeout(1500);
    expect(await page.getByText('Ship it this week').count()).toBe(0);
    await ctx.close();
  }, 60_000);
});
