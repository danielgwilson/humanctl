// Send votes for each card in order. Hold the first request to verify that a quick second vote
// cannot arrive first and leave the server with the older answer.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Ship it this week' },
  { id: 'c2', n: 2, title: 'Wait a day' },
] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['vo-grid', 'vo-board']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(id)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** c1's stored answer on a board (empty when it has none) and its log's actions. */
function stored(boardId: string): { v: string; actions: string[] } {
  const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
  try {
    const vote = db.prepare("SELECT v FROM votes WHERE board_id = ? AND card_id = 'c1'").get(boardId) as { v: string } | undefined;
    const log = db.prepare("SELECT action FROM board_log WHERE board_id = ? AND card_id = 'c1' AND action IN ('vote', 'undo') ORDER BY doc_v").all(boardId) as Array<{ action: string }>;
    return { v: vote?.v ?? '', actions: log.map((x) => x.action) };
  } finally {
    db.close();
  }
}

/** Holds the next vote request for c1 by `ms`; the ones after it go at once. */
async function holdNext(page: Page, boardId: string, ms: number): Promise<void> {
  let held = false;
  await page.route(`**/api/boards/${boardId}/votes/c1`, async (route) => {
    if (!held) { held = true; await new Promise((r) => { setTimeout(r, ms); }); }
    await route.continue();
  });
}

describe('one card, two quick writes', () => {
  it('on All cards: two undos with the first held end on the second, stored and drawn', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/vo-grid?view=board`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      const tile = page.locator('[data-card="c1"]');
      await tile.hover();
      await tile.getByRole('button', { name: 'Agree', exact: true }).click();
      await expect.poll(() => stored('vo-grid').v, { timeout: 5000 }).toBe('agree');
      await tile.hover();
      await tile.getByRole('button', { name: 'Disagree', exact: true }).click();
      await expect.poll(() => stored('vo-grid').v, { timeout: 5000 }).toBe('disagree');
      await holdNext(page, 'vo-grid', 500);
      await page.keyboard.press('z');
      await page.waitForTimeout(30);
      await page.keyboard.press('z');
      await expect.poll(() => stored('vo-grid').actions, { timeout: 5000 }).toEqual(['vote', 'vote', 'undo', 'undo']);
      expect(stored('vo-grid').v).toBe('');
      expect(await tile.locator('button[aria-pressed="true"]').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('in the board: an answer held, then a quick Rewind, ends with no answer, stored and drawn', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/vo-board`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await holdNext(page, 'vo-board', 1500);
      await page.keyboard.press('ArrowRight');
      const bar = page.locator('[data-slot="board-shell"] > [data-slot="nav-bar"]');
      await expect.poll(async () => (await bar.innerText()).replace(/\s+/g, ' '), { timeout: 5000 }).toMatch(/1 \/ 2/);
      await page.keyboard.press('z');
      await page.getByText(/^Back to #1$/).waitFor({ timeout: 5000 });
      await expect.poll(() => stored('vo-board').actions, { timeout: 5000 }).toEqual(['vote', 'undo']);
      expect(stored('vo-board').v).toBe('');
      await expect.poll(async () => (await bar.innerText()).replace(/\s+/g, ' ')).toMatch(/0 \/ 2/);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
