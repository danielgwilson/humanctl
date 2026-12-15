// Tapping a picture in card details opens it full screen. Holding it creates no pin.
// With Pin a comment active, tapping places a pin and leaves the viewer closed.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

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
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x90)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const dir = path.join(s.home, 'pics');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  const spec = { meta: { title: 'Icons', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'Round', kind: 'image', file: 'img/a.png' }] }] }] };
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(spec)}</script>`);
  fs.writeFileSync(path.join(dir, 'img', 'a.png'), png(600, 400));
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ 'img/a.png': 'img/a.png' }));
  const put = s.cli(['boards', 'put', dir, '--id', 'pics']);
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

it('loads the original picture only when Details opens as a drawer', async () => {
  const ctx = await signedIn(browser, s, 'laptop-797');
  const page = await ctx.newPage();
  const original = `${s.url}/api/boards/pics/files/img/a.png`;
  let originals = 0;
  page.on('request', (r) => { if (r.url() === original) originals += 1; });
  try {
    await page.goto(`${s.url}/taste/pics`);
    const panel = page.locator('[data-presentation="panel"] [data-slot="board-details"]');
    const picture = page.locator('.board-details-picture img');
    await panel.waitFor();
    const face = page.locator('[data-depth="0"] .card-window img');
    await face.waitFor();
    await face.evaluate((im: HTMLImageElement) => im.decode());
    // A hidden img still fetches the original. Check the request and the mounted element.
    expect(originals).toBe(0);
    expect(await picture.count()).toBe(0);
    await page.setViewportSize({ width: 999, height: 797 });
    await page.locator('[data-slot="board-details"]').waitFor({ state: 'detached' });
    expect(originals).toBe(0);
    await page.keyboard.press('i');
    await picture.waitFor();
    expect(await picture.evaluate(async (im: HTMLImageElement) => { await im.decode(); return im.currentSrc; })).toBe(original);
    expect(originals).toBe(1);
    await page.setViewportSize({ width: 1000, height: 797 });
    await panel.waitFor();
    expect(await picture.count()).toBe(0);
  } finally {
    await ctx.close();
  }
}, 60_000);

describe('the picture in a card\'s details on a phone', () => {
  it('opens full screen on a tap; a hold drops no pin; Pin a comment places one', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/pics`);
      const card = page.locator('[data-slot="board-card"]').first();
      await card.waitFor({ timeout: 10_000 });
      await card.tap();
      const pic = page.locator('[data-slot="board-details"] .board-details-picture img');
      await pic.waitFor({ timeout: 5000 });
      await page.waitForTimeout(600);
      // A hold drops no pin: nothing opens but the picture, which a lift on it opens as any tap does.
      const box = await pic.boundingBox();
      if (!box) throw new Error('no picture in the details');
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.3, y: box.y + box.height / 2 }] });
      await page.waitForTimeout(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await page.locator('[data-slot="media-viewer"][aria-hidden="false"] .viewer-img').waitFor({ timeout: 5000 });
      expect(await page.getByRole('textbox', { name: /^Comment on pin/ }).count()).toBe(0);
      await page.locator('.viewer-done').click();
      await page.locator('[data-slot="media-viewer"][aria-hidden="true"]').waitFor({ state: 'attached', timeout: 5000 });
      // Pin a comment, then a tap on the picture: the pin's note opens, the viewer does not.
      // The viewer closed the drawer with it: open the details again.
      await page.waitForTimeout(600);
      if (!(await pic.isVisible())) { await card.tap(); await pic.waitFor({ timeout: 5000 }); await page.waitForTimeout(600); }
      await page.getByRole('button', { name: 'Pin a comment' }).click();
      await pic.tap({ position: { x: box.width * 0.3, y: box.height / 2 } });
      await page.getByRole('textbox', { name: /^Comment on pin 1 of card/ }).waitFor({ timeout: 5000 });
      await page.waitForTimeout(400);
      expect(await page.locator('[data-slot="media-viewer"][aria-hidden="false"]').count()).toBe(0);
      await page.locator('.pin-note-done').click();
      await page.waitForTimeout(400);
      // A tap opens it full screen.
      await pic.tap({ position: { x: box.width * 0.7, y: box.height / 2 } });
      await page.locator('[data-slot="media-viewer"][aria-hidden="false"] .viewer-img').waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
