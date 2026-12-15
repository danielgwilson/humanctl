// A run started with Hidden on includes hidden boards. If Hidden turns off before Continue, skip
// those boards and explain why. Use a separate server for each test because votes affect run order.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, type Slice } from './harness.ts';

let browser: Browser;
beforeAll(async () => { browser = await launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

const board = (title: string, id: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: `${title} claims`, families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [{ id, n: 1, title: `${title} card` }] }] }] });

/** Boards put oldest first (the run deals new boards newest first), the hidden one hidden. */
async function slice(boards: Array<[string, string]>, hidden: string): Promise<Slice> {
  const s = await startSlice();
  for (const [b, c] of boards) {
    const put = s.cli(['boards', 'put', '-', '--id', b], JSON.stringify(board(b, c)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  const r = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'board', boardId: hidden, hidden: true }) });
  if (r.status !== 200) throw new Error(`hide: ${r.status}`);
  return s;
}

/** Enable Hidden from Taste, start Up next and answer the first card. Leaving a board turns Hidden off. */
async function runWithHiddenShown(page: Page, s: Slice): Promise<void> {
  await page.goto(`${s.url}/taste`);
  await moreItem(page, /^Show hidden/);
  await page.locator('[data-slot="hidden-bar"], [aria-pressed="true"][aria-label="More"]').first().waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: /^Up next: / }).or(page.getByRole('link', { name: /^Up next: / })).first().click();
  await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
  await page.keyboard.press('ArrowRight');
  await page.locator('[data-slot="run-handoff"]').waitFor({ timeout: 10_000 });
}

describe('hidden boards in a run', () => {
  it('deals the hidden board to a run opened while hidden things show, and opens it', async () => {
    const s = await slice([['hid', 'h1'], ['vis', 'v1']], 'hid');
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await runWithHiddenShown(page, s);
      await page.locator('[data-slot="run-handoff"]').getByText('hid', { exact: true }).waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: /^Continue/ }).click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 5000 }).toBe('/taste/hid');
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      expect(await page.getByText('This board is hidden').count()).toBe(0);
    } finally {
      await ctx.close();
      await s.close();
    }
  }, 120_000);

  it('drops a hidden next board from the handoff as soon as hidden things go off, and says so', async () => {
    const s = await slice([['vis2', 'w1'], ['hid', 'h1'], ['vis', 'v1']], 'hid');
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await runWithHiddenShown(page, s);
      await page.locator('[data-slot="run-handoff"]').getByText('hid', { exact: true }).waitFor({ timeout: 10_000 });
      // Simulate switching apps during the handoff to turn Hidden off.
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      });
      // Remove the hidden title before the next tap, explain why and offer the next visible board.
      await expect.poll(() => page.locator('[data-slot="run-handoff"]').getByText('hid', { exact: true }).count(), { timeout: 2000 }).toBe(0);
      await page.getByText('Hidden boards are locked here, so this run goes on without them.').waitFor({ timeout: 10_000 });
      await page.locator('[data-slot="run-handoff"]').getByText('vis2', { exact: true }).waitFor({ timeout: 10_000 });
      expect(new URL(page.url()).pathname).toBe('/taste/vis');
      expect(await page.evaluate(() => (JSON.parse(window.localStorage.getItem('hub:run' + ':' + document.documentElement.dataset.humanctlProfile) ?? '{}') as { hidden?: boolean }).hidden)).toBeUndefined();
    } finally {
      await ctx.close();
      await s.close();
    }
  }, 120_000);

  it('takes a hidden board off Taste\'s Up next when hidden things go off', async () => {
    const s = await slice([['vis', 'v1'], ['hid', 'h1']], 'hid');
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste`);
      await moreItem(page, /^Show hidden/);
      const upHid = page.getByText('Up next: hid', { exact: true });
      await upHid.waitFor({ timeout: 10_000 });
      // The ask made without hidden boards lands 3 s late: the hidden board must still leave at once.
      await page.route('**/api/taste-run', async (r) => { await new Promise((res) => setTimeout(res, 3000)); await r.continue(); });
      await moreItem(page, 'Hide again');
      await expect.poll(() => upHid.count(), { timeout: 2000 }).toBe(0);
      await page.getByText('Up next: vis', { exact: true }).waitFor({ timeout: 10_000 });
    } finally {
      await ctx.close();
      await s.close();
    }
  }, 120_000);
});
