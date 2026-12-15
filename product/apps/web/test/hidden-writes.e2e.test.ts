// Writes started on a visible hidden board retain ?hidden=1. Switching apps or losing window focus
// locks the board and sends the comment bar draft. Dropping the flag would cause a 403 and lose
// the draft.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }, { id: 'c2', n: 2, title: 'A pasta maker' }] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const put = s.cli(['boards', 'put', '-', '--id', 'gift'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  const hide = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'board', boardId: 'gift', hidden: true }) });
  if (hide.status !== 200) throw new Error(`hide: ${hide.status} ${await hide.text()}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** The person's comment on a card (the API's `note` is the top-level comments joined), read with ?hidden=1. */
async function noteOn(card: string): Promise<string | null> {
  const b = (await (await fetch(`${s.url}/api/boards/gift?hidden=1`, { headers: s.api })).json()) as { cardList: Array<{ id: string; note: string | null }> };
  return b.cardList.find((c) => c.id === card)?.note ?? null;
}

async function waitForNote(card: string, text: string, ms = 4000): Promise<string | null> {
  const end = Date.now() + ms;
  let got = await noteOn(card);
  while (got !== text && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    got = await noteOn(card);
  }
  return got;
}

const AWAY: Array<{ name: string; off: (page: Page) => Promise<void> }> = [
  {
    name: 'the page is hidden (an iPhone app switch)',
    off: (page) => page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    }),
  },
  {
    name: 'the window loses focus (another app on the laptop)',
    off: async (page) => {
      await page.evaluate(() => {
        document.hasFocus = () => false;
        window.dispatchEvent(new Event('blur'));
      });
      await page.waitForTimeout(50);
      await page.evaluate(() => { document.hasFocus = Document.prototype.hasFocus; });
    },
  },
];

describe('words typed in the comment bar of a shown hidden board', () => {
  for (const [i, away] of AWAY.entries()) {
    it(`are stored as a comment when Hidden goes off 150 ms after typing: ${away.name}`, async () => {
      const ctx = await signedIn(browser, s, 'laptop-797');
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const refused: string[] = [];
      page.on('response', (r) => { if (r.request().method() !== 'GET' && r.status() >= 400) refused.push(`${r.request().method()} ${r.url().replace(s.url, '')} ${r.status()}`); });
      await page.goto(`${s.url}/taste/gift`);
      await page.getByText('This board is hidden').waitFor({ timeout: 10_000 });
      await page.getByRole('button', { name: /^Show$/ }).first().click();
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      // The panel beside the card is open by default on a laptop; one card per case, so each starts empty.
      if (i > 0) await page.keyboard.press('s');
      const card = `c${i + 1}`;
      const note = page.getByPlaceholder('Comment on this card').first();
      await note.waitFor({ timeout: 5000 });
      const text = `typed then away ${i + 1}`;
      await note.click();
      await page.keyboard.type(text);
      await page.waitForTimeout(150);
      await away.off(page);
      // Hidden is off: the board is locked again.
      await page.getByText('This board is hidden').waitFor({ timeout: 5000 });
      expect(await waitForNote(card, text)).toBe(text);
      expect(refused).toEqual([]);
      expect(errors).toEqual([]);
      await ctx.close();
    }, 60_000);
  }
});
