// Keep draft pin notes when the full-screen viewer closes via Done, F or Back, including an iOS
// edge swipe. Remounting the note from the saved text alone would discard the draft.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice, type SizeName } from './harness.ts';

let s: Slice;
let browser: Browser;

/** A plain 600x400 PNG, so the viewer has a real picture to fit and to pin. */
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

const BOARD = { meta: { title: 'Icons', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [
  { id: 'c1', n: 1, title: 'Round', kind: 'image', file: 'img/a.png' }, { id: 'c2', n: 2, title: 'Square', kind: 'image', file: 'img/a.png' },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const dir = path.join(s.home, 'icons');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(BOARD)}</script>`);
  fs.writeFileSync(path.join(dir, 'img', 'a.png'), png(600, 400));
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ 'img/a.png': 'img/a.png' }));
  const put = s.cli(['boards', 'put', dir, '--id', 'icons']);
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

async function pinsOn(card: string): Promise<Array<{ n: number; text: string }>> {
  const b = (await (await fetch(`${s.url}/api/boards/icons`, { headers: s.api })).json()) as { cardList: Array<{ id: string; pins: Array<{ n: number; text: string }> }> };
  return b.cardList.find((c) => c.id === card)?.pins ?? [];
}

const NOTE = /^Comment on pin \d+ of card/;

/**
 * Open the top picture full screen, enable pin placement with C, click at a fraction of the
 * picture width and type a note.
 */
async function pinInViewer(page: Page, size: SizeName, words: string, at: number): Promise<void> {
  await page.goto(`${s.url}/taste/icons`);
  await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
  if (size.startsWith('phone')) await page.getByRole('button', { name: 'Show the whole picture' }).first().click();
  else await page.keyboard.press('f');
  const viewer = page.locator('[data-slot="media-viewer"][aria-hidden="false"]');
  await viewer.locator('.viewer-img').waitFor({ timeout: 5000 });
  await page.waitForTimeout(700);
  const box = await viewer.locator('.viewer-img').boundingBox();
  if (!box) throw new Error('no picture in the viewer');
  await page.keyboard.press('c');
  await page.getByRole('group', { name: 'Pin a comment' }).waitFor({ timeout: 5000 });
  await page.mouse.click(box.x + box.width * at, box.y + box.height / 2);
  await page.getByRole('textbox', { name: NOTE }).waitFor({ timeout: 5000 });
  await page.keyboard.type(words);
}

describe('a pin note typed in the full-screen picture', () => {
  const closes = [{ close: 'done', at: 0.3 }, { close: 'back', at: 0.5 }, { close: 'f', at: 0.7 }] as const;
  for (const { close, at } of closes) {
    it(`keeps its words when the viewer closes by ${close}`, async () => {
      const size: SizeName = close === 'f' ? 'laptop-797' : 'phone-956';
      const ctx = await signedIn(browser, s, size);
      const page = await ctx.newPage();
      try {
        const words = `Too thin (${close})`;
        await pinInViewer(page, size, words, at);
        // The note's backdrop covers the viewer, so the first tap on the viewer's Done saves the note and the second
        // closes the viewer. Back (an edge swipe) and F close the viewer with the note open: it comes back on the
        // board holding the words.
        if (close === 'done') {
          const done = await page.locator('.viewer-done').boundingBox();
          if (!done) throw new Error('no Done in the viewer');
          // The note lets a tap in its first 450 ms go by (a long press's trailing click); a person is slower than that.
          await page.waitForTimeout(500);
          await page.mouse.click(done.x + done.width / 2, done.y + done.height / 2);
          await expect.poll(async () => (await pinsOn('c1')).map((p) => p.text), { timeout: 5000 }).toContain(words);
          await page.mouse.click(done.x + done.width / 2, done.y + done.height / 2);
        }
        else if (close === 'back') await page.goBack();
        else {
          // F in the note's field is a letter; out of it, F closes the picture.
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await page.keyboard.press('f');
        }
        await page.locator('[data-slot="media-viewer"][aria-hidden="true"]').waitFor({ state: 'attached', timeout: 5000 });
        if (close !== 'done') {
          const field = page.getByRole('textbox', { name: NOTE });
          await field.waitFor({ timeout: 5000 });
          expect(await field.inputValue()).toBe(words);
          await page.locator('.pin-note-done').click();
        }
        await expect.poll(async () => (await pinsOn('c1')).map((p) => p.text), { timeout: 5000 }).toContain(words);
        if (close === 'back') {
          // Forward opens the picture again from the history, with its pins over it.
          await page.goForward();
          await page.locator('[data-slot="media-viewer"][aria-hidden="false"] [data-slot="board-zoom-pins"]').waitFor({ timeout: 5000 });
          await page.locator('[data-slot="media-viewer"]').getByRole('button', { name: new RegExp(`^Pin \\d+: ${words.replace(/[()]/g, '\\$&')}$`) }).waitFor({ timeout: 5000 });
        }
      } finally {
        await ctx.close();
      }
    }, 60_000);
  }
});
