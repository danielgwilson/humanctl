// Skip an answered card without writing a vote using S, Right, the Skip button, the menu or a right
// swipe. Finished boards open in All cards. A board with a later round waiting keeps the end screen
// and Start round button.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, swipe, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Claims', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Ship it this week' },
  { id: 'c2', n: 2, title: 'Wait a day' },
  { id: 'c3', n: 3, title: 'Ask first' },
] }] }] };

// Round 1 holds r1 and r2; r3 waits in round 2.
const ROUNDS = { meta: { title: 'Rounds', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'r1', n: 1, title: 'First claim' },
  { id: 'r2', n: 2, title: 'Second claim' },
  { id: 'r3', n: 3, title: 'Later claim', sitting: 2 },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of [
    'sk', 'left-touch', 'left-key', 'prev-pass', 'prev-drag', 'prev-refused',
    'spring', 'held-digit', 'menu-flight',
  ]) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  const rounds = s.cli(['boards', 'put', '-', '--id', 'rd'], JSON.stringify(ROUNDS));
  if (rounds.status !== 0) throw new Error(`boards put: ${rounds.err}`);
  const four = { meta: { ...BOARD.meta, answers: 4 }, sections: [{ id: 's', families: [{ ...BOARD.sections[0]!.families[0]!, judge: 'look' }] }] };
  const narrow = s.cli(['boards', 'put', '-', '--id', 'narrow'], JSON.stringify(four));
  if (narrow.status !== 0) throw new Error(`boards put: ${narrow.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** Every stored vote and every log line of the board, read straight from the database. */
function stored(board = 'sk'): { votes: unknown[]; log: unknown[] } {
  const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
  try {
    return {
      votes: db.prepare('SELECT card_id, v, data FROM votes WHERE board_id = ? ORDER BY card_id').all(board),
      log: db.prepare('SELECT card_id, action, doc_v FROM board_log WHERE board_id = ? ORDER BY doc_v').all(board),
    };
  } finally {
    db.close();
  }
}

const topTitle = (page: Page): Promise<string> => page.locator('.swipe-card[data-depth="0"]').innerText();
const current = async (page: Page, n: number): Promise<void> => {
  await page.locator('.swipe-card[data-depth="0"]').filter({ hasText: ['Ship it this week', 'Wait a day', 'Ask first'][n - 1]! }).waitFor({ timeout: 5000 });
};
const control = (page: Page, name: string | RegExp) => page.locator('[data-slot="board-controls"]').getByRole('button', { name, exact: typeof name === 'string' });
async function jump(page: Page, n: number): Promise<void> {
  await page.getByRole('button', { name: 'Results', exact: true }).click();
  const results = page.locator('[data-slot="board-results"]');
  await results.locator('.board-results-row').nth(n - 1).click();
  await results.waitFor({ state: 'detached' });
  await current(page, n);
}

describe('looking at a saved answer', () => {
  it('keeps the edge of Undo separate from a vote on a small phone', async () => {
    const ctx = await signedIn(browser, s, 'phone-800');
    const page = await ctx.newPage();
    try {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(`${s.url}/taste/narrow`);
      await current(page, 1);
      await control(page, 'Love').tap({ timeout: 3000 });
      await current(page, 2);
      const undo = control(page, /Rewind.*Undo #1/);
      await undo.waitFor({ timeout: 3000 });
      const edge = await undo.evaluate((b) => {
        const box = b.getBoundingClientRect();
        return { x: box.right - 2, y: box.top + box.height / 2 };
      });
      await page.touchscreen.tap(edge.x, edge.y);
      await expect.poll(() => stored('narrow').log.at(-1)).toMatchObject({ action: 'undo', card_id: 'c1' });
      expect(stored('narrow').votes).toMatchObject([{ card_id: 'c1', v: '' }]);
    } finally { await ctx.close(); }
  });

  for (const touch of [true, false]) it(`${touch ? 'swipe left' : 'ArrowLeft'} on #1 after Results keeps #2 until an explicit Undo`, async () => {
    const id = touch ? 'left-touch' : 'left-key';
    const ctx = await signedIn(browser, s, touch ? 'phone-800' : 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${id}`);
      await control(page, 'Agree').click();
      await current(page, 2);
      await control(page, 'Disagree').click();
      await current(page, 3);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'agree' }, { v: 'disagree' }]);
      const before = stored(id);
      await jump(page, 1);
      const writes: string[] = [];
      page.on('request', r => { if (r.method() === 'PUT' && r.url().includes('/votes/')) writes.push(r.url()); });
      if (touch) {
        const box = (await page.locator('.swipe-card[data-depth="0"]').boundingBox())!;
        const y = box.y + box.height / 2;
        await swipe(ctx, page, { x: box.x + 0.75 * box.width, y }, { x: box.x + 0.2 * box.width, y });
      } else await page.keyboard.press('ArrowLeft');
      // The blocked move has no next screen to wait for. Allow a card to finish flying out.
      await page.waitForTimeout(650);
      expect(writes).toEqual([]);
      expect(stored(id)).toEqual(before);
      await current(page, 1);
      const undo = control(page, /Rewind.*Undo #2/);
      expect(await undo.getAttribute('aria-keyshortcuts')).not.toContain('ArrowLeft');
      if (touch) await undo.tap();
      else await page.keyboard.press('z');
      await current(page, 2);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'agree' }, { v: '' }]);
      expect(writes).toHaveLength(1);
      expect(stored(id).log.at(-1)).toMatchObject({ action: 'undo', card_id: 'c2' });
    } finally { await ctx.close(); }
  });

  for (const route of ['back', 'return', 'grid', 'grid-same']) it(`can edit again after leaving mid-flight via ${route}`, async () => {
    // A retry must start on card 1 even if the previous browser finished saving after it closed.
    const id = 'flight-' + route + '-' + crypto.randomUUID();
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${id}`);
      // The deck advances before either write has to land. Make both setup votes a precondition of the edit.
      const [first, second] = await Promise.all([
        page.waitForResponse(`${s.url}/api/boards/${id}/votes/c1`, { timeout: 10_000 }),
        page.waitForResponse(`${s.url}/api/boards/${id}/votes/c2`, { timeout: 10_000 }),
        (async () => {
          await control(page, 'Agree').click();
          await current(page, 2);
          await control(page, 'Agree').click();
          await current(page, 3);
        })(),
      ]);
      expect([first.status(), second.status()]).toEqual([200, 200]);
      expect(stored(id).votes).toMatchObject([{ card_id: 'c1', v: 'agree' }, { card_id: 'c2', v: 'agree' }]);
      await jump(page, 2);
      const before = stored(id);
      const writes: string[] = [];
      page.on('request', r => { if (r.method() === 'PUT' && r.url().includes('/votes/')) writes.push(r.url()); });
      await page.keyboard.press('3');
      await page.locator('.board-control[data-armed]').first().waitFor({ state: 'attached', timeout: 1500 });
      if (route.startsWith('grid')) {
        await page.getByRole('button', { name: 'All cards', exact: true }).click({ timeout: 3000 });
        const tile = route === 'grid' ? 'c1' : 'c2';
        await page.locator(`[data-card="${tile}"] .board-grid-media`).click({ timeout: 3000 });
      } else await page.keyboard.press('ArrowLeft');
      await current(page, route === 'grid-same' ? 2 : 1);
      if (route === 'return') {
        await page.keyboard.press('ArrowRight');
        await current(page, 2);
      }
      await page.waitForTimeout(750);
      expect(writes).toEqual([]);
      expect(stored(id)).toEqual(before);
      expect(await page.locator('.board-control[data-on]').count()).toBe(0);
      await control(page, 'Disagree').click();
      await expect.poll(() => stored(id).votes, { timeout: 3000 }).toMatchObject(route === 'return' || route === 'grid-same'
        ? [{ v: 'agree' }, { v: 'disagree' }]
        : [{ v: 'disagree' }, { v: 'agree' }]);
    } finally { await ctx.close(); }
  });

  it('moving the pointer cannot cancel a digit already in flight', async () => {
    const id = 'held-digit';
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${id}`);
      await current(page, 1);
      const box = (await page.locator('.swipe-card[data-depth="0"]').boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.keyboard.press('3');
      await page.locator('.board-control[data-armed]').first().waitFor({ state: 'attached', timeout: 1500 });
      await page.mouse.move(x + 30, y);
      await page.mouse.up();
      await expect.poll(() => stored(id).votes, { timeout: 3000 }).toMatchObject([{ card_id: 'c1', v: 'disagree' }]);
      await current(page, 2);
      await control(page, 'Agree').click();
      await current(page, 3);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'disagree' }, { v: 'agree' }]);
    } finally { await ctx.close(); }
  });

  it('ignores two pixels of hand travel while a blank card springs back', async () => {
    const id = 'spring';
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.clock.install();
      await page.goto(`${s.url}/taste/${id}`);
      await control(page, 'Skip').click();
      await current(page, 2);
      await control(page, 'Agree').click();
      await current(page, 3);
      await expect.poll(() => stored(id).votes).toMatchObject([{ card_id: 'c2', v: 'agree' }]);
      await jump(page, 2);
      const before = stored(id);
      const top = page.locator('.swipe-card[data-depth="0"]');
      // Hold the incoming card partly on screen so that the test does not race individual frames.
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
      const box = (await top.boundingBox())!;
      const point = { x: Math.ceil(box.x + 40), y: Math.ceil(box.y + box.height / 2) };
      await page.mouse.move(point.x, point.y);
      await page.keyboard.press('ArrowLeft');
      await current(page, 1);
      let entering = (await top.boundingBox())!;
      for (let i = 0; i < 30; i++) {
        await page.clock.runFor(16);
        entering = (await top.boundingBox())!;
        if (box.x - entering.x > 120 && entering.x + entering.width > point.x + 16) break;
      }
      expect(box.x - entering.x).toBeGreaterThan(120);
      expect(entering.x + entering.width).toBeGreaterThan(point.x);
      await page.mouse.down();
      expect(await top.evaluate(el => el.classList.contains('is-held'))).toBe(true);
      await page.mouse.move(point.x - 2, point.y);
      expect(await page.locator('.board-control[data-armed]').count()).toBe(0);
      await page.mouse.up();
      await page.clock.runFor(950);
      await page.waitForTimeout(200);
      expect(stored(id)).toEqual(before);
    } finally { await ctx.close(); }
  });

  it('a refusal during a browse gesture cannot turn that gesture into a vote', async () => {
    const id = 'prev-refused';
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    const writes: string[] = [];
    let release = (): void => {};
    const wait = new Promise<void>(resolve => { release = resolve; });
    try {
      await page.route(`**/api/boards/${id}/votes/c1`, async route => {
        writes.push(route.request().postDataJSON().v);
        await wait;
        await route.fulfill({ status: 400, json: { error: 'refused' } });
      });
      await page.goto(`${s.url}/taste/${id}`);
      await control(page, 'Agree').click();
      await current(page, 2);
      await expect.poll(() => writes).toEqual(['agree']);
      await jump(page, 1);
      const top = page.locator('.swipe-card[data-depth="0"]');
      const chip = top.locator('.card-chip');
      await chip.waitFor({ timeout: 3000 });
      const r = (await top.boundingBox())!;
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 170, y, { steps: 10 });
      release();
      await chip.waitFor({ state: 'detached', timeout: 5000 });
      await page.mouse.move(x - 180, y);
      await page.mouse.up();
      await page.waitForTimeout(650);
      expect(writes).toEqual(['agree']);
      await current(page, 1);
      // A repeat reaching a focused card after the refusal must not start a new vote, either.
      await top.focus();
      await top.dispatchEvent('keydown', { key: 'ArrowLeft', repeat: true });
      await page.keyboard.press('Shift+ArrowLeft');
      await page.waitForTimeout(650);
      expect(writes).toEqual(['agree']);
    } finally {
      release();
      await ctx.close();
    }
  });

  it('does not preview votes while browsing and still lets a digit edit the card', async () => {
    const id = 'prev-drag';
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    const top = page.locator('.swipe-card[data-depth="0"]');
    const drag = async (dx: number, dy: number) => {
      const rect = (await top.boundingBox())!;
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 10 });
      expect(await top.evaluate(el => el.classList.contains('is-held'))).toBe(true);
      expect(await page.locator('.answer-fx.is-armed, .board-control[data-on]').count()).toBe(0);
      await page.mouse.up();
    };
    try {
      await page.goto(`${s.url}/taste/${id}`);
      await current(page, 1);
      await top.focus();
      // The page leaves modified keys to the browser. The focused card must also leave them alone.
      await page.keyboard.press('Control+ArrowLeft');
      await page.waitForTimeout(600);
      expect(stored(id).votes).toEqual([]);
      await page.keyboard.press('ArrowRight');
      await current(page, 2);
      await page.keyboard.press('ArrowRight');
      await current(page, 3);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'agree' }, { v: 'agree' }]);
      const before = stored(id);
      await jump(page, 2);
      await drag(-170, 0);
      await current(page, 1);
      await page.waitForTimeout(600);
      await drag(0, -160);
      await page.waitForTimeout(600);
      await current(page, 1);
      await drag(170, 0);
      await current(page, 2);
      expect(stored(id)).toEqual(before);
      await page.keyboard.press('3');
      await current(page, 3);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'agree' }, { v: 'disagree' }]);
      await page.keyboard.press('Backspace');
      await current(page, 2);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'agree' }, { v: 'agree' }]);
    } finally { await ctx.close(); }
  });

  it('moves within the pass and keeps the last Skip as the next Rewind step', async () => {
    const id = 'prev-pass';
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${id}`);
      await control(page, 'Partly').click();
      await current(page, 2);
      await control(page, 'Agree').click();
      await current(page, 3);
      await control(page, 'Partly').click();
      await page.getByRole('button', { name: 'One more pass' }).click();
      await current(page, 1);
      await expect.poll(() => stored(id).votes.length).toBe(3);
      const before = stored(id);
      await page.keyboard.press('s');
      await current(page, 3);
      await page.keyboard.press('ArrowLeft');
      await current(page, 1);
      await control(page, /Rewind.*Back to #1/).waitFor({ timeout: 3000 });
      await page.keyboard.press('z');
      await current(page, 1);
      await expect.poll(() => control(page, 'Rewind').isDisabled()).toBe(true);
      expect(stored(id)).toEqual(before);
      await page.keyboard.press('ArrowRight');
      await current(page, 3);
      await control(page, 'Skip').click();
      await page.getByRole('button', { name: 'Back to #3' }).waitFor({ timeout: 5000 });
      expect(await page.getByRole('button', { name: 'Undo last answer' }).count()).toBe(0);
      expect(stored(id)).toEqual(before);
    } finally { await ctx.close(); }
  });

  it('dismisses a menu opened mid-answer without carrying its actions to the new card', async () => {
    const id = 'menu-flight';
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.clock.install();
      await page.goto(`${s.url}/taste/${id}`);
      await current(page, 1);
      const top = page.locator('.swipe-card[data-depth="0"]');
      const menu = page.getByRole('menu', { name: 'Card actions' });
      await top.focus();
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 600));
      await page.keyboard.press('3');
      await page.locator('.board-control[data-armed]').first().waitFor({ state: 'attached', timeout: 1500 });
      await page.keyboard.press('Shift+F10');
      await page.clock.runFor(70);
      expect(await menu.count()).toBe(1);
      await current(page, 1);
      await page.clock.runFor(870);
      await current(page, 2);
      expect(await menu.count()).toBe(0);
      await expect.poll(() => stored(id).votes).toMatchObject([{ card_id: 'c1', v: 'disagree' }]);
      // Return to the exact same blank card before opening any new menu. No stale
      // popup or focus guard should come back with it.
      await page.keyboard.press('z');
      await page.clock.runFor(950);
      await current(page, 1);
      expect(await page.locator('[data-slot="context-menu"]').count()).toBe(0);
      await page.keyboard.press('Tab');
      await page.clock.runFor(240);
      expect(await page.evaluate(() => document.activeElement?.closest('[role="menu"]') === null)).toBe(true);
      await page.clock.resume();
      await top.click({ button: 'right' });
      await menu.getByRole('menuitem', { name: /^Agree/ }).click({ timeout: 3000 });
      await current(page, 2);
      await expect.poll(() => stored(id).votes).toMatchObject([{ card_id: 'c1', v: 'agree' }]);
      const before = stored(id);
      await top.click({ button: 'right' });
      await menu.getByRole('menuitem', { name: /^Skip/ }).click({ timeout: 3000 });
      await current(page, 3);
      await jump(page, 1);
      expect(await menu.count()).toBe(0);
      expect(stored(id)).toEqual(before);
    } finally { await ctx.close(); }
  });

  it('lets the menu take keys without voting, moving or undoing behind it', async () => {
    // A retry must start with no saved answers even if the prior attempt finished writing.
    const id = 'menu-keys-' + crypto.randomUUID();
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${id}`);
      await current(page, 1);
      const top = page.locator('.swipe-card[data-depth="0"]');
      const menu = page.getByRole('menu', { name: 'Card actions' });
      await top.focus();
      await page.keyboard.press('Shift+F10');
      await menu.waitFor({ timeout: 3000 });
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(650);
      expect(stored(id)).toEqual({ votes: [], log: [] });
      await current(page, 1);
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached', timeout: 3000 });
      // Keep the two answers back to back. Seeing the third card can precede either save.
      const [first, second] = await Promise.all([
        page.waitForResponse(`${s.url}/api/boards/${id}/votes/c1`, { timeout: 10_000 }),
        page.waitForResponse(`${s.url}/api/boards/${id}/votes/c2`, { timeout: 10_000 }),
        (async () => {
          await page.keyboard.press('ArrowRight');
          await current(page, 2);
          await control(page, 'Agree').click();
          await current(page, 3);
        })(),
      ]);
      expect([first.status(), second.status()]).toEqual([200, 200]);
      const before = stored(id);
      expect(before.votes).toMatchObject([{ card_id: 'c1', v: 'agree' }, { card_id: 'c2', v: 'agree' }]);
      expect(before.log).toMatchObject([{ action: 'vote' }, { action: 'vote' }]);
      await jump(page, 2);
      await top.click({ button: 'right' });
      await menu.waitFor({ timeout: 3000 });
      await page.keyboard.press('z');
      // Left closes this menu. It must not simultaneously move to the previous card.
      await expect.poll(() => menu.evaluate((el) => el.matches(':focus-within'))).toBe(true);
      await page.keyboard.press('ArrowLeft');
      await menu.waitFor({ state: 'detached', timeout: 3000 });
      await current(page, 2);
      expect(stored(id)).toEqual(before);
      await top.click({ button: 'right' });
      await menu.waitFor({ timeout: 3000 });
      await expect.poll(() => menu.evaluate((el) => el.matches(':focus-within'))).toBe(true);
      await page.keyboard.press('Home');
      const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-id'));
      await expect.poll(focused).toBe('skip');
      await page.keyboard.press('ArrowDown');
      await expect.poll(focused).toBe('previous');
      await page.keyboard.press('Enter');
      await menu.waitFor({ state: 'detached', timeout: 3000 });
      await current(page, 1);
      expect(stored(id)).toEqual(before);
    } finally { await ctx.close(); }
  });

  it('offers Previous separately from Undo and sends a draft once on the card being left', async () => {
    // A retry must not inherit either vote or the comment from a previous attempt.
    const id = 'prev-menu-' + crypto.randomUUID();
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/${id}`);
      await control(page, 'Agree').click();
      await current(page, 2);
      await control(page, 'Agree').click();
      await current(page, 3);
      await jump(page, 2);
      await expect.poll(() => stored(id).votes.length).toBe(2);
      const before = stored(id);
      const comments: string[] = [];
      page.on('request', r => { if (r.method() === 'PUT' && r.url().includes('/pins/')) comments.push(r.url()); });
      await page.getByPlaceholder('Comment on this card').fill('Keep Friday.');
      const menu = async () => page.locator('.swipe-card[data-depth="0"]').click({ button: 'right' });
      await menu();
      const undo = page.getByRole('menuitem', { name: /^Undo #2/ });
      await undo.waitFor({ timeout: 3000 });
      // Previous can show card 1 before the server has saved the draft on card 2.
      const url = `${s.url}/api/boards/${id}/pins/c2`;
      const [saved] = await Promise.all([
        page.waitForResponse(url, { timeout: 5000 }),
        page.getByRole('menuitem', { name: /^Previous card/ }).click().then(() => current(page, 1)),
      ]);
      expect(saved.status()).toBe(200);
      expect(await saved.json()).toMatchObject({ pins: [{ text: 'Keep Friday.' }] });
      expect(stored(id).log).toHaveLength(before.log.length + 1);
      expect(stored(id).log.at(-1)).toMatchObject({ action: 'pin', card_id: 'c2' });
      expect(stored(id).votes).toEqual(before.votes);
      await menu();
      expect(await page.getByRole('menuitem', { name: /^Previous card/ }).count()).toBe(0);
      await undo.click();
      await current(page, 2);
      await expect.poll(() => stored(id).votes).toMatchObject([{ v: 'agree' }, { v: '' }]);
      expect(comments).toEqual([url]);
    } finally { await ctx.close(); }
  });
});

describe('skip on a card that holds an answer', () => {
  it('writes nothing by any path, and a finished board opens in All cards', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      // Answer all three cards on the grid.
      await page.goto(`${s.url}/taste/sk?view=board`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      for (const id of ['c1', 'c2', 'c3']) {
        const tile = page.locator(`[data-card="${id}"]`);
        await tile.hover();
        await tile.getByRole('button', { name: 'Agree', exact: true }).click();
      }
      await expect.poll(() => stored().votes.length, { timeout: 5000 }).toBe(3);

      // The board is finished: its address opens the grid, not the board or the end screen.
      await page.goto(`${s.url}/taste/sk`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      expect(new URL(page.url()).searchParams.get('view')).toBe('board');

      // A tap on a card opens the board there.
      await page.locator('[data-card="c1"]').click();
      await page.locator('.swipe-card[data-depth="0"]').waitFor({ timeout: 10_000 });
      const before = stored();
      const first = await topTitle(page);

      const back = async (): Promise<void> => {
        await page.keyboard.press('ArrowLeft');
        await expect.poll(() => topTitle(page)).toBe(first);
      };
      const moved = async (): Promise<void> => {
        await expect.poll(() => topTitle(page)).not.toBe(first);
        expect(stored()).toEqual(before);
      };

      await page.keyboard.press('s');
      await moved();
      await back();

      await page.keyboard.press('ArrowRight');
      await moved();
      await back();

      await page.getByRole('button', { name: 'Skip', exact: true }).click();
      await moved();
      await back();

      await page.locator('.swipe-card[data-depth="0"]').click({ button: 'right' });
      await page.getByRole('menuitem', { name: /^Skip/ }).click();
      await moved();
      await back();

      await page.waitForTimeout(700);
      expect(await page.locator('[data-slot="context-menu"]').count()).toBe(0);
      const box = (await page.locator('.swipe-card[data-depth="0"]').boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + box.width / 2, y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i += 1) {
        await page.mouse.move(box.x + box.width / 2 + i * 40, y);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      await moved();
      await back();

      // Skipping a card with no answer is unchanged: it moves on and writes nothing either.
      expect(stored()).toEqual(before);
    } finally {
      await ctx.close();
    }
  }, 120_000);

  it('keeps the end screen when a later round is waiting', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/rd?view=board`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      for (const id of ['r1', 'r2']) {
        const tile = page.locator(`[data-card="${id}"]`);
        await tile.hover();
        await tile.getByRole('button', { name: 'Agree', exact: true }).click();
      }
      await expect.poll(() => stored('rd').votes.length, { timeout: 5000 }).toBe(2);

      // Round 1 is done and round 2 waits: the address opens the end screen, which offers round 2.
      await page.goto(`${s.url}/taste/rd`);
      await page.getByRole('button', { name: 'Start round 2' }).waitFor({ timeout: 10_000 });
      expect(new URL(page.url()).searchParams.get('view')).toBeNull();
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
