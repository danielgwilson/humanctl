// On phones, card details should show the HTML frame, palette bands or video controls as appropriate,
// alongside support for pictures and A or B pairs.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string, item: Record<string, unknown>) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: 'Looks', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title, ...item }] }] }] });
const BOARDS: Record<string, unknown> = {
  page: board('A report header', { kind: 'html', html: '<div style="padding:16px;font:600 20px system-ui">November</div>', ratio: 1.6 }),
  colors: board('Orchard', { kind: 'palette', palette: [{ hex: '#2F4A1E', name: 'Moss', role: 'background' }, { hex: '#F2C14E', name: 'Pear', role: 'accent' }, { hex: '#FBF7EE', name: 'Paper', role: 'text' }] }),
  clip: board('The swipe', { kind: 'video', file: 'clip.mp4' }),
};

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const [id, spec] of Object.entries(BOARDS)) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(spec));
    if (put.status !== 0) throw new Error(`boards put ${id}: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

async function details(page: Page, id: string): Promise<void> {
  await page.goto(`${s.url}/taste/${id}`);
  const card = page.locator('[data-slot="board-card"]').first();
  await card.waitFor({ timeout: 10_000 });
  await card.tap();
  await page.getByPlaceholder('Comment on this card').waitFor({ timeout: 5000 });
}

describe('a card\'s details on a phone', () => {
  it('draws the media of an HTML, a palette and a video card', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      const drawer = page.locator('[data-slot="board-details"]');
      await details(page, 'page');
      await expect.poll(() => drawer.locator('.board-details-html iframe').count()).toBe(1);
      await details(page, 'colors');
      await expect.poll(() => drawer.locator('.card-swatches > span').count()).toBe(3);
      expect(await drawer.locator('.card-swatches > span').first().innerText()).toContain('Moss');
      await details(page, 'clip');
      await expect.poll(() => drawer.locator('video.board-details-video[controls]').count()).toBe(1);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
