// Preserve the draft in both the phone drawer and desktop panel until a send, vote, skip or card change
// submits it. A refresh during typing must keep trailing spaces, or the next word joins the previous one.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['phone', 'laptop']) {
    const board = { meta: { title: `Comments on a ${id}`, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Plans', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it this week' }, { id: 'c2', n: 2, title: 'Cut the beta' }] }] }] };
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const comments = async (board: string): Promise<string[]> =>
  ((await (await fetch(`${s.url}/api/boards/${board}`, { headers: s.api })).json()) as { cardList: Array<{ id: string; pins: Array<{ text: string }> }> }).cardList.find((c) => c.id === 'c1')!.pins.map((p) => p.text);

/** Types a sentence with a pause after "removes ", long enough for a read of the board to land, then sends it. */
async function typeWithPause(page: Page, board: string): Promise<void> {
  const bar = page.getByPlaceholder('Comment on this card');
  await bar.click();
  await page.keyboard.type('it removes ', { delay: 40 });
  await page.waitForTimeout(2000);
  // Typing sends nothing, and the bar still holds the space.
  expect(await comments(board)).toEqual([]);
  expect(await bar.inputValue()).toBe('it removes ');
  await page.keyboard.type('the space', { delay: 40 });
  expect(await bar.inputValue()).toBe('it removes the space');
  await page.getByRole('button', { name: 'Send reply' }).click();
  await expect.poll(() => comments(board), { timeout: 8000 }).toEqual(['it removes the space']);
  expect(await bar.inputValue()).toBe('');
}

describe('comment drafts while typing', () => {
  it('keeps the trailing space until the send in the phone drawer', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/phone`);
    await page.getByRole('group', { name: /^Ship it this week/ }).tap({ timeout: 10_000 });
    await page.getByPlaceholder('Comment on this card').waitFor({ timeout: 5000 });
    await typeWithPause(page, 'phone');
    await ctx.close();
  }, 60_000);

  it('keeps the trailing space until the send in the laptop panel', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/laptop`);
    await page.getByPlaceholder('Comment on this card').waitFor({ timeout: 10_000 });
    await typeWithPause(page, 'laptop');
    await ctx.close();
  }, 60_000);
});
