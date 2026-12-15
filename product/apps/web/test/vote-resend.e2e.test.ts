// A vote still queued when the app closes should resume from localStorage on the next load.
// Preserve any newer answer submitted from another device.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { BrowserContext, Browser, Page } from 'playwright-core';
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
  for (const id of ['vr-again', 'vr-other', 'vr-503', 'vr-400', 'vr-retry', 'vr-b-same', 'vr-b-back']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(id)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** c1's stored answer on a board (empty when it has none) and the answers its log recorded. */
function stored(boardId: string): { v: string; logged: string[] } {
  const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
  try {
    const vote = db.prepare("SELECT v FROM votes WHERE board_id = ? AND card_id = 'c1'").get(boardId) as { v: string } | undefined;
    const log = db.prepare("SELECT v FROM board_log WHERE board_id = ? AND card_id = 'c1' AND action IN ('vote', 'undo') ORDER BY doc_v").all(boardId) as Array<{ v: string }>;
    return { v: vote?.v ?? '', logged: log.map((x) => x.v) };
  } finally {
    db.close();
  }
}

const unsent = (page: Page): Promise<number> => page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith('hub:votes-out:')).length);

/** Another device's answer on c1, under its own write id when `key` is given (a page's) or none (a token's). */
async function deviceB(boardId: string, v: string, key?: string): Promise<void> {
  const r = await fetch(`${s.url}/api/boards/${boardId}/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify({ v }) });
  if (r.status !== 200) throw new Error(`device b: ${r.status}`);
}

/** On All cards: answers c1 in turn, then closes the page. With `hold`, every request from the first on is held. */
async function gridAnswers(ctx: BrowserContext, boardId: string, answers: string[], hold: number): Promise<void> {
  const page = await ctx.newPage();
  await page.goto(`${s.url}/taste/${boardId}?view=board`);
  await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
  const tile = page.locator('[data-card="c1"]');
  for (const [i, a] of answers.entries()) {
    if (i === hold) await page.route(`**/api/boards/${boardId}/votes/c1`, () => new Promise<void>(() => undefined));
    if (i < hold) {
      await tile.hover();
      await tile.getByRole('button', { name: a, exact: true }).click();
      await expect.poll(() => stored(boardId).v, { timeout: 5000 }).toBe(a.toLowerCase());
      continue;
    }
    await tile.hover();
    await tile.getByRole('button', { name: a, exact: true }).click();
  }
  await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(1);
  await page.close();
  await new Promise((r) => { setTimeout(r, 1500); });
}

/**
 * On All cards: Agree on c1 with its request held, then Disagree, which waits behind it, then the page closes. The
 * held request goes out with keepalive and may land as the page closes; the one behind it was never sent.
 */
async function answerAndClose(ctx: BrowserContext, boardId: string): Promise<void> {
  const page = await ctx.newPage();
  await page.route(`**/api/boards/${boardId}/votes/c1`, () => new Promise<void>(() => undefined));
  await page.goto(`${s.url}/taste/${boardId}?view=board`);
  await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
  const tile = page.locator('[data-card="c1"]');
  await tile.hover();
  await tile.getByRole('button', { name: 'Agree', exact: true }).click();
  await tile.hover();
  await tile.getByRole('button', { name: 'Disagree', exact: true }).click();
  await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(1);
  await page.close();
  // Whatever the held request does, it has done it by now.
  await new Promise((r) => { setTimeout(r, 1500); });
  expect(stored(boardId).v).not.toBe('disagree');
}

describe('a vote the page never sent', () => {
  it('goes out on the next load, and the board opens past it', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      await answerAndClose(ctx, 'vr-again');
      const page = await ctx.newPage();
      await page.goto(`${s.url}/taste/vr-again`);
      await expect.poll(() => stored('vr-again').v, { timeout: 10_000 }).toBe('disagree');
      expect(stored('vr-again').logged.at(-1)).toBe('disagree');
      await page.getByText('Wait a day').first().waitFor({ timeout: 5000 });
      await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('is dropped when another device answered the card since', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      await answerAndClose(ctx, 'vr-other');
      await deviceB('vr-other', 'partly');
      const page = await ctx.newPage();
      await page.goto(`${s.url}/taste/vr-other`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(0);
      await page.waitForTimeout(800);
      expect(stored('vr-other').v).toBe('partly');
      expect(stored('vr-other').logged).not.toContain('disagree');
    } finally {
      await ctx.close();
    }
  }, 90_000);

  /** Answers c1 with Agree in the board while the server answers every try with `status`; returns how many tries. */
  async function refused(page: Page, boardId: string, status: number): Promise<number> {
    const url = `**/api/boards/${boardId}/votes/c1`;
    let tries = 0;
    await page.route(url, (route) => { tries += 1; return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: `status ${status}` }) }); });
    await page.goto(`${s.url}/taste/${boardId}`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.keyboard.press('ArrowRight');
    // Retry a 5xx response three more times at intervals of 300 to 1,200 ms before reporting failure.
    await page.getByText(/not saved/).first().waitFor({ timeout: 10_000 });
    await page.unroute(url);
    return tries;
  }

  it('keeps a vote after a 503 and resends it on the next load', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      const page = await ctx.newPage();
      expect(await refused(page, 'vr-503', 503)).toBe(4);
      expect(await unsent(page)).toBe(1);
      expect(stored('vr-503').v).toBe('');
      await page.reload();
      await expect.poll(() => stored('vr-503').v, { timeout: 10_000 }).toBe('agree');
      await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('refused with a 400, is dropped: the next load sends nothing', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      const page = await ctx.newPage();
      expect(await refused(page, 'vr-400', 400)).toBe(1);
      expect(await page.getByRole('button', { name: 'Retry' }).count()).toBe(0);
      expect(await unsent(page)).toBe(0);
      await page.reload();
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(1000);
      expect(stored('vr-400')).toEqual({ v: '', logged: [] });
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('resends a vote after a 503 on Retry without a reload', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      const page = await ctx.newPage();
      await refused(page, 'vr-retry', 503);
      await page.getByRole('button', { name: 'Retry' }).click();
      await expect.poll(() => stored('vr-retry').v, { timeout: 10_000 }).toBe('agree');
      await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('preserves a newer answer from another device even if it matches a queued vote', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      // Agree held, Partly and Disagree behind it; then device B answers Partly.
      await gridAnswers(ctx, 'vr-b-same', ['Agree', 'Partly', 'Disagree'], 0);
      await deviceB('vr-b-same', 'partly', 'device-b-1');
      const page = await ctx.newPage();
      await page.goto(`${s.url}/taste/vr-b-same`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(0);
      await page.waitForTimeout(800);
      expect(stored('vr-b-same').v).toBe('partly');
      expect(stored('vr-b-same').logged).not.toContain('disagree');
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('preserves an answer that another device changed and then restored', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    try {
      // Agree lands; then Partly held and Disagree behind it; then device B goes Partly and back to Agree.
      await gridAnswers(ctx, 'vr-b-back', ['Agree', 'Partly', 'Disagree'], 1);
      await deviceB('vr-b-back', 'partly', 'device-b-1');
      await deviceB('vr-b-back', 'agree', 'device-b-2');
      const page = await ctx.newPage();
      await page.goto(`${s.url}/taste/vr-b-back`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      await expect.poll(() => unsent(page), { timeout: 5000 }).toBe(0);
      await page.waitForTimeout(800);
      expect(stored('vr-b-back').v).toBe('agree');
      expect(stored('vr-b-back').logged).not.toContain('disagree');
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
