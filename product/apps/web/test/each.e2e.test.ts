// When predictions are enabled after each answer, mark new votes with each. Rewind restores the
// previous vote without that mark. A prediction on the slip must respect the separate setting
// that keeps predictions sealed on the end screen.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Claims', agent: 'Claude', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Ship it this week', call: { v: 'agree' } },
  { id: 'c2', n: 2, title: 'Wait a day', call: { v: 'disagree' } },
  { id: 'c3', n: 3, title: 'Ask the team', call: { v: 'partly' } },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const put = s.cli(['boards', 'put', '-', '--id', 'eb'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  // An answer from before, so a later change to it has an earlier answer to rewind to.
  const r = await fetch(`${s.url}/api/boards/eb/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'partly' }) });
  if (r.status !== 200) throw new Error(`vote: ${r.status}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** c1's stored vote and its log lines, read from the data folder. */
function c1(): { v: string; each: boolean | null; undo: boolean | null; log: Array<[string, boolean | null]>; actions: string[] } {
  const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
  try {
    const vote = db.prepare("SELECT v, data FROM votes WHERE board_id = 'eb' AND card_id = 'c1'").get() as { v: string; data: string };
    const log = db.prepare("SELECT v, action, data FROM board_log WHERE board_id = 'eb' AND card_id = 'c1' AND action IN ('vote', 'undo') ORDER BY doc_v").all() as Array<{ v: string; action: string; data: string }>;
    const data = JSON.parse(vote.data) as { each?: boolean; undo?: boolean };
    return { v: vote.v, each: data.each ?? null, undo: data.undo ?? null, log: log.map((x) => [x.v, (JSON.parse(x.data) as { each?: boolean }).each ?? null]), actions: log.map((x) => x.action) };
  } finally {
    db.close();
  }
}

describe('the prediction after each answer', () => {
  it('restores the Taste scroll position after Back with browser scroll anchoring disabled', async () => {
    for (let i = 1; i <= 14; i += 1) {
      const doc = { meta: { title: `Scroll board ${i}`, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'F', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One card' }] }] }] };
      const put = s.cli(['boards', 'put', '-', '--id', `sb${i}`], JSON.stringify(doc));
      if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    }
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste`);
      // Safari has no scroll anchoring; with it off, only the page's own restore brings the place back.
      await page.evaluate(() => { document.documentElement.style.overflowAnchor = 'none'; document.body.style.overflowAnchor = 'none'; });
      const rows = page.locator('[data-slot="board-list"] .board-list-row');
      await expect.poll(async () => rows.count(), { timeout: 10_000 }).toBeGreaterThan(12);
      await page.waitForTimeout(800);
      await page.evaluate(() => window.scrollTo(0, 700));
      await page.waitForTimeout(300);
      const y0 = await page.evaluate(() => window.scrollY);
      expect(y0).toBeGreaterThan(300);
      const title = await page.evaluate(() => (document.elementFromPoint(200, 420)?.closest('.board-list-row')?.textContent ?? '').slice(0, 15));
      expect(title).toMatch(/Scroll board|Claims/);
      await page.mouse.click(200, 420);
      await page.waitForURL(/\/taste\/[^/?]+/, { timeout: 5000 });
      await page.waitForTimeout(500);
      await page.goBack();
      await page.waitForURL(/\/taste$/, { timeout: 5000 });
      await expect.poll(async () => page.evaluate(() => window.scrollY), { timeout: 5000 }).toBeGreaterThan(y0 - 5);
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - y0)).toBeLessThan(5);
      expect(await page.evaluate(() => (document.elementFromPoint(200, 420)?.closest('.board-list-row')?.textContent ?? '').slice(0, 15))).toBe(title);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('labels Back as Feed or Taste and returns to the originating post or board list', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await page.goto(s.url);
      const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Claims' }).first();
      await row.waitFor({ timeout: 10_000 });
      await row.getByRole('heading').first().tap();
      await page.waitForURL(/\/i\//, { timeout: 5000 });
      const post = new URL(page.url()).pathname;
      const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
      await open.getByText(/^Open board/).first().tap();
      await page.waitForURL(/\/taste\/eb/, { timeout: 5000 });
      const backButton = page.locator('[data-slot="nav-bar"] button').first();
      await expect.poll(async () => backButton.innerText(), { timeout: 5000 }).toBe('Feed');
      await backButton.tap();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 5000 }).toBe(post);
      // From Taste's list the same board says "Taste".
      await page.goto(`${s.url}/taste`);
      await page.locator('a[href="/taste/eb"], [data-slot="taste-row"]').filter({ hasText: 'Claims' }).first().tap();
      await page.waitForURL(/\/taste\/eb/, { timeout: 5000 });
      await expect.poll(async () => backButton.innerText(), { timeout: 5000 }).toBe('Taste');
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('clears the selected day when the pointer leaves the squares, including for weekday labels', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste`);
      // The board's earlier answer fills today's square.
      const day = page.locator('[data-slot="taste-days"] [data-day][data-level]').last();
      await day.waitFor({ timeout: 10_000 });
      const box = await day.boundingBox();
      if (!box) throw new Error('no day square');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const picked = page.locator('[data-slot="taste-days"] .is-picked');
      await expect.poll(async () => picked.count(), { timeout: 3000 }).toBe(1);
      const week = await page.locator('.taste-days-week').boundingBox();
      if (!week) throw new Error('no weekday labels');
      await page.mouse.move(week.x + week.width / 2, week.y + week.height / 2, { steps: 4 });
      await expect.poll(async () => picked.count(), { timeout: 3000 }).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it("opens Taste at the top when switching from a scrolled grid", async () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ id: `g${i + 1}`, n: i + 1, title: `Grid card ${i + 1}` }));
    const put = s.cli(['boards', 'put', '-', '--id', 'tall'], JSON.stringify({ meta: { title: 'A tall grid', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'F', judge: 'agree', items }] }] }));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    // Enough boards that Taste itself scrolls past where the grid was left.
    for (let i = 1; i <= 20; i += 1) {
      const doc = { meta: { title: `Taller list ${i}`, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'F', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One card' }] }] }] };
      const more = s.cli(['boards', 'put', '-', '--id', `tl${i}`], JSON.stringify(doc));
      if (more.status !== 0) throw new Error(`boards put: ${more.err}`);
    }
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/tall?view=board`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      await page.evaluate(() => window.scrollTo(0, 900));
      await expect.poll(async () => page.evaluate(() => window.scrollY), { timeout: 3000 }).toBeGreaterThan(400);
      await page.locator('.board-rail [data-slot="tab-bar"]').getByRole('button', { name: /^Taste/ }).click();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 5000 }).toBe('/taste');
      await page.locator('[data-slot="board-list"]').waitFor({ timeout: 5000 });
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(900);
      expect(await page.evaluate(() => window.scrollY)).toBeLessThan(2);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('marks the answer, not the rewind, and keeps the end screen sealed', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    // Keep the end screen sealed to verify that enabling predictions after each answer
    // does not also reveal the round summary (see end-host.e2e.test.ts).
    await ctx.addInitScript(() => { window.localStorage.setItem('humanctl:each:eb', '1'); window.localStorage.setItem('hub:end-sealed', '1'); });
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/eb`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      // Z with nothing to undo goes back a card, to c1 and its earlier answer; 1 answers it again, by strength.
      await page.keyboard.press('z');
      await page.waitForTimeout(400);
      await page.keyboard.press('1');
      await page.locator('[data-slot="board-slip"].is-on').waitFor({ timeout: 5000 });
      // Its turn ends and it says so: ui-shots waits for data-entering to go before it takes a slip's frame.
      await expect.poll(() => page.locator('[data-slot="board-slip"]').getAttribute('data-entering'), { timeout: 3000 }).toBeNull();
      await expect.poll(() => c1().v, { timeout: 5000 }).not.toBe('partly');
      const answered = c1();
      expect(answered.each).toBe(true);
      // The rewind writes partly back, with no mark.
      await page.waitForTimeout(2000);
      await page.keyboard.press('z');
      await expect.poll(() => c1().v, { timeout: 5000 }).toBe('partly');
      expect(c1().each).toBeNull();
      expect(c1().log).toEqual([['partly', null], [answered.v, true], ['partly', null]]);
      // The log records an undo even when it restores a previous answer.
      expect(c1().actions).toEqual(['vote', 'vote', 'undo']);
      expect(c1().undo).toBe(true);
      // The end of the round with Keep them sealed: the predictions wait for a tap, the setting or not.
      const show = page.getByRole('button', { name: /^Show Claude’s predictions/ });
      for (let i = 0; i < 6 && !(await show.isVisible()); i += 1) { await page.keyboard.press('1'); await page.waitForTimeout(900); }
      await show.waitFor({ timeout: 5000 });
      expect(await page.getByText(/matched your answer/).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);
  it("writes nothing for the answer a card already holds, and its rewind is no undo (engine castVote 'same', dCommit 'kept')", async () => {
    // Its own board: c1 holds Partly from before; the board opens at c2.
    const put = s.cli(['boards', 'put', '-', '--id', 'kb'], JSON.stringify({ ...BOARD, meta: { ...BOARD.meta, title: 'Kept' } }));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const held = await fetch(`${s.url}/api/boards/kb/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'partly' }) });
    expect(held.status).toBe(200);
    const kb = (): string[] => {
      const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
      try { return (db.prepare("SELECT action, v FROM board_log WHERE board_id = 'kb' AND card_id = 'c1' AND action IN ('vote', 'undo') ORDER BY doc_v").all() as Array<{ action: string; v: string }>).map((r) => `${r.action}:${r.v}`); } finally { db.close(); }
    };
    expect(kb()).toEqual(['vote:partly']);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/kb`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      // Return to c1 with no undo available, choose Partly again, then rewind.
      await page.keyboard.press('z');
      await page.waitForTimeout(400);
      await page.getByRole('group', { name: 'Answers' }).getByRole('button', { name: 'Partly', exact: true }).click();
      await page.waitForTimeout(1200);
      await page.keyboard.press('z');
      await page.waitForTimeout(1500);
      expect(kb()).toEqual(['vote:partly']);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('keeps Feed, Taste and Swipe cards in the bottom bar of the phone grid', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/eb?view=board`);
      const bar = page.locator('[data-slot="board-grid"] [data-slot="tab-bar"], .board-grid-rail [data-slot="tab-bar"]').first();
      await bar.waitFor({ state: 'visible', timeout: 10_000 });
      const box = await bar.boundingBox();
      const vp = page.viewportSize();
      if (!box || !vp) throw new Error('no bar');
      expect(box.y + box.height).toBeGreaterThan(vp.height - 100);
      expect(Math.round(box.width)).toBe(300);
      await bar.getByRole('button', { name: 'Swipe cards' }).tap();
      await expect.poll(() => new URL(page.url()).search, { timeout: 5000 }).toBe('');
      await page.goto(`${s.url}/taste/eb?view=board`);
      await bar.getByRole('button', { name: 'Taste' }).tap();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 5000 }).toBe('/taste');
    } finally {
      await ctx.close();
    }
  }, 60_000);
});
