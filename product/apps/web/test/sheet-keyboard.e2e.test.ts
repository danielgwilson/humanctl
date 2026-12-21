// On a phone the card's comment field and Send stay directly above the software keyboard. The keyboard is
// simulated by overriding visualViewport.height and offsetTop and dispatching resize and scroll. The browser window
// is not resized: that moves the layout viewport too and hides the bug.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, swipe, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Keyboard', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Cards', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'A record player', desc: 'A **short** line.\n\n- one\n- two' },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['kb', 'kb-long']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** Pretend the keyboard is `keyboard` px tall and the visual viewport is panned `top` px down. */
async function keyboard(p: Page, keyboard: number, top = 0): Promise<void> {
  await p.evaluate(([k, t]) => {
    const vv = window.visualViewport!;
    const w = window as unknown as { __vv?: { height: number; offsetTop: number } };
    if (!w.__vv) {
      w.__vv = { height: vv.height, offsetTop: vv.offsetTop };
      Object.defineProperty(vv, 'height', { configurable: true, get: () => w.__vv!.height });
      Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => w.__vv!.offsetTop });
    }
    w.__vv.height = k ? window.innerHeight - k - t : window.innerHeight;
    w.__vv.offsetTop = t;
    vv.dispatchEvent(new Event('resize'));
    vv.dispatchEvent(new Event('scroll'));
  }, [keyboard, top] as const);
  await p.waitForTimeout(350);
}

async function open(p: Page): Promise<void> {
  await p.goto(`${s.url}/taste/kb`);
  const card = p.locator('.swipe-card[data-depth="0"]');
  await card.waitFor({ timeout: 10_000 });
  await p.waitForTimeout(600);
  const box = (await card.boundingBox())!;
  await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await p.getByPlaceholder('Comment on this card').waitFor({ timeout: 5000 });
  await p.waitForTimeout(600);
}

/** The field and Send sit inside the visible viewport, Send's and the field's bottom edges within 24 px above its bottom,
 *  and a tap at each one's centre lands on that element. */
async function expectAbove(p: Page, label: string): Promise<void> {
  const r = await p.evaluate(() => {
    const vv = window.visualViewport!;
    const visibleBottom = vv.offsetTop + vv.height;
    const rect = (el: Element) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, cx: b.left + b.width / 2, cy: b.top + b.height / 2 }; };
    const field = document.querySelector<HTMLTextAreaElement>('[data-slot="sheet"] textarea')!;
    const sendButton = document.querySelector('[data-slot="sheet"] button[aria-label="Send reply"]')!;
    const hit = (b: { cx: number; cy: number }, el: Element) => document.elementFromPoint(b.cx, b.cy)?.closest(el.tagName) === el;
    const f = rect(field); const b = rect(sendButton);
    return {
      visibleBottom, visibleTop: vv.offsetTop, f, b,
      fieldHit: hit(f, field), sendHit: hit(b, sendButton),
      focused: document.activeElement === field,
      answersShown: Array.from(document.querySelectorAll('[data-slot="sheet"] .board-details-answers button')).some((el) => el.getBoundingClientRect().width > 0),
    };
  });
  expect(r.f.bottom, label).toBeLessThanOrEqual(r.visibleBottom);
  expect(r.f.bottom, label).toBeGreaterThan(r.visibleBottom - 24);
  expect(r.b.bottom, label).toBeLessThanOrEqual(r.visibleBottom);
  expect(r.b.bottom, label).toBeGreaterThan(r.visibleBottom - 24);
  expect(r.f.top, label).toBeGreaterThanOrEqual(r.visibleTop);
  expect(r.fieldHit, label).toBe(true);
  expect(r.sendHit, label).toBe(true);
  expect(r.focused, label).toBe(true);
  expect(r.answersShown, label).toBe(false);
}

/** The comment editor in the thread: its field and Save sit inside the visible viewport and the sheet's scroll area, and a tap at each lands on it. */
async function expectEditorVisible(p: Page, label: string): Promise<void> {
  const r = await p.evaluate(() => {
    const vv = window.visualViewport!;
    const rect = (el: Element) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, cx: b.left + b.width / 2, cy: b.top + b.height / 2 }; };
    const field = document.querySelector('[data-slot="card-comment-edit"] textarea')!;
    const save = Array.from(document.querySelectorAll('[data-slot="card-comment-edit"] button')).find((b) => b.textContent === 'Save')!;
    const scroll = rect(document.querySelector('[data-slot="sheet"] .sheet-scroll')!);
    const f = rect(field); const d = rect(save);
    return {
      bottom: vv.offsetTop + vv.height, top: vv.offsetTop, scroll, f, d,
      fieldHit: document.elementFromPoint(f.cx, f.cy) === field,
      saveHit: document.elementFromPoint(d.cx, d.cy)?.closest('button') === save,
      saveHeight: d.bottom - d.top,
    };
  });
  expect(r.f.top, label).toBeGreaterThanOrEqual(Math.max(r.top, r.scroll.top) - 1);
  expect(r.d.bottom, label).toBeLessThanOrEqual(Math.min(r.bottom, r.scroll.bottom) + 1);
  expect(r.d.top, label).toBeGreaterThanOrEqual(Math.max(r.top, r.scroll.top) - 1);
  expect(r.saveHeight, label).toBeGreaterThanOrEqual(44);
  expect(r.fieldHit, label).toBe(true);
  expect(r.saveHit, label).toBe(true);
}

describe('the card comment field above the phone keyboard', () => {
  it('keeps the editor of a saved comment in the thread and above the keyboard, on a short phone with a pan, and saves once', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: s.person, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
    const page = await ctx.newPage();
    try {
      await open(page);
      await page.getByPlaceholder('Comment on this card').fill('June only');
      await page.getByRole('button', { name: 'Send reply' }).click();
      const edit = page.getByRole('button', { name: 'Edit', exact: true });
      await edit.waitFor({ timeout: 5000 });
      const puts: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) puts.push(r.url()); });
      await edit.tap();
      const note = page.locator('[data-slot="card-comment-edit"] textarea');
      await note.waitFor();
      for (const [top, label] of [[0, 'no pan'], [40, 'after a 40 px pan']] as const) {
        await keyboard(page, 336, top);
        await expectEditorVisible(page, label);
      }
      await note.fill('June 12 only');
      await page.getByRole('button', { name: 'Save', exact: true }).tap();
      await note.waitFor({ state: 'detached' });
      await expect.poll(() => puts.length, { timeout: 5000 }).toBe(1);
      await page.waitForTimeout(600);
      expect(puts.length).toBe(1);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('keeps the editor and its buttons visible in a long thread, after a pan and after adding lines', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: s.person, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/kb-long`);
      const card = page.locator('.swipe-card[data-depth="0"]');
      await card.waitFor({ timeout: 10_000 });
      await page.waitForTimeout(600);
      const box = (await card.boundingBox())!;
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      const bar = page.getByPlaceholder('Comment on this card');
      await bar.waitFor({ timeout: 5000 });
      for (let i = 1; i <= 8; i += 1) {
        await bar.fill(`Comment ${i}: the handle, the weight and the colour of the stripe all need another look before this ships.`);
        await page.getByRole('button', { name: 'Send reply' }).click();
        await expect.poll(() => page.locator('[data-slot="card-comments"] [data-comment]').count(), { timeout: 5000 }).toBe(i);
      }
      const puts: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) puts.push(r.url()); });
      // Edit the last one: it sits below the fold of a 667 px screen.
      await page.locator('[data-comment="8"]').getByRole('button', { name: 'Edit', exact: true }).tap();
      const note = page.locator('[data-slot="card-comment-edit"] textarea');
      await note.waitFor();
      expect(await page.locator('[data-slot="sheet"] textarea').count()).toBe(1);
      await keyboard(page, 336, 0);
      await expectEditorVisible(page, 'long thread, keyboard open');
      await keyboard(page, 336, 40);
      await expectEditorVisible(page, 'long thread, after a 40 px pan');
      const before = await note.boundingBox();
      for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('a line added at the end');
      await page.waitForTimeout(250);
      expect((await note.boundingBox())!.height).toBeGreaterThan(before!.height);
      await expectEditorVisible(page, 'after adding lines');
      // The thread above did not move out of the sheet: the other seven bubbles are still there.
      expect(await page.locator('[data-slot="card-comments"] [data-comment] .reply-bubble').count()).toBe(7);
      await page.keyboard.press('Escape');
      await note.waitFor({ state: 'detached' });
      expect(await page.locator('[data-slot="sheet"]').count()).toBe(1);
      expect(puts.length).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 120_000);

  it('stays with Send above the keyboard through growth, a pan, dismissal and reopening, and sends once', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await open(page);
      const field = page.getByPlaceholder('Comment on this card');
      const sendCalls: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/pins/')) sendCalls.push(r.url()); });
      const answersBefore = await page.locator('[data-slot="sheet"] .board-details-answers button').first().boundingBox();
      expect(answersBefore).not.toBeNull();
      await field.tap();
      await keyboard(page, 336);
      await field.pressSequentially('First line of a longer comment');
      await expectAbove(page, 'keyboard open');
      const oneLine = (await field.boundingBox())!.height;
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('and a second line that wraps because it is long enough to need more than one row of text at this width');
      await page.waitForTimeout(200);
      expect((await field.boundingBox())!.height).toBeGreaterThan(oneLine);
      await expectAbove(page, 'multiline growth');
      await keyboard(page, 336, 63);
      await expectAbove(page, 'after a 63 px pan');
      // Dismiss: the usual footer and its voting controls return, the draft stays.
      const draft = await field.inputValue();
      await keyboard(page, 0);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.waitForTimeout(350);
      expect(await field.inputValue()).toBe(draft);
      const answersAfter = await page.locator('[data-slot="sheet"] .board-details-answers button').first().boundingBox();
      expect(answersAfter!.y).toBeCloseTo(answersBefore!.y, 0);
      // Reopen: focus returns to the field with the caret at the end.
      await field.tap();
      await keyboard(page, 336, 20);
      await expectAbove(page, 'reopened');
      expect(await field.inputValue()).toBe(draft);
      await page.getByRole('button', { name: 'Send reply' }).click();
      await expect.poll(() => sendCalls.length, { timeout: 5000 }).toBeGreaterThan(0);
      await page.waitForTimeout(600);
      const sent = sendCalls.length;
      await expect.poll(async () => await field.inputValue(), { timeout: 5000 }).toBe('');
      await page.waitForTimeout(600);
      expect(sendCalls.length).toBe(sent);
      expect(sent).toBe(1);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('still closes with a swipe down while the keyboard is closed', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await open(page);
      const grip = (await page.locator('[data-slot="sheet"] .sheet-grip').boundingBox())!;
      await swipe(ctx, page, { x: grip.x + grip.width / 2, y: grip.y + 10 }, { x: grip.x + grip.width / 2, y: grip.y + 400 }, 12, 200);
      await expect.poll(() => page.locator('[data-slot="sheet"]').count(), { timeout: 5000 }).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('leaves the wide side panel where it was', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/kb`);
      await page.getByPlaceholder('Comment on this card').first().waitFor({ timeout: 10_000 });
      const panel = page.locator('[data-presentation="panel"]');
      const before = await panel.boundingBox();
      await page.getByPlaceholder('Comment on this card').first().focus();
      await keyboard(page, 300);
      expect(await panel.boundingBox()).toEqual(before);
      expect(await page.getByPlaceholder('Comment on this card').first().isVisible()).toBe(true);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
