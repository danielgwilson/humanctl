// Opening the Taste profile by tap slides it in over 420 ms. A keyboard shortcut fades it in over
// 160 ms. Forward slides it in again. A transition targeting only transform misses Tailwind's
// translate property and can make the screen appear in a single frame.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const put = s.cli(['boards', 'put', '-', '--id', 'gift'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  const vote = await fetch(`${s.url}/api/boards/gift/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'agree' }) });
  if (vote.status !== 200) throw new Error(`vote: ${vote.status}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** The profile screen's left edge, opacity and visibility on each frame for `ms`, from the moment `start` runs. */
async function frames(page: Page, start: () => Promise<void>, ms = 600): Promise<Array<{ x: number; o: number; v: boolean }>> {
  await page.evaluate((ms) => {
    const w = window as unknown as { __frames: Array<{ x: number; o: number; v: boolean }> };
    w.__frames = [];
    const t0 = performance.now();
    const tick = (): void => {
      const box = document.querySelectorAll<HTMLElement>('[data-slot="push-screen"]');
      const it = [...box].find((b) => b.textContent?.includes('Taste profile'));
      if (it) w.__frames.push({ x: Math.round(it.getBoundingClientRect().left), o: Number(getComputedStyle(it).opacity), v: getComputedStyle(it).visibility === 'visible' });
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
  await start();
  await page.waitForTimeout(ms + 100);
  return page.evaluate(() => (window as unknown as { __frames: Array<{ x: number; o: number; v: boolean }> }).__frames);
}

describe('a pushed screen', () => {
  it('slides in on a tap and fades in place on a key press', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    const row = page.getByRole('button', { name: /^Taste profile/ });
    await row.waitFor({ timeout: 10_000 });
    const width = await page.evaluate(() => window.innerWidth);

    // A tap: the left edge passes through the frames between off screen and in place.
    const slid = await frames(page, () => row.click());
    await page.waitForURL(/profile=1/);
    expect(slid.some((f) => f.x > 0 && f.x < width), JSON.stringify(slid.map((f) => f.x))).toBe(true);
    expect(slid.at(-1)?.x).toBe(0);

    await page.keyboard.press('Escape');
    await page.waitForURL(/\/taste$/);
    await page.waitForTimeout(600);

    // A key: in place on every frame, its opacity rising through the frames between 0 and 1.
    await row.focus();
    const faded = await frames(page, () => page.keyboard.press('Enter'));
    await page.waitForURL(/profile=1/);
    const shown = faded.filter((f) => f.v);
    expect(shown.every((f) => f.x === 0), JSON.stringify(faded)).toBe(true);
    expect(faded.some((f) => f.o > 0 && f.o < 1), JSON.stringify(faded.map((f) => f.o))).toBe(true);
    expect(faded.at(-1)?.o).toBe(1);

    // Back closes the profile and Forward reopens it with a slide.
    await page.goBack();
    await page.waitForURL(/\/taste$/);
    await page.waitForTimeout(600);
    const forward = await frames(page, async () => { await page.goForward(); });
    await page.waitForURL(/profile=1/);
    expect(forward.some((f) => f.x > 0 && f.x < width), JSON.stringify(forward)).toBe(true);
    expect(forward.at(-1)).toMatchObject({ x: 0, o: 1 });
    await ctx.close();
  }, 60_000);
});
