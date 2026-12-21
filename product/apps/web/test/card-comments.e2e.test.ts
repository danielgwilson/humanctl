// Creating a pin requires Pin a comment or C. A click, hold or drag alone cannot create a pin.
// While placing, show a crosshair and Cancel. A single tap drops one pin and ends placement.
// Escape cancels. Untargeted comments share the thread in chronological order.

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
  const put = s.cli(['boards', 'put', dir, '--id', 'cmt']);
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

interface PinRow { n: number; x?: number; y?: number; text: string }
async function pinsOn(card: string, board = 'cmt'): Promise<PinRow[]> {
  const b = (await (await fetch(`${s.url}/api/boards/${board}`, { headers: s.api })).json()) as { cardList: Array<{ id: string; pins: PinRow[] }> };
  return b.cardList.find((c) => c.id === card)?.pins ?? [];
}

describe('comments on a board card', () => {
  let attempt = 0;
  it('leaves a newer correction alone when the old editor closes unchanged', async () => {
    const board = `correction-${++attempt}`;
    const put = s.cli(['boards', 'put', path.join(s.home, 'pics'), '--id', board]);
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const a = await signedIn(browser, s, 'laptop-797');
    const b = await signedIn(browser, s, 'laptop-797');
    try {
      const first = await a.newPage();
      const second = await b.newPage();
      const url = `${s.url}/taste/${board}`;
      const words = async (): Promise<string[]> => (await pinsOn('c1', board)).map((p) => p.text);
      await second.goto(url);
      await second.getByPlaceholder('Comment on this card').fill('Keep the edge');
      await second.getByRole('button', { name: 'Send reply' }).click();
      await expect.poll(words, { timeout: 5000 }).toEqual(['Keep the edge']);
      await first.goto(url);
      const writes: string[] = [];
      first.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) writes.push(r.postDataJSON().op); });
      const field = '[data-slot="card-comment-edit"] textarea';
      for (const p of [first, second]) {
        await p.getByRole('button', { name: 'Edit', exact: true }).click();
        expect(await p.locator(field).inputValue()).toBe('Keep the edge');
      }
      await second.locator(field).fill('Round it instead');
      await second.locator(field).press('Control+Enter');
      const thread = first.locator('[data-slot="card-comments"] .reply-bubble');
      await expect.poll(() => second.locator('[data-slot="card-comments"] .reply-bubble').allTextContents(), { timeout: 8000 }).toEqual(['Round it instead']);
      expect(await first.locator(field).inputValue()).toBe('Keep the edge');
      await first.locator(field).press('Escape');
      await first.locator(field).waitFor({ state: 'detached' });
      expect(writes).toEqual([]);
      await expect.poll(() => thread.allTextContents(), { timeout: 8000 }).toEqual(['Round it instead']);
      // This send queues behind any unexpected edit on the same card.
      await first.getByPlaceholder('Comment on this card').fill('Keep the color');
      await first.getByRole('button', { name: 'Send reply' }).click();
      await expect.poll(async () => (await words()).length, { timeout: 5000 }).toBe(2);
      expect(writes).toEqual(['add']);
      expect(await words()).toEqual(['Round it instead', 'Keep the color']);
    } finally {
      await a.close();
      await b.close();
    }
  }, 90_000);

  it('a click, a hold and a drag on the picture create no pin; Pin a comment places one', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/cmt`);
      const card = page.locator('[data-slot="board-card"]').first();
      await card.waitFor({ timeout: 10_000 });
      const img = card.locator('.card-window img').first();
      await img.waitFor();
      await page.waitForTimeout(600);
      const box = await img.boundingBox();
      if (!box) throw new Error('no picture on the card');
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      // A hold of a second, then a short drag: no note bar, no marker, nothing stored.
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.waitForTimeout(1000);
      await page.mouse.up();
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 3, cy + 2, { steps: 3 });
      await page.mouse.up();
      await page.waitForTimeout(500);
      expect(await page.getByRole('textbox', { name: /^Comment on pin/ }).count()).toBe(0);
      expect(await page.locator('[data-slot="board-pins"] .pin').count()).toBe(0);
      expect(await pinsOn('c1')).toEqual([]);
      // Close the details a click may have opened.
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      // C turns placing on: the bar says so, Cancel ends it, Escape ends it too.
      await page.keyboard.press('c');
      const bar = page.getByRole('group', { name: 'Pin a comment' });
      await bar.waitFor({ timeout: 3000 });
      await bar.getByRole('button', { name: 'Cancel' }).click();
      await bar.waitFor({ state: 'detached', timeout: 3000 });
      await page.keyboard.press('c');
      await bar.waitFor({ timeout: 3000 });
      await page.keyboard.press('Escape');
      await bar.waitFor({ state: 'detached', timeout: 3000 });
      // Placing, then one tap on the picture: its note opens, and placing is over.
      await page.keyboard.press('c');
      await bar.waitFor({ timeout: 3000 });
      expect(await img.evaluate((e) => getComputedStyle(e).cursor)).toBe('crosshair');
      const now = await img.boundingBox();
      if (!now) throw new Error('no picture');
      await page.mouse.click(now.x + now.width * 0.4, now.y + now.height / 2);
      await page.getByRole('textbox', { name: /^Comment on pin 1 of card/ }).waitFor({ timeout: 5000 });
      expect(await bar.count()).toBe(0);
      await page.keyboard.type('Too thin');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await pinsOn('c1')).map((p) => p.text), { timeout: 5000 }).toEqual(['Too thin']);
      const [pin] = await pinsOn('c1');
      expect(pin?.x).toBeGreaterThan(0.1);
      expect(pin?.x).toBeLessThan(0.5);
      // A second click on the picture does not make a second pin: placing ended after one.
      await page.mouse.click(box.x + box.width * 0.7, cy);
      await page.waitForTimeout(500);
      expect((await pinsOn('c1')).length).toBe(1);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('keeps a top-level comment and a pinned one in one thread, and selecting a marker picks its comment', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/cmt`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      const thread = page.locator('[data-slot="card-comments"]');
      await thread.waitFor({ timeout: 5000 });
      // The shared input belongs at the foot of the panel, outside the thread.
      expect(await thread.getByPlaceholder('Comment on this card').count()).toBe(0);
      await page.getByPlaceholder('Comment on this card').fill('Close, keep the soft edge');
      await page.getByRole('button', { name: 'Send reply' }).click();
      await expect.poll(async () => (await pinsOn('c1')).map((p) => p.text), { timeout: 5000 }).toEqual(['Too thin', 'Close, keep the soft edge']);
      const rows = await pinsOn('c1');
      expect(rows[1]?.x).toBeUndefined();
      expect(rows[1]?.y).toBeUndefined();
      // Both are in the thread in the order written; the pinned one has its marker number.
      await expect.poll(async () => thread.locator('.reply-bubble').allTextContents(), { timeout: 5000 }).toEqual(['Too thin', 'Close, keep the soft edge']);
      expect(await thread.locator('.card-comment-n').allTextContents()).toEqual(['1']);
      // A marker picks its comment.
      // On a laptop the panel has no picture: the marker on the card's own picture is the one tapped. It opens its
      // note (Edit) and picks the comment.
      await page.locator('[data-slot="board-card"] .pin').first().click();
      await page.getByRole('textbox', { name: /^Comment on pin 1 of card/ }).waitFor({ timeout: 5000 });
      await page.keyboard.press('Escape');
      await expect.poll(async () => thread.locator('.reply-bubble.is-selected').allTextContents(), { timeout: 3000 }).toEqual(['Too thin']);
      // Delete removes the top-level comment.
      await thread.locator('[data-comment="2"]').getByRole('button', { name: 'Delete' }).click();
      await expect.poll(async () => (await pinsOn('c1')).map((p) => p.text), { timeout: 5000 }).toEqual(['Too thin']);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('C, a click with a slight slip, type, Enter leaves one pinned comment; C in the field types a c', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/cmt`);
      const card = page.locator('[data-slot="board-card"]').first();
      await card.waitFor({ timeout: 10_000 });
      const img = card.locator('.card-window img').first();
      await img.waitFor();
      await page.waitForTimeout(600);
      const before = (await pinsOn('c1')).length;
      // C in the comment field is a letter, not the hotkey.
      const field = page.getByPlaceholder('Comment on this card');
      await field.click();
      await page.keyboard.type('c');
      expect(await field.inputValue()).toBe('c');
      expect(await page.getByRole('group', { name: 'Pin a comment' }).count()).toBe(0);
      await field.fill('');
      await field.blur();
      await page.keyboard.press('c');
      const bar = page.getByRole('group', { name: 'Pin a comment' });
      await bar.waitFor({ timeout: 3000 });
      expect(await bar.innerText()).toContain('Click');
      const b = await img.boundingBox();
      if (!b) throw new Error('no picture');
      const x = b.x + b.width * 0.6;
      const y = b.y + b.height * 0.3;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 2, y + 1);
      await page.mouse.up();
      await page.getByRole('textbox', { name: /^Comment on pin/ }).waitFor({ timeout: 5000 });
      await page.keyboard.type('Key flow');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await pinsOn('c1')).map((p) => p.text).at(-1), { timeout: 5000 }).toBe('Key flow');
      const rows = await pinsOn('c1');
      expect(rows.length).toBe(before + 1);
      expect(rows.at(-1)?.x).toBeGreaterThan(0.5);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  // An edit replaces its bubble while a new comment remains unsent. Only Save writes.
  for (const outcome of ['Save', 'Cancel', 'Escape'] as const) {
    it(`edits a comment in place on a phone, and ${outcome} leaves the right words`, async () => {
      const board = `inplace-${outcome.toLowerCase()}`;
      const put = s.cli(['boards', 'put', path.join(s.home, 'pics'), '--id', board]);
      if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: s.person, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/taste/${board}`);
        const card = page.locator('.swipe-card[data-depth="0"]');
        await card.waitFor({ timeout: 10_000 });
        await page.waitForTimeout(600);
        const box = (await card.boundingBox())!;
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        const bar = page.getByPlaceholder('Comment on this card');
        await bar.waitFor({ timeout: 5000 });
        await page.waitForTimeout(600);
        await bar.fill('Keep the blue handle.');
        await page.getByRole('button', { name: 'Send reply' }).click();
        const bubble = page.locator('[data-comment="1"] .reply-bubble');
        await bubble.waitFor({ timeout: 5000 });
        await bar.fill('Unsent idea for later');
        const row = (await bubble.boundingBox())!;
        const writes: string[] = [];
        page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) writes.push(r.postDataJSON().op); });
        await page.locator('[data-comment="1"]').getByRole('button', { name: 'Edit', exact: true }).tap();
        const field = page.locator('[data-slot="card-comment-edit"] textarea');
        await field.waitFor();
        // The editor is where the bubble was, holds its words, has focus, and is the only text field on screen.
        const at = (await field.boundingBox())!;
        expect(Math.abs(at.y - row.y)).toBeLessThan(40);
        expect(await field.inputValue()).toBe('Keep the blue handle.');
        expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
        expect(await page.locator('[data-slot="sheet"] textarea:visible').count()).toBe(1);
        expect(await page.getByPlaceholder('Comment on this card').count()).toBe(0);
        await field.fill('Unfinished correction');
        if (outcome === 'Save') await page.getByRole('button', { name: 'Save', exact: true }).tap();
        else if (outcome === 'Cancel') await page.getByRole('button', { name: 'Cancel', exact: true }).tap();
        else await field.press('Escape');
        await field.waitFor({ state: 'detached' });
        // Details stay open, the new-comment field is back with its unsent words.
        expect(await page.locator('[data-slot="sheet"]').count()).toBe(1);
        expect(await bar.inputValue()).toBe('Unsent idea for later');
        const want = outcome === 'Save' ? 'Unfinished correction' : 'Keep the blue handle.';
        await expect.poll(async () => (await pinsOn('c1', board)).map((p) => p.text), { timeout: 5000 }).toEqual([want]);
        await page.waitForTimeout(500);
        expect(writes).toEqual(outcome === 'Save' ? ['edit'] : []);
        await page.reload();
        await page.locator('[data-slot="board-card"], .swipe-card[data-depth="0"]').first().waitFor({ timeout: 10_000 });
        expect((await pinsOn('c1', board)).map((p) => p.text)).toEqual([want]);
      } finally {
        await ctx.close();
      }
    }, 90_000);
  }

  it('preserves the end of a long transcript when saving unchanged and after one character edit', async () => {
    const board = 'inplace-transcript';
    const put = s.cli(['boards', 'put', path.join(s.home, 'pics'), '--id', board]);
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const original = 'Keep the border. '.repeat(180) + 'Last thought: make the handle blue.';
    const seeded = await fetch(`${s.url}/api/boards/${board}/pins/c1`, {
      method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'add', pin: 1, pins: [{ n: 1, text: original, t: new Date().toISOString() }] }),
    });
    expect(seeded.status).toBe(200);
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      const page = await ctx.newPage();
      await page.goto(`${s.url}/taste/${board}`);
      const edit = page.getByRole('button', { name: 'Edit', exact: true });
      const save = page.getByRole('button', { name: 'Save', exact: true });
      const field = page.locator('[data-slot="card-comment-edit"] textarea');
      const writes: string[] = [];
      page.on('request', r => { if (r.method() === 'PUT' && r.url().includes('/pins/')) writes.push(r.postDataJSON().op); });
      await edit.click();
      expect(await field.inputValue()).toBe(original);
      await save.click();
      await field.waitFor({ state: 'detached' });
      expect(writes).toEqual([]);
      await edit.click();
      await field.evaluate((el, at) => (el as HTMLTextAreaElement).setSelectionRange(at, at + 1), original.indexOf('.'));
      await page.keyboard.insertText('!');
      const corrected = original.replace('border.', 'border!');
      expect(await field.inputValue()).toBe(corrected);
      await save.click();
      await expect.poll(async () => (await pinsOn('c1', board)).map(p => p.text), { timeout: 5000 }).toEqual([corrected]);
      expect(writes).toEqual(['edit']);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('never deletes a comment by clearing its text, and Ctrl+Enter saves a multiline edit of a pinned comment', async () => {
    const board = 'inplace-pinned';
    const put = s.cli(['boards', 'put', path.join(s.home, 'pics'), '--id', board]);
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${board}`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      // A pinned comment (number 1) from the picture, then a top-level one.
      await page.keyboard.press('c');
      const img = page.locator('[data-slot="board-card"] .card-window img').first();
      const box = (await img.boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
      await page.getByRole('textbox', { name: /^Comment on pin 1 of card/ }).waitFor({ timeout: 5000 });
      await page.keyboard.type('Too thin');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await pinsOn('c1', board)).map((p) => p.text), { timeout: 5000 }).toEqual(['Too thin']);
      const writes: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) writes.push(r.postDataJSON().op); });
      const row = page.locator('[data-comment="1"]');
      await row.getByRole('button', { name: 'Edit', exact: true }).click();
      const field = page.locator('[data-slot="card-comment-edit"] textarea');
      await field.fill('   ');
      expect(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled()).toBe(true);
      await field.press('Control+Enter');
      await page.waitForTimeout(500);
      expect(writes).toEqual([]);
      expect(await field.count()).toBe(1);
      await field.fill('Too thin at 16 px');
      await field.press('Enter');
      await page.keyboard.type('and uneven');
      await field.press('Control+Enter');
      await field.waitFor({ state: 'detached' });
      await expect.poll(async () => (await pinsOn('c1', board)).map((p) => p.text), { timeout: 5000 }).toEqual(['Too thin at 16 px\nand uneven']);
      expect(writes).toEqual(['edit']);
      expect((await pinsOn('c1', board))[0]?.x).toBeGreaterThan(0);
      expect(await row.locator('.card-comment-n').textContent()).toBe('1');
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
