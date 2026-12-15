// A tap during a departing card's animation cannot vote on the next card. Pressing C while editing
// a pin preserves the draft.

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
  const claims = { meta: { title: 'Claims', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
    { id: 'c1', n: 1, title: 'First claim' }, { id: 'c2', n: 2, title: 'Second claim' }, { id: 'c3', n: 3, title: 'Third claim' },
  ] }] }] };
  const put = s.cli(['boards', 'put', '-', '--id', 'fly'], JSON.stringify(claims));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  const put2 = s.cli(['boards', 'put', '-', '--id', 'fly2'], JSON.stringify(claims));
  if (put2.status !== 0) throw new Error(`boards put: ${put2.err}`);
  const dir = path.join(s.home, 'pics');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  const spec = { meta: { title: 'Icons', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'look', items: [{ id: 'c1', n: 1, title: 'Round', kind: 'image', file: 'img/a.png' }] }] }] };
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><script id="board-data" type="application/json">${JSON.stringify(spec)}</script>`);
  fs.writeFileSync(path.join(dir, 'img', 'a.png'), png(600, 400));
  fs.writeFileSync(path.join(dir, 'files.json'), JSON.stringify({ 'img/a.png': 'img/a.png' }));
  const pics = s.cli(['boards', 'put', dir, '--id', 'mode']);
  if (pics.status !== 0) throw new Error(`boards put: ${pics.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

interface CardRow { id: string; vote: string | null; pins: Array<{ text: string }> }
async function cards(board: string): Promise<CardRow[]> {
  const b = (await (await fetch(`${s.url}/api/boards/${board}`, { headers: s.api })).json()) as { cardList: CardRow[] };
  return b.cardList;
}

describe('a tap during the fly-out', () => {
  it('Skip while a card flies out skips it, and no answer lands afterwards', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/fly`);
      await page.getByText('First claim').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(400);
      // The right answer starts the fly-out; Skip comes in the same moment.
      await page.evaluate(() => {
        const answers = document.querySelector('[role="group"][aria-label="Answers"]');
        const buttons = [...(answers?.querySelectorAll('button') ?? [])];
        const skip = buttons.find((b) => /skip/i.test(b.getAttribute('aria-label') ?? ''));
        const yes = buttons.filter((b) => !/skip|rewind/i.test(b.getAttribute('aria-label') ?? '')).at(-1);
        yes?.click();
        setTimeout(() => skip?.click(), 120);
      });
      await page.getByText('Second claim').first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(1200);
      const votes = Object.fromEntries((await cards('fly')).map((c) => [c.id, c.vote]));
      // Results and back draw the stage again; a request left set would vote on the card now on top.
      await page.keyboard.press('r');
      await page.waitForTimeout(700);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1000);
      const again = Object.fromEntries((await cards('fly')).map((c) => [c.id, c.vote]));
      expect(again).toEqual({ c1: null, c2: null, c3: null });
      // The last tap wins: the card that flew is skipped, not answered after it left.
      expect(votes).toEqual({ c1: null, c2: null, c3: null });
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('a second answer during the fly-out', () => {
  it('is refused: it does not vote on the next card', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/fly2`);
      await page.getByText('First claim').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(400);
      await page.evaluate(() => {
        const buttons = [...(document.querySelector('[role="group"][aria-label="Answers"]')?.querySelectorAll('button') ?? [])];
        const yes = buttons.filter((b) => !/skip|rewind/i.test(b.getAttribute('aria-label') ?? '')).at(-1);
        yes?.click();
        setTimeout(() => yes?.click(), 120);
      });
      await page.waitForTimeout(1500);
      const votes = Object.fromEntries((await cards('fly2')).map((c) => [c.id, c.vote]));
      expect(votes).toEqual({ c1: 'agree', c2: null, c3: null });
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('C while a pin note is open', () => {
  it('keeps the typed words and does not start placing', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/mode`);
      const card = page.locator('[data-slot="board-card"]').first();
      const img = card.locator('.card-window img').first();
      await img.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(600);
      await page.keyboard.press('c');
      const bar = page.getByRole('group', { name: 'Pin a comment' });
      await bar.waitFor({ timeout: 3000 });
      const box = await img.boundingBox();
      if (!box) throw new Error('no picture');
      await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
      const field = page.getByRole('textbox', { name: /^Comment on pin 1 of card/ });
      await field.waitFor({ timeout: 5000 });
      await page.keyboard.type('Half a thought');
      // The drawer's Pin a comment button, with the note open, does nothing to the note.
      await field.evaluate((e) => (e as HTMLElement).blur());
      await page.keyboard.press('c');
      await page.waitForTimeout(300);
      expect(await bar.count()).toBe(0);
      expect(await field.inputValue()).toBe('Half a thought');
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
