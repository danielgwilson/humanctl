// Show the streak after all votes save and name only visible boards. Undo hides the streak
// until the next read. A run handoff omits the streak.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: 'Claims', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One card' }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['mine', 'other']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(`Board ${id}`)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

async function answer(page: Page, id: string): Promise<void> {
  await page.goto(`${s.url}/taste/${id}`);
  await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
  await page.keyboard.press('ArrowRight');
  await page.locator('[data-slot="board-end"]').waitFor({ timeout: 10_000 });
}

describe('the streak on the end screen', () => {
  it('shows after the last answer, names this board for a picked day, and clears on Undo', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await answer(page, 'mine');
      const top = page.locator('[data-slot="board-end"] [data-slot="taste-top"]');
      await top.waitFor({ timeout: 10_000 });
      expect(await top.innerText()).toContain('Voted today');
      // The day's own board is on screen, so a picked day names it; a day of other boards would name none.
      await top.locator('.taste-days-grid i.is-today').click();
      await expect.poll(async () => await top.locator('.taste-days-caption').innerText()).toContain('Board mine');
      await page.getByRole('button', { name: 'Undo last answer' }).click();
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      expect(await page.locator('[data-slot="taste-top"]').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('is not drawn on a run\'s handoff', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste`);
      await page.getByRole('button', { name: /^Up next: / }).or(page.getByRole('link', { name: /^Up next: / })).first().click();
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await page.keyboard.press('ArrowRight');
      await page.locator('[data-slot="run-handoff"]').waitFor({ timeout: 10_000 });
      expect(await page.locator('[data-slot="taste-top"]').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
