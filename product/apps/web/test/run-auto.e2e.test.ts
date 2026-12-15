// With Open by itself enabled (hub:run-auto), count down for three seconds before opening the
// next set of cards. A key other than the three Continue shortcuts or a press outside the button
// cancels the countdown and leaves Continue available.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string, id: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: `${title} section`, families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [{ id, n: 1, title: `${title} card` }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const [b, c] of [['one', 'a1'], ['two', 'b1'], ['three', 'c1']] as const) {
    const put = s.cli(['boards', 'put', '-', '--id', b], JSON.stringify(board(b, c)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** Takes the run's first stint from Up next on Taste and answers its one card; the handoff shows. */
async function firstStint(page: Page): Promise<string> {
  await page.goto(`${s.url}/taste`);
  await page.getByRole('link', { name: /^Up next:/ }).or(page.getByRole('button', { name: /^Up next:/ })).first().click();
  await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
  const first = new URL(page.url()).pathname;
  await page.keyboard.press('ArrowRight');
  await page.locator('[data-slot="run-handoff"]').waitFor({ timeout: 10_000 });
  return first;
}

describe('Open by itself at a handoff', () => {
  it('counts down and opens the next stint', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    await ctx.addInitScript(() => { window.localStorage.setItem('hub:run-auto', '1'); });
    const page = await ctx.newPage();
    try {
      const first = await firstStint(page);
      await page.getByRole('button', { name: /^Opening in [1-3]/ }).waitFor({ timeout: 5000 });
      // Keep one element and one three-second animation across countdown renders. Restarting the
      // animation on every tick can fill the bar in half the intended time.
      const read = () => page.evaluate(() => {
        const bar = document.querySelector('.run-handoff-bar') as (HTMLElement & { tag?: number }) | null;
        if (!bar) return null;
        bar.tag ??= Math.random();
        const a = bar.getAnimations()[0];
        return { tag: bar.tag, ms: getComputedStyle(bar).animationDuration, at: Number(a?.currentTime ?? -1) };
      });
      const r0 = await read();
      await page.waitForTimeout(800);
      const r1 = await read();
      expect(r0 && r1 && r1.tag === r0.tag && r1.ms === r0.ms).toBe(true);
      expect(r1!.at - r0!.at).toBeGreaterThan(600);
      expect(r1!.at).toBeLessThan(2400);
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 6000 }).not.toBe(first);
      expect(new URL(page.url()).search).toMatch(/^\?run=/);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('stops on another key, and stays stopped', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    await ctx.addInitScript(() => { window.localStorage.setItem('hub:run-auto', '1'); });
    const page = await ctx.newPage();
    try {
      const first = await firstStint(page);
      await page.getByRole('button', { name: /^Opening in [1-3]/ }).waitFor({ timeout: 5000 });
      await page.keyboard.press('x');
      await page.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 2000 });
      await page.waitForTimeout(3500);
      expect(new URL(page.url()).pathname).toBe(first);
      expect(await page.getByRole('button', { name: /^Opening in/ }).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('waits for Continue with the setting off', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      const first = await firstStint(page);
      await page.getByRole('button', { name: /^Continue/ }).waitFor({ timeout: 10_000 });
      await page.waitForTimeout(3500);
      expect(new URL(page.url()).pathname).toBe(first);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
