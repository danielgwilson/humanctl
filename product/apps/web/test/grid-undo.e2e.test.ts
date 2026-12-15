// In All cards, Z restores the previous answer and logs the change as an undo.
// Once the stack is empty, show "Nothing to undo."

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Claims', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Ship it this week' },
  { id: 'c2', n: 2, title: 'Wait a day' },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const put = s.cli(['boards', 'put', '-', '--id', 'gz'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** c1's stored answer (empty when it has none), whether it is marked an undo, and its log's actions. */
function c1(): { v: string; undo: boolean | null; actions: string[] } {
  const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
  try {
    const vote = db.prepare("SELECT v, data FROM votes WHERE board_id = 'gz' AND card_id = 'c1'").get() as { v: string; data: string } | undefined;
    const log = db.prepare("SELECT action FROM board_log WHERE board_id = 'gz' AND card_id = 'c1' AND action IN ('vote', 'undo') ORDER BY doc_v").all() as Array<{ action: string }>;
    return { v: vote?.v ?? '', undo: vote ? ((JSON.parse(vote.data) as { undo?: boolean }).undo ?? null) : null, actions: log.map((x) => x.action) };
  } finally {
    db.close();
  }
}

describe('All cards', () => {
  it('undoes its last vote on Z, logged as an undo, and says when there is none', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/gz?view=board`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      // The toast stays in the page once shown; it is up while it carries is-on.
      const none = page.locator('[data-slot="toast"].is-on').filter({ hasText: 'Nothing to undo.' });
      await page.keyboard.press('z');
      await none.waitFor({ timeout: 3000 });

      const tile = page.locator('[data-card="c1"]');
      await tile.hover();
      await tile.getByRole('button', { name: 'Agree', exact: true }).click();
      await expect.poll(() => c1().v, { timeout: 5000 }).toBe('agree');
      await tile.hover();
      await tile.getByRole('button', { name: 'Disagree', exact: true }).click();
      await expect.poll(() => c1().v, { timeout: 5000 }).toBe('disagree');
      await expect.poll(() => none.count(), { timeout: 5000 }).toBe(0);

      // Z takes the last grid vote back to the answer it replaced: an undo, not a third vote.
      await page.keyboard.press('z');
      await expect.poll(() => c1().v, { timeout: 5000 }).toBe('agree');
      expect(c1()).toEqual({ v: 'agree', undo: true, actions: ['vote', 'vote', 'undo'] });
      await expect.poll(() => tile.getByRole('button', { name: 'Agree', exact: true }).getAttribute('aria-pressed')).toBe('true');
      // Holding the key repeats the undo, eventually clearing the answer and exhausting the stack.
      await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', repeat: true, bubbles: true })); });
      await expect.poll(() => c1().v, { timeout: 5000 }).toBe('');
      expect(c1().actions).toEqual(['vote', 'vote', 'undo', 'undo']);
      await page.keyboard.press('z');
      await none.waitFor({ timeout: 3000 });
      expect(c1().actions).toEqual(['vote', 'vote', 'undo', 'undo']);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
