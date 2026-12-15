// Show predictions at the end of a round unless Settings keeps them sealed (hub:end-sealed).
// Each grid square has a tooltip with the card number, family, title, answer and prediction result.
// Each case creates its own board.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, agent: 'Claude', voterMode: 'solo' }, sections: [{ id: 's', title: 'Claims', families: [{ id: 'f', name: 'Pricing', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Free tier forever', call: { v: 'agree' } },
  { id: 'c2', n: 2, title: 'Annual plans only', call: { v: 'agree' } },
] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['shown', 'sealed', 'tips', 'tips-1', 'tips-2', 'tips-next', 'tips-next-1', 'tips-next-2', 'undo', 'hold', 'hold-1', 'hold-fail']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(id)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** Answers both cards: Agree on #1 (the prediction), Disagree on #2 (two answers off). */
async function answerAll(page: Page, id: string): Promise<void> {
  await page.goto(`${s.url}/taste/${id}`);
  await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
  await page.keyboard.press('ArrowRight');
  // The second key waits for the first answer to land (the bar's count reads 1 / 2), not for a fixed time: under
  // load the card's flight can outlast any wait, and a key pressed during it is let go by.
  await expect.poll(async () => (await page.locator('[data-slot="board-shell"] > [data-slot="nav-bar"]').innerText()).replace(/\s+/g, ' '), { timeout: 10_000 }).toMatch(/1 \/ 2/);
  await page.keyboard.press('ArrowLeft');
  await page.locator('[data-slot="board-end"]').waitFor({ timeout: 10_000 });
}

describe('the end of a round', () => {
  it('shows the predictions without a tap', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await answerAll(page, 'shown');
      await page.getByText('1 of 2 matched your answer').waitFor({ timeout: 5000 });
      expect(await page.getByRole('button', { name: /^Show Claude’s predictions/ }).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('keeps them behind the button with Keep them sealed', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    await ctx.addInitScript(() => { window.localStorage.setItem('hub:end-sealed', '1'); });
    const page = await ctx.newPage();
    try {
      await answerAll(page, 'sealed');
      await page.getByRole('button', { name: /^Show Claude’s predictions/ }).waitFor({ timeout: 5000 });
      expect(await page.getByText(/matched your answer/).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('gives each square a tip on hover, including after moving between boards', { timeout: 60_000, retry: 2 }, async (ctx0) => {
    // Each attempt answers its own boards: a retry on a finished board opens in the grid, not on a card.
    const k = ctx0.task.result?.retryCount ?? 0;
    const [tipsId, nextId] = k === 0 ? ['tips', 'tips-next'] : [`tips-${k}`, `tips-next-${k}`];
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await answerAll(page, tipsId);
      await page.getByText('1 of 2 matched your answer').waitFor({ timeout: 5000 });
      await page.locator('[data-slot="board-end"] .board-end-grid i').nth(1).hover();
      const tip = page.getByRole('tooltip');
      await tip.waitFor({ timeout: 3000 });
      expect((await tip.innerText()).split('\n')).toEqual(['#2 · Pricing', 'Annual plans only', 'You: Disagree', 'Claude: Agree', 'further off']);
      await page.locator('[data-slot="board-end"] .board-end-grid i').nth(0).hover();
      await expect.poll(async () => (await tip.innerText()).split('\n').slice(-1)[0]).toBe('Predicted the same');
      await page.mouse.move(5, 5);
      await expect.poll(() => tip.count()).toBe(0);
      await page.evaluate((id) => { history.pushState(null, '', `/taste/${id}`); dispatchEvent(new PopStateEvent('popstate')); }, nextId);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await page.keyboard.press('ArrowRight');
      await expect.poll(async () => (await page.locator('[data-slot="board-shell"] > [data-slot="nav-bar"]').innerText()).replace(/\s+/g, ' '), { timeout: 10_000 }).toMatch(/1 \/ 2/);
      await page.keyboard.press('ArrowLeft');
      await page.getByText('1 of 2 matched your answer').waitFor({ timeout: 10_000 });
      await page.locator('[data-slot="board-end"] .board-end-grid i').nth(0).hover();
      await tip.waitFor({ timeout: 3000 });
      expect(await tip.innerText()).toContain('Predicted the same');
    } finally {
      await ctx.close();
    }
  });

  it('keeps the streak box\'s space while the profile loads: the figures do not move when it lands', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => { release = r; });
      await page.route('**/api/taste-profile*', async (route) => { await held; await route.continue(); });
      await answerAll(page, 'hold');
      const stats = page.locator('[data-slot="board-end"] .board-end-stats');
      const top = async (): Promise<number> => Math.round((await stats.boundingBox())!.y);
      await page.locator('[data-slot="board-end"] [data-slot="streak-hold"]').waitFor({ state: 'attached', timeout: 5000 });
      const before = await top();
      expect(await page.locator('[data-slot="board-end"] .board-end-top > [data-slot="taste-top"]').count()).toBe(0);
      release();
      await page.locator('[data-slot="board-end"] [data-slot="streak-hold"]').waitFor({ state: 'detached', timeout: 10_000 });
      await page.locator('[data-slot="board-end"] .board-end-top > [data-slot="taste-top"]').waitFor({ timeout: 5000 });
      expect(await top()).toBe(before);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('does the same at a phone width', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      let release: () => void = () => undefined;
      const held = new Promise<void>((r) => { release = r; });
      await page.route('**/api/taste-profile*', async (route) => { await held; await route.continue(); });
      await page.goto(`${s.url}/taste/hold-1`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await page.keyboard.press('ArrowRight');
      await expect.poll(async () => (await page.locator('[data-slot="board-shell"] > [data-slot="nav-bar"]').innerText()).replace(/\s+/g, ' '), { timeout: 10_000 }).toMatch(/1 \/ 2/);
      await page.keyboard.press('ArrowLeft');
      const stats = page.locator('[data-slot="board-end"] .board-end-stats');
      await stats.waitFor({ timeout: 10_000 });
      const before = Math.round((await stats.boundingBox())!.y);
      await page.locator('[data-slot="board-end"] [data-slot="streak-hold"]').waitFor({ state: 'attached', timeout: 5000 });
      release();
      await page.locator('[data-slot="board-end"] .board-end-top > [data-slot="taste-top"]').waitFor({ timeout: 10_000 });
      expect(Math.round((await stats.boundingBox())!.y)).toBe(before);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('collapses the space when the profile read fails', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.route('**/api/taste-profile*', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }));
      await answerAll(page, 'hold-fail');
      const hold = page.locator('[data-slot="board-end"] [data-slot="streak-hold"]');
      await expect.poll(async () => (await hold.boundingBox())?.height ?? 0, { timeout: 5000 }).toBeLessThan(1);
      expect(await page.locator('[data-slot="board-end"] [data-slot="taste-top"]:visible').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('has no controls band at the end; Undo last answer and Z return to the last card', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await answerAll(page, 'undo');
      expect(await page.locator('[data-slot="board-controls"]').count()).toBe(0);
      await page.getByRole('button', { name: 'Undo last answer' }).click();
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      expect(await page.locator('[data-slot="board-end"]').count()).toBe(0);
      await page.keyboard.press('ArrowLeft');
      await page.locator('[data-slot="board-end"]').waitFor({ timeout: 10_000 });
      await page.keyboard.press('z');
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
