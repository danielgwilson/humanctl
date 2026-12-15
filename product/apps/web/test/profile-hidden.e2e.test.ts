// The Taste profile may name hidden boards only while Hidden is on. Remove those names immediately
// when Hidden turns off, before the next profile response.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice } from './harness.ts';

let browser: Browser;
beforeAll(async () => { browser = await launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

const board = (title: string, id: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', title: `${title} claims`, families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [{ id, n: 1, title: `${title} card` }] }] }] });

describe('the Taste profile and hidden boards', () => {
  it('drops a hidden board from the open profile as soon as hidden things go off', async () => {
    const s = await startSlice();
    const page = { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' };
    for (const [b, c] of [['Hidmark', 'h1'], ['Vismark', 'v1']] as const) {
      const put = s.cli(['boards', 'put', '-', '--id', b.toLowerCase()], JSON.stringify(board(b, c)));
      if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
      // An answer each, so the profile lists both boards.
      const v = await fetch(`${s.url}/api/boards/${b.toLowerCase()}/votes/${c}`, { method: 'PUT', headers: page, body: JSON.stringify({ v: 'agree' }) });
      if (v.status !== 200) throw new Error(`vote: ${v.status}`);
    }
    const r = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: page, body: JSON.stringify({ scope: 'board', boardId: 'hidmark', hidden: true }) });
    if (r.status !== 200) throw new Error(`hide: ${r.status}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const tab = await ctx.newPage();
    try {
      await tab.goto(`${s.url}/taste`);
      await moreItem(tab, /^Show hidden/);
      await tab.locator('[data-slot="hidden-bar"], [aria-pressed="true"][aria-label="More"]').first().waitFor({ timeout: 5000 });
      // Showing hidden things lasts the page's life: the profile opens from its row in the same page, and names both.
      await tab.locator('[data-slot="taste-row"]').getByRole('button').first().click();
      const profile = tab.locator('[data-slot="taste-profile"]');
      await profile.getByText('Vismark', { exact: true }).waitFor({ timeout: 10_000 });
      await profile.getByText('Hidmark', { exact: true }).waitFor({ timeout: 10_000 });
      // The read made without hidden boards lands 3 s late: the hidden board's name must still leave at once.
      await tab.route('**/api/taste-profile', async (rt) => { await new Promise((res) => setTimeout(res, 3000)); await rt.continue(); });
      await tab.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      });
      await expect.poll(() => profile.getByText('Hidmark', { exact: true }).count(), { timeout: 2000 }).toBe(0);
      await profile.getByText('Vismark', { exact: true }).waitFor({ timeout: 10_000 });
      expect(await tab.getByText('Hidmark', { exact: true }).count()).toBe(0);
    } finally {
      await ctx.close();
      await s.close();
    }
  }, 120_000);
});
