// Pinch and pan in the full-screen viewer, driven with two independent touch contacts through Chrome's own
// touch input (CDP Input.dispatchTouchEvent) at 390 x 844. A Board picture, a post's single picture, a set of two and
// a Markdown page; the picture with zero pins and with "Pin a comment" on.

import fs from 'node:fs';
import path from 'node:path';

import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { png } from './picture.ts';
import { launch, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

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
  const notes = s.cli(['boards', 'put', '-', '--id', 'notes'], JSON.stringify({
    meta: { title: 'Field notes', voterMode: 'solo' },
    sections: [{ id: 's', families: [{ id: 'f', judge: 'idea', items: [
      { id: 'c1', n: 1, title: 'Weather stations', kind: 'statement', statement: 'Low clouds moved across the bay. '.repeat(62) },
    ] }] }],
  }));
  if (notes.status !== 0) throw new Error(`boards put: ${notes.err}`);
  const posts = path.join(s.home, 'posts');
  fs.mkdirSync(posts, { recursive: true });
  fs.writeFileSync(path.join(posts, 'a.png'), png(800, 500));
  fs.writeFileSync(path.join(posts, 'b.png'), png(500, 800));
  fs.writeFileSync(path.join(posts, 'notes.md'), '# Notes\n\nSmall text on a page.\n');
  const docs: Record<string, unknown> = {
    one: { title: 'One picture', blocks: [{ type: 'image', path: 'a.png' }] },
    two: { title: 'Two pictures', blocks: [{ type: 'images', paths: ['a.png', 'b.png'], layout: 'pages' }] },
    doc: { title: 'A page', blocks: [{ type: 'page', path: 'notes.md', title: 'Notes' }] },
  };
  for (const [id, doc] of Object.entries(docs)) {
    fs.writeFileSync(path.join(posts, `${id}.json`), JSON.stringify(doc));
    const r = s.cli(['post', path.join(posts, `${id}.json`), '--id', id, '--workspace', 'music']);
    if (r.status !== 0) throw new Error(`post ${id}: ${r.err}`);
  }
}, 90_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const SIZE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function phone(dsf: number): Promise<BrowserContext> {
  return browser.newContext({ ...SIZE, deviceScaleFactor: dsf, extraHTTPHeaders: s.person, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
}

type Pt = { x: number; y: number };
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: p.x, y: p.y, id })) });

/** One finger down at (160,y), a second at (230,y), spread to (62,y) and (328,y) in 16 moves, then lift both. */
async function spread(cdp: CDPSession, page: Page, y: number, hold = false): Promise<void> {
  await touch(cdp, 'touchStart', [{ x: 160, y }]);
  await touch(cdp, 'touchStart', [{ x: 160, y }, { x: 230, y }]);
  for (let i = 1; i <= 16; i += 1) {
    await touch(cdp, 'touchMove', [{ x: 160 + ((62 - 160) * i) / 16, y }, { x: 230 + ((328 - 230) * i) / 16, y }]);
    await page.waitForTimeout(8);
  }
  if (hold) await page.waitForTimeout(600);
  await touch(cdp, 'touchEnd', [{ x: 62 + 266, y }]);
  await touch(cdp, 'touchEnd', []);
}

/** The reverse of spread. */
async function pinchIn(cdp: CDPSession, page: Page, y: number): Promise<void> {
  await touch(cdp, 'touchStart', [{ x: 62, y }]);
  await touch(cdp, 'touchStart', [{ x: 62, y }, { x: 328, y }]);
  for (let i = 1; i <= 16; i += 1) {
    await touch(cdp, 'touchMove', [{ x: 62 + ((190 - 62) * i) / 16, y }, { x: 328 + ((200 - 328) * i) / 16, y }]);
    await page.waitForTimeout(8);
  }
  await touch(cdp, 'touchEnd', [{ x: 200, y }]);
  await touch(cdp, 'touchEnd', []);
}

async function drag(cdp: CDPSession, page: Page, from: Pt, to: Pt): Promise<void> {
  await touch(cdp, 'touchStart', [from]);
  for (let i = 1; i <= 12; i += 1) {
    await touch(cdp, 'touchMove', [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }]);
    await page.waitForTimeout(8);
  }
  await touch(cdp, 'touchEnd', []);
}

const VIEWER = '[data-slot="media-viewer"][aria-hidden="false"]';
const vv = (page: Page) => page.evaluate(() => window.visualViewport?.scale ?? 1);
const rect = async (page: Page, sel: string) => {
  const b = await page.locator(`${VIEWER} ${sel}`).first().boundingBox();
  if (!b) throw new Error(`no ${sel}`);
  return b;
};
async function answers(): Promise<unknown> {
  const b = (await (await fetch(`${s.url}/api/boards/icons`, { headers: s.api })).json()) as { cardList: Array<{ id: string; pins: unknown[]; vote?: unknown; note?: string }> };
  return b.cardList.map((c) => [c.id, c.pins, c.vote ?? null, c.note ?? null]);
}

async function openBoard(page: Page): Promise<void> {
  await page.goto(`${s.url}/taste/icons`);
  await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Show the whole picture' }).first().tap();
  await page.locator(`${VIEWER} .viewer-img`).waitFor({ timeout: 5000 });
  // Wait for the opening slide to finish before comparing the bar's exact position.
  await expect.poll(async () => (await rect(page, '.viewer-done')).y, { timeout: 5000 }).toBe(0);
  await page.locator(VIEWER).evaluate(async el => {
    await Promise.allSettled(el.getAnimations().map(a => a.finished));
  });
}

describe('pinch and pan in the full-screen viewer', () => {
  for (const pins of ['zero pins', 'Pin a comment on'] as const) {
    it(`magnifies a Board picture, pans, returns to fit and closes clean (${pins})`, async () => {
      const ctx = await phone(3);
      const page = await ctx.newPage();
      try {
        const before = await answers();
        await openBoard(page);
        if (pins === 'Pin a comment on') {
          await page.keyboard.press('c');
          await page.getByRole('group', { name: 'Pin a comment' }).waitFor({ timeout: 5000 });
        }
        const cdp = await ctx.newCDPSession(page);
        const fit = await rect(page, '.viewer-img');
        const done = await rect(page, '.viewer-done');
        await spread(cdp, page, 440);
        const big = await rect(page, '.viewer-img');
        expect(big.width / fit.width).toBeGreaterThan(2.5);
        expect(await vv(page)).toBe(1);
        // The zoom stays inside the viewer: Done has not moved.
        expect(await rect(page, '.viewer-done')).toEqual(done);
        // Magnified about the midpoint (195,440): that point of the picture stays under it.
        const k = big.width / fit.width;
        expect(big.x + (195 - fit.x) * k).toBeCloseTo(195, -1);
        // One finger pans.
        await drag(cdp, page, { x: 300, y: 400 }, { x: 200, y: 360 });
        const moved = await rect(page, '.viewer-img');
        expect(moved.x).toBeLessThan(big.x - 50);
        expect(moved.width).toBeCloseTo(big.width, 0);
        // Pinching and panning leave votes and pins alone and keep the viewer open.
        expect(await page.locator(VIEWER).count()).toBe(1);
        expect(await page.getByRole('textbox', { name: /^Comment on pin/ }).count()).toBe(0);
        await pinchIn(cdp, page, 440);
        const back = await rect(page, '.viewer-img');
        expect(back.width).toBeCloseTo(fit.width, 0);
        expect(back.x).toBeCloseTo(fit.x, 0);
        expect(await answers()).toEqual(before);
        // Close, open again: fit.
        await spread(cdp, page, 440);
        await page.locator(`${VIEWER} .viewer-done`).tap();
        await page.locator('[data-slot="media-viewer"][aria-hidden="true"]').waitFor({ state: 'attached', timeout: 5000 });
        await page.getByRole('button', { name: 'Show the whole picture' }).first().tap();
        await page.locator(`${VIEWER} .viewer-img`).waitFor({ timeout: 5000 });
        await page.waitForTimeout(700);
        expect((await rect(page, '.viewer-img')).width).toBeCloseTo(fit.width, 0);
        expect(await answers()).toEqual(before);
      } finally {
        await ctx.close();
      }
    }, 90_000);
  }

  it('does not drop a pin or dismiss when a pinch starts with Pin a comment on', async () => {
    const ctx = await phone(3);
    const page = await ctx.newPage();
    try {
      await openBoard(page);
      await page.keyboard.press('c');
      await page.getByRole('group', { name: 'Pin a comment' }).waitFor({ timeout: 5000 });
      const cdp = await ctx.newCDPSession(page);
      await spread(cdp, page, 440, true);
      expect(await page.getByRole('textbox', { name: /^Comment on pin/ }).count()).toBe(0);
      expect(await page.locator(VIEWER).count()).toBe(1);
      expect(await answers()).toEqual([['c1', [], null, null], ['c2', [], null, null]].map((r) => r));
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('drops a pin where the finger is while magnified, and a tap on that pin opens its note', async () => {
    const ctx = await phone(3);
    const page = await ctx.newPage();
    try {
      await openBoard(page);
      await page.keyboard.press('c');
      await page.getByRole('group', { name: 'Pin a comment' }).waitFor({ timeout: 5000 });
      const cdp = await ctx.newCDPSession(page);
      await spread(cdp, page, 440);
      // A tap at (195,300), above the middle of the magnified picture: the pin lands on the picture point under the finger.
      await touch(cdp, 'touchStart', [{ x: 195, y: 300 }]);
      await touch(cdp, 'touchEnd', []);
      await page.getByRole('textbox', { name: /^Comment on pin/ }).waitFor({ timeout: 5000 });
      const pin = await page.locator(`${VIEWER} .pin`).first().boundingBox();
      expect(pin).not.toBeNull();
      // The pin is drawn under the finger, at its usual size on screen.
      expect(Math.abs(pin!.x + pin!.width / 2 - 195)).toBeLessThan(6);
      expect(Math.abs(pin!.y + pin!.height / 2 - 300)).toBeLessThan(6);
      expect(pin!.width).toBeLessThan(40);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  /** Placing is on, one tap at (160,440) drops a pin, a note is typed and saved with its Done; the pin stays. */
  async function savedPin(page: Page, cdp: CDPSession, words: string): Promise<void> {
    await page.keyboard.press('c');
    await page.getByRole('group', { name: 'Pin a comment' }).waitFor({ timeout: 5000 });
    await touch(cdp, 'touchStart', [{ x: 160, y: 440 }]);
    await touch(cdp, 'touchEnd', []);
    const field = page.getByRole('textbox', { name: /^Comment on pin/ });
    await field.waitFor({ timeout: 5000 });
    await field.fill(words);
    await page.waitForTimeout(500);
    await page.locator('.pin-note-done').tap();
    await field.waitFor({ state: 'detached', timeout: 5000 });
    // Placing is off again after one pin; the pin is saved.
    await expect.poll(async () => JSON.stringify(await answers()), { timeout: 5000 }).toContain(words);
  }
  const pinCenter = async (page: Page): Promise<Pt> => {
    const b = await page.locator(`${VIEWER} .pin`).first().boundingBox();
    if (!b) throw new Error('no pin');
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  /** The element is on screen and is what a finger at its center would touch. */
  const hittable = (page: Page, sel: string) => page.evaluate((q) => {
    const el = document.querySelector(q);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit && (el === hit || el.contains(hit)));
  }, sel);

  it('keeps a pin note reachable, editable and saved after a pinch', async () => {
    const ctx = await phone(3);
    const page = await ctx.newPage();
    try {
      await openBoard(page);
      const cdp = await ctx.newCDPSession(page);
      await savedPin(page, cdp, 'Too thin');
      await spread(cdp, page, 440);
      // The pin moved with the picture; tap it where it is now.
      const at = await pinCenter(page);
      expect(at.x).toBeLessThan(120);
      await touch(cdp, 'touchStart', [at]);
      await touch(cdp, 'touchEnd', []);
      const field = page.getByRole('textbox', { name: /^Comment on pin/ });
      await field.waitFor({ timeout: 5000 });
      await page.waitForTimeout(600);
      expect(await hittable(page, '.pin-note-field')).toBe(true);
      expect(await hittable(page, '.pin-note-done')).toBe(true);
      expect(await field.inputValue()).toBe('Too thin');
      await field.fill('Too thin, and tight');
      await page.waitForTimeout(500);
      await page.locator('.pin-note-done').tap();
      await field.waitFor({ state: 'detached', timeout: 5000 });
      await expect.poll(async () => JSON.stringify(await answers()), { timeout: 5000 }).toContain('Too thin, and tight');
      // Open it again: the saved words are in the field.
      const again = await pinCenter(page);
      await touch(cdp, 'touchStart', [again]);
      await touch(cdp, 'touchEnd', []);
      await field.waitFor({ timeout: 5000 });
      expect(await field.inputValue()).toBe('Too thin, and tight');
      await page.waitForTimeout(600);
      expect(await hittable(page, '.pin-note-done')).toBe(true);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('moves a held pin at fit and does not drag the viewer closed', async () => {
    const ctx = await phone(3);
    const page = await ctx.newPage();
    try {
      await openBoard(page);
      const cdp = await ctx.newCDPSession(page);
      await savedPin(page, cdp, 'Move me');
      const before = await pinCenter(page);
      const writes: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) writes.push(r.url()); });
      await touch(cdp, 'touchStart', [before]);
      await page.waitForTimeout(650);
      for (let i = 1; i <= 12; i += 1) {
        await touch(cdp, 'touchMove', [{ x: before.x, y: before.y + (60 * i) / 12 }]);
        await page.waitForTimeout(12);
      }
      await touch(cdp, 'touchEnd', []);
      await page.waitForTimeout(600);
      expect(await page.locator(VIEWER).count()).toBe(1);
      expect((await page.locator(VIEWER).boundingBox())!.y).toBe(0);
      const after = await pinCenter(page);
      expect(after.x).toBeCloseTo(before.x, -1);
      expect(after.y - before.y).toBeGreaterThan(40);
      await expect.poll(() => writes.length, { timeout: 5000 }).toBe(1);
      await page.waitForTimeout(500);
      expect(writes).toHaveLength(1);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('magnifies a post picture and a two-picture set, and a swipe at fit still pages the set', async () => {
    const ctx = await phone(3);
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/i/agent-box/music/one`);
      const shot = page.locator('[data-slot="push-screen"][aria-hidden="false"] img.media-shot').last();
      await shot.waitFor({ timeout: 10_000 });
      await shot.tap();
      await page.locator(`${VIEWER} .viewer-img`).waitFor({ timeout: 5000 });
      await page.waitForTimeout(700);
      const cdp = await ctx.newCDPSession(page);
      const fit = await rect(page, '.viewer-img');
      await spread(cdp, page, 440);
      expect((await rect(page, '.viewer-img')).width / fit.width).toBeGreaterThan(2.5);
      expect(await vv(page)).toBe(1);
      await pinchIn(cdp, page, 440);
      expect((await rect(page, '.viewer-img')).width).toBeCloseTo(fit.width, 0);

      await page.goto(`${s.url}/i/agent-box/music/two`);
      const tile = page.locator('[data-slot="push-screen"][aria-hidden="false"] img.media-set-shot').first();
      await tile.waitFor({ timeout: 10_000 });
      await tile.tap();
      await page.locator(`${VIEWER} .viewer-img`).first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(700);
      const title = () => page.locator(`${VIEWER} .viewer-title`).innerText();
      const first = await title();
      const setFit = await rect(page, '.viewer-img');
      await drag(cdp, page, { x: 330, y: 440 }, { x: 60, y: 440 });
      await expect.poll(title, { timeout: 4000 }).not.toBe(first);
      await drag(cdp, page, { x: 60, y: 440 }, { x: 330, y: 440 });
      await expect.poll(title, { timeout: 4000 }).toBe(first);
      await spread(cdp, page, 440);
      const big = await page.locator(`${VIEWER} .viewer-img`).first().boundingBox();
      expect(big!.width / setFit.width).toBeGreaterThan(2.5);
      expect(await vv(page)).toBe(1);
      await pinchIn(cdp, page, 440);
      expect((await rect(page, '.viewer-img')).width).toBeCloseTo(setFit.width, 0);
      expect(await title()).toBe(first);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('zooms card text, returns to fit and scrolls without answering', async () => {
    const ctx = await phone(1);
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/notes`);
      const card = page.locator('[data-slot="board-card"]').first();
      await card.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(650);
      await card.tap();
      const sheet = page.locator('.sheet-popup .sheet-scroll');
      await sheet.waitFor({ timeout: 5000 });
      await page.waitForTimeout(650);
      const cdp = await ctx.newCDPSession(page);
      const writes: string[] = [];
      page.on('request', r => { if (r.method() !== 'GET' && r.url().includes('/api/boards/')) writes.push(r.url()); });
      await spread(cdp, page, 330);
      await expect.poll(() => vv(page)).toBeGreaterThan(1.2);
      await pinchIn(cdp, page, 330);
      await expect.poll(() => vv(page)).toBeLessThan(1.05);
      const top = () => sheet.evaluate(el => el.scrollTop);
      const before = await top();
      await drag(cdp, page, { x: 195, y: 540 }, { x: 195, y: 260 });
      await expect.poll(top).toBeGreaterThan(before);
      expect(await sheet.isVisible()).toBe(true);
      expect(writes).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('lets a Markdown page take the native pinch', async () => {
    const ctx = await phone(1);
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/i/agent-box/music/doc`);
      await page.locator('iframe.page-preview-frame').waitFor({ timeout: 10_000 });
      await page.locator('.page-preview').first().tap();
      await page.locator(`${VIEWER} iframe.viewer-frame`).waitFor({ timeout: 5000 });
      await page.waitForTimeout(700);
      const cdp = await ctx.newCDPSession(page);
      expect(await vv(page)).toBe(1);
      await spread(cdp, page, 176);
      expect(await vv(page)).toBeGreaterThan(1.5);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
