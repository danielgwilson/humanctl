// Post three items from the CLI and use a real browser to check feed search, Escape, palette
// navigation and keyboard help. On phones, the round tab button ends the search.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const POSTS = [
  { id: 'radar', title: 'Ship the radar fix tonight?', text: 'Tiles load in 0.4 s.' },
  { id: 'glaze', title: 'Glaze reorder list for December', text: 'Six colors are low.' },
  { id: 'deposit', title: 'Which deposit for wheel classes?', text: 'Three choices, one recommended.' },
];

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const p of POSTS) {
    const r = s.cli(['post', '-', '--id', p.id, '--workspace', 'kiln'], JSON.stringify({ title: p.title, blocks: [{ type: 'text', text: p.text }] }));
    if (r.status !== 0) throw new Error(r.err);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('search and the palette', () => {
  it('takes the first keys after opening Search on a phone with reduced motion', async () => {
    const ctx = await signedIn(browser, s, 'phone-800');
    try {
      const page = await ctx.newPage();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(s.url);
      await page.getByRole('heading', { name: POSTS[0]!.title }).waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: 'Search the feed' }).tap();
      const field = page.getByRole('textbox', { name: 'Search the feed' });
      // A locator's fill() would give the field focus even if the opening tap failed.
      await page.keyboard.type('radar');
      expect(await field.inputValue()).toBe('radar');
      expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('filters while typing, backs out with Escape, opens a post from the palette and shows help with ?', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.url);
    await page.getByRole('heading', { name: POSTS[0]!.title }).waitFor({ timeout: 10_000 });
    const field = page.getByRole('textbox', { name: 'Search the feed' });
    const rows = page.locator('[data-slot="post-card"][data-variant="row"]');

    await page.keyboard.press('/');
    expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.type('glaze dec');
    await page.getByText(/^“glaze dec” · 1 post ·/).waitFor({ timeout: 5000 });
    expect(await rows.count()).toBe(1);
    // A word from the text, not the title, finds its post too.
    await field.fill('recommended');
    await page.getByText(/^“recommended” · 1 post ·/).waitFor({ timeout: 5000 });
    await field.fill('zzqx');
    await page.getByText('No posts match').waitFor({ timeout: 5000 });
    // Escape empties the field, then ends the search.
    await page.keyboard.press('Escape');
    expect(await field.inputValue()).toBe('');
    expect(await rows.count()).toBe(3);
    await page.keyboard.press('Escape');
    expect(await field.evaluate((el) => el === document.activeElement)).toBe(false);
    expect(await page.getByRole('group', { name: 'Search in' }).count()).toBe(0);

    // Cmd K (Ctrl K here): a typed word lists the post first; Enter opens it.
    await page.keyboard.press('Control+k');
    const jump = page.getByRole('combobox', { name: 'Jump to' });
    await jump.waitFor();
    expect(await jump.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.type('deposit');
    await page.getByRole('option', { name: /Which deposit for wheel classes\?/ }).waitFor();
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/i\/agent-box\/kiln\/deposit$/, { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForURL((u) => u.pathname === '/', { timeout: 5000 });

    // Escape closes the palette and opens nothing.
    await page.keyboard.press('Control+k');
    await jump.waitFor();
    await page.keyboard.press('Escape');
    expect(await page.locator('[data-slot="palette"]').getAttribute('aria-hidden')).toBe('true');

    await page.keyboard.press('?');
    expect(await page.locator('[data-slot="key-sheet"]').getAttribute('aria-hidden')).toBe('false');
    await page.keyboard.press('Escape');
    expect(await page.locator('[data-slot="key-sheet"]').getAttribute('aria-hidden')).toBe('true');
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('a finger on Clear search cannot save the post underneath when the bar moves', async () => {
    const ctx = await signedIn(browser, s, 'phone-800');
    try {
      const page = await ctx.newPage();
      const marks: string[] = [];
      page.on('request', (r) => { if (new URL(r.url()).pathname.endsWith('/marks')) marks.push(r.method()); });
      await page.clock.install();
      await page.goto(s.url);
      await page.getByRole('heading', { name: POSTS[0]!.title }).waitFor({ timeout: 10_000 });
      await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
      await page.getByRole('button', { name: 'Search the feed' }).tap();
      await page.keyboard.type('e');
      await page.getByText(/^“e” · 3 posts ·/).waitFor({ timeout: 5000 });
      await page.clock.runFor(1100);
      const clear = page.getByRole('button', { name: 'Clear search' });
      // At this height Clear overlaps Save on the second result. Hold one finger inside both hit areas.
      const point = await clear.evaluate((button) => {
        const r = button.getBoundingClientRect();
        const save = document.querySelectorAll('button[aria-label="Save"]')[1]!.getBoundingClientRect();
        const x = Math.round((Math.max(r.left, save.left) + Math.min(r.right, save.right)) / 2);
        const y = Math.round((Math.max(r.top, save.top) + Math.min(r.bottom, save.bottom)) / 2);
        return { x, y };
      });
      const underFinger = (): Promise<string | null | undefined> => page.evaluate(({ x, y }) =>
        document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label'), point);
      expect(await underFinger()).toBe('Clear search');
      // Observe the actual events after dispatch. A browser cancel on resize alone must not pass.
      const ends = await page.evaluateHandle(() => {
        const events: TouchEvent[] = [];
        window.addEventListener('touchend', (e) => events.push(e), { capture: true });
        return events;
      });
      const touch = await ctx.newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      // The first resize after the keyboard rise window can lower the bar without moving the finger.
      await page.setViewportSize({ width: 440, height: 812 });
      await expect.poll(underFinger, { timeout: 3000 }).toBe('Save');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      expect(await ends.evaluate((events) => events.map((e) => e.defaultPrevented))).toEqual([true]);
      await page.clock.resume();
      const field = page.getByRole('textbox', { name: 'Search the feed' });
      expect(await field.inputValue()).toBe('e');
      // With the bar stationary, a small slip beyond the right edge still belongs to Clear.
      await clear.tap({ trial: true }); // Wait for the end of the move before choosing the edge.
      const edge = await clear.evaluate((button) => {
        const r = button.getBoundingClientRect();
        return { x: r.right - 1, y: r.top + r.height / 2 };
      });
      expect(await clear.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), edge)).toBe(true);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [edge] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: edge.x + 8, y: edge.y }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
      expect(await ends.evaluate((events) => events.map((e) => e.defaultPrevented))).toEqual([true, false]);
      await ends.dispose();
      expect(await field.inputValue()).toBe('');
      expect(marks).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('on a phone the tab bar draws back to one round button, and a tap on it ends the search', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: POSTS[0]!.title }).waitFor({ timeout: 10_000 });
    const bar = page.getByRole('navigation', { name: 'Tabs' });
    await page.getByRole('button', { name: 'Search the feed' }).tap();
    const field = page.getByRole('textbox', { name: 'Search the feed' });
    expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await bar.getAttribute('class')).toContain('is-collapsed');
    await page.keyboard.type('radar');
    await page.getByText(/^“radar” · 1 post ·/).waitFor({ timeout: 5000 });
    await bar.getByRole('button', { name: /^Feed/ }).tap();
    expect(await bar.getAttribute('class')).not.toContain('is-collapsed');
    expect(await page.locator('[data-slot="post-card"][data-variant="row"]').count()).toBe(3);
    await ctx.close();
  }, 60_000);
});
