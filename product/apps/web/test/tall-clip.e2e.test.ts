// A portrait clip fills the card on phones. At 600 px and above, show the entire clip over its
// blurred poster when the card is shorter than the clip.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type SizeName, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

// One second of one color, 216 x 468: the ui catalog's fixture clip.
const CLIP = path.resolve(import.meta.dirname, '..', '..', '..', 'packages', 'ui', 'catalog', 'fixtures', 'pictures', 'clip-tall.webm');

function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x60)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const dir = path.join(s.home, 'clips');
  fs.mkdirSync(path.join(dir, 'v'), { recursive: true });
  const spec = { meta: { title: 'Clips', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'Sweep', kind: 'video', file: 'v/clip.webm', poster: 'v/poster.png' }] }] }] };
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(spec)}</script>`);
  fs.copyFileSync(CLIP, path.join(dir, 'v', 'clip.webm'));
  fs.writeFileSync(path.join(dir, 'v', 'poster.png'), png(216, 468));
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ 'v/clip.webm': 'v/clip.webm', 'v/poster.png': 'v/poster.png' }));
  const put = s.cli(['boards', 'put', dir, '--id', 'clips']);
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('a tall clip on a card', () => {
  for (const [size, fit, poster] of [['phone-956', 'cover', 'none'], ['laptop-797', 'contain', 'block']] as Array<[SizeName, string, string]>) {
    it(`${fit === 'cover' ? 'fills the card' : 'shows whole over its blurred poster'} at ${size}`, async () => {
      const ctx = await signedIn(browser, s, size);
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/taste/clips`);
        const face = page.locator('[data-slot="board-card"] .card-face-picture.is-video.is-tall').first();
        await face.waitFor({ timeout: 10_000 });
        await expect.poll(() => face.locator('video').evaluate((v) => getComputedStyle(v).objectFit)).toBe(fit);
        expect(await face.locator('.card-ambient').evaluate((i) => getComputedStyle(i).display)).toBe(poster);
      } finally {
        await ctx.close();
      }
    }, 60_000);
  }
});
