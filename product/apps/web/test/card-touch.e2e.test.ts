// Dragging from the card picture, text or zoom corner moves the card without scrolling the page
// or triggering Chrome's pull-to-refresh.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, swipe, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0xb0)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const BOARD = { meta: { title: 'Touch', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
  { id: 'c1', n: 1, title: 'First', kind: 'image', file: 'img/a.png', desc: 'A line of words under the picture.' },
  { id: 'c2', n: 2, title: 'Second', kind: 'image', file: 'img/a.png' },
  { id: 'c3', n: 3, title: 'Third', kind: 'image', file: 'img/a.png' },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const dir = path.join(s.home, 'touch');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(BOARD)}</script>`);
  fs.writeFileSync(path.join(dir, 'img', 'a.png'), png(600, 800));
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ 'img/a.png': 'img/a.png' }));
  const put = s.cli(['boards', 'put', dir, '--id', 'touch']);
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('a downward drag on a phone', () => {
  for (const where of ['picture', 'text', 'edge'] as const) {
    it(`from the card's ${where} moves the card and not the page`, async () => {
      const ctx = await signedIn(browser, s, 'phone-800');
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/taste/touch`);
        const card = page.locator('.swipe-card[data-depth="0"]');
        await card.waitFor({ timeout: 10_000 });
        await page.locator('.swipe-card[data-depth="0"] img').first().evaluate((im: HTMLImageElement) => im.decode());
        await page.waitForTimeout(600);
        const box = await card.boundingBox();
        if (!box) throw new Error('no card');
        const at = {
          picture: { x: box.x + box.width / 2, y: box.y + box.height * 0.35 },
          text: { x: box.x + box.width / 2, y: box.y + box.height - 30 },
          edge: { x: box.x + 6, y: box.y + box.height * 0.5 },
        }[where];
        const before = await page.evaluate(() => ({ y: scrollY, h: document.scrollingElement?.scrollTop ?? 0 }));
        await swipe(ctx, page, at, { x: at.x, y: at.y + 90 }, 12, 200, 150);
        const gone = await page.evaluate(() => ({ y: scrollY, h: document.scrollingElement?.scrollTop ?? 0 }));
        expect(gone).toEqual(before);
        // The card followed the finger, or answered and left.
        const after = await card.boundingBox().catch(() => null);
        const moved = !after || Math.abs(after.y - box.y) > 40 || (await page.locator('.swipe-card[data-depth="0"]').first().getAttribute('aria-label'))?.includes('First') === false;
        expect(moved).toBe(true);
      } finally {
        await ctx.close();
      }
    }, 60_000);
  }

  it('has no pull-to-refresh on the page while the board is open', async () => {
    const ctx = await signedIn(browser, s, 'phone-800');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/touch`);
      await page.locator('.swipe-card[data-depth="0"]').waitFor({ timeout: 10_000 });
      const o = await page.evaluate(() => [document.documentElement, document.body].map((e) => getComputedStyle(e).overscrollBehaviorY));
      expect(o).toEqual(['none', 'none']);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
