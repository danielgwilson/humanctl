// After finishing the last board, show "That's everything" and "See how this board went"
// above Back to Taste.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const spec = { meta: { title: 'Only', voterMode: 'solo' }, sections: [{ id: 's', title: 'Claims', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One card' }] }] }] };
  const put = s.cli(['boards', 'put', '-', '--id', 'only'], JSON.stringify(spec));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('the run\'s last handoff', () => {
  it('puts See how this board went above the filled Back to Taste', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste`);
      await page.getByRole('button', { name: /^Up next: / }).or(page.getByRole('link', { name: /^Up next: / })).first().click();
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await page.keyboard.press('ArrowRight');
      const act = page.locator('[data-slot="run-handoff"] .run-handoff-act');
      await page.getByText('That’s everything').waitFor({ timeout: 10_000 });
      await expect.poll(async () => (await act.locator('button').allInnerTexts()).map((t) => t.trim())).toEqual(['See how this board went', 'Back to Taste', 'Undo last answer']);
      expect(await act.locator('[data-slot="button"]').innerText()).toBe('Back to Taste');
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
