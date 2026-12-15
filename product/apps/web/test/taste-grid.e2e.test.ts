// Taste defaults to a list and remembers the selected view on this device. On phones, the grid shows
// two square tiles per row. Each tile shows up to four images, favoring Love and Like votes unless
// Settings selects the first pictures. Make this the cover overrides the preview.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

/** A w by h PNG of one gray. */
function png(w: number, h: number, shade: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, shade)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  // A board of six pictures, and one of words only.
  const put = (id: string, title: string, items: Array<Record<string, unknown>>, files: Record<string, Buffer> = {}): void => {
    const dir = path.join(s.home, id);
    fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
    const spec = { meta: { title, voterMode: 'solo', answers: 4 }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items }] }] };
    fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(spec)}</script>`);
    for (const [f, b] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), b);
    fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify(Object.fromEntries(Object.keys(files).map((f) => [f, f]))));
    const r = s.cli(['boards', 'put', dir, '--id', id]);
    if (r.status !== 0) throw new Error(`boards put ${id}: ${r.err}`);
  };
  const pics = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `c${n}`, n, title: `Icon ${n}`, kind: 'image', file: `img/${n}.png` }));
  put('icons', 'App icons', pics, Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`img/${n}.png`, png(60, 60, 40 * n)])));
  put('words', 'Names', [{ id: 'w1', n: 1, title: 'Tidepool' }, { id: 'w2', n: 2, title: 'Orchard' }]);
  // Rate the fifth picture Love and the second Like so they lead the preview.
  for (const [card, v] of [['c5', 'love'], ['c2', 'like']] as const) {
    const r = await fetch(`${s.url}/api/boards/icons/votes/${card}`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v }) });
    if (r.status !== 200) throw new Error(`vote ${card}: ${r.status}`);
  }
}, 90_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** The files a tile shows, in order. */
const tileFiles = async (page: Page, title: string): Promise<string[]> =>
  (await page.locator('[data-slot="board-tiles"] .board-tile', { hasText: title }).locator('img').evaluateAll((els) => els.map((e) => (e as HTMLImageElement).getAttribute('src') ?? '')))
    .map((u) => u.replace(/^.*\/files\//, '').replace(/\?.*$/, ''));

describe('the Taste grid on a phone', () => {
  it('opens on the list, switches to the grid and back by tap and by key, and keeps the choice across a reload', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').first().waitFor({ timeout: 10_000 });
    expect(await page.locator('[data-slot="board-tiles"]').count()).toBe(0);

    await moreItem(page, 'Show as a grid');
    await page.locator('[data-slot="board-tiles"]').first().waitFor({ timeout: 5000 });
    expect(await page.locator('[data-slot="board-list"]').count()).toBe(0);
    // Two across: the two tiles of today's group share a row.
    const boxes = await page.locator('[data-slot="board-tiles"] .board-tile-face').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }));
    expect(boxes).toHaveLength(2);
    expect(boxes[0]!.top).toBe(boxes[1]!.top);
    expect(boxes.every((b) => b.w === b.h)).toBe(true);
    // Show Love, then Like, then the first pictures. Use the board tile if there are no pictures.
    expect(await tileFiles(page, 'App icons')).toEqual(['img/5.png', 'img/2.png', 'img/1.png', 'img/3.png']);
    expect(await page.locator('[data-slot="board-tiles"] .board-tile', { hasText: 'Names' }).locator('.board-tile-icon svg').count()).toBe(1);
    const words = await page.locator('[data-slot="board-tiles"] .board-tile', { hasText: 'App icons' }).locator('.board-tile-word').allTextContents();
    expect(words[0]).toBe('2 of 6 voted');
    expect(words[1]).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);

    await page.reload();
    await page.locator('[data-slot="board-tiles"]').first().waitFor({ timeout: 10_000 });
    expect(await page.evaluate(() => localStorage.getItem('humanctl:taste-view'))).toBe('grid');

    // By key: the button takes Enter and goes back to the list, which keeps no key (the default).
    await page.getByRole('button', { name: 'More', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Show as a list' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-slot="board-list"]').first().waitFor({ timeout: 5000 });
    expect(await page.evaluate(() => localStorage.getItem('humanctl:taste-view'))).toBeNull();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    expect(await page.getByRole('menuitem', { name: 'Show as a grid' }).count()).toBe(1);
    await ctx.close();
  }, 90_000);

  it('shows the first cards when Settings says so', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.evaluate(() => { localStorage.setItem('humanctl:taste-view', 'grid'); localStorage.setItem('humanctl:board-tiles', 'first'); });
    await page.reload();
    await page.locator('[data-slot="board-tiles"]').first().waitFor({ timeout: 10_000 });
    expect(await tileFiles(page, 'App icons')).toEqual(['img/1.png', 'img/2.png', 'img/3.png', 'img/4.png']);
    await ctx.close();
  }, 60_000);

  it('makes a card the cover from its details, and the tile shows it; Remove as cover goes back to the four', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/icons`);
    const card = page.locator('[data-slot="board-card"]').first();
    await card.waitFor({ timeout: 10_000 });
    await card.tap();
    const make = page.getByRole('button', { name: 'Make this the cover' });
    await make.waitFor({ timeout: 5000 });
    // The first unanswered card is on top.
    await make.click();
    await page.getByRole('button', { name: 'Remove as cover' }).waitFor({ timeout: 5000 });

    await page.evaluate(() => localStorage.setItem('humanctl:taste-view', 'grid'));
    await page.goto(`${s.url}/taste`);
    const tile = page.locator('[data-slot="board-tiles"] .board-tile', { hasText: 'App icons' });
    await tile.locator('.board-tile-cover').waitFor({ timeout: 10_000 });
    expect(await tileFiles(page, 'App icons')).toEqual(['img/1.png']);

    await page.goto(`${s.url}/taste/icons`);
    await page.locator('[data-slot="board-card"]').first().tap();
    await page.getByRole('button', { name: 'Remove as cover' }).click();
    await page.getByRole('button', { name: 'Make this the cover' }).waitFor({ timeout: 5000 });
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-tiles"] .board-tile-quad').first().waitFor({ timeout: 10_000 });
    expect(await tileFiles(page, 'App icons')).toEqual(['img/5.png', 'img/2.png', 'img/1.png', 'img/3.png']);
    await ctx.close();
  }, 90_000);
});
