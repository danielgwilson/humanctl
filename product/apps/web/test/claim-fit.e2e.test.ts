// Step down through font sizes until the statement fits. Measuring before the card has a size
// or fonts are ready can leave the first lines clipped at 28 px.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type SizeName, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

// The 476-character statement overflows all three viewports at 28 px. Font availability changes
// wrapping, so accept a fit or the smallest supported size.
const LONG = 'Every board should open on the card we chose, keep the answers we gave on any device, show the agent predictions only after we answer, let us pin notes on pictures, and carry the talk track from one board to the next without a tap. When we review several boards together, stopping to restart the microphone breaks the flow. We should be able to move from start to finish, even if it takes an hour, without thinking about the tool at all or losing a new comment in the process.';

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const spec = { meta: { title: 'Long', voterMode: 'solo' }, sections: [{ id: 's', title: 'Claims', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'The run', statement: LONG }] }] }] };
  const put = s.cli(['boards', 'put', '-', '--id', 'long'], JSON.stringify(spec));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('a long statement on a card', () => {
  for (const size of ['laptop-669', 'phone-800', 'phone-956'] as SizeName[]) {
    it(`fits its room at ${size}`, async () => {
      const ctx = await signedIn(browser, s, size);
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/taste/long`);
        await page.locator('.card-claim-text').first().waitFor({ timeout: 10_000 });
        // Measure the space below the title, leaving 12 px at the bottom.
        const fit = (): Promise<{ text: number; room: number; size: string; least: boolean }> => page.evaluate(() => {
          const sp = document.querySelector('.card-claim-text') as HTMLElement;
          const cl = sp.parentElement as HTMLElement;
          const first = cl.firstElementChild as HTMLElement;
          const room = cl.clientHeight - (first !== sp ? first.offsetHeight + 6 : 0) - 12;
          return { text: sp.offsetHeight, room, size: getComputedStyle(sp).fontSize, least: sp.classList.contains('is-fit-4') };
        });
        await expect.poll(async () => { const f = await fit(); return f.text <= f.room || f.least; }, { timeout: 5000 }).toBe(true);
        expect((await fit()).size).not.toBe('28px');
      } finally {
        await ctx.close();
      }
    }, 60_000);
  }
});
