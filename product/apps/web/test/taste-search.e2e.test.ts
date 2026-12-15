// Taste reuses the feed search control with an independent query. On phones, the search button
// expands into a field and the tab bar collapses. At 900 px and up the field sits under the rail.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string, card = 'One') => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'F', judge: 'agree', items: [{ id: 'c1', n: 1, title: card }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const [id, title] of [['r1', 'Roadmap: Q1 bets'], ['r2', 'Roadmap: what to cut'], ['g1', 'Gift ideas']] as const) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(title, id === 'g1' ? 'Scarf in dark green' : 'One')));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const titles = (page: Page): Promise<string[]> =>
  page.locator('[data-slot="board-list"] .board-list-title').allTextContents();

describe('search on Taste', () => {
  it('finds a card and names its board', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').waitFor({ timeout: 10_000 });
    const field = page.getByRole('searchbox', { name: 'Search boards' }).or(page.getByRole('textbox', { name: 'Search boards' }));
    await field.fill('scarf');
    const hit = page.locator('[data-slot="board-list"] .board-list-row', { hasText: 'Scarf in dark green' });
    await hit.waitFor({ timeout: 5000 });
    expect(await hit.locator('.board-list-facts').innerText()).toContain('On Gift ideas');
    expect(await hit.locator('.board-list-bar').count()).toBe(0);
    await hit.click();
    await page.waitForURL(/\/taste\/g1/, { timeout: 5000 });
    await ctx.close();
  }, 60_000);

  it('on a phone: the round button opens it, its words narrow the boards, the tab bar draws back and ends it', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').waitFor({ timeout: 10_000 });
    expect((await titles(page)).length).toBe(3);
    await page.getByRole('button', { name: 'Search boards' }).click();
    const field = page.getByRole('searchbox', { name: 'Search boards' }).or(page.getByRole('textbox', { name: 'Search boards' }));
    await field.fill('roadmap');
    await page.waitForTimeout(200);
    expect((await titles(page)).sort()).toEqual(['Roadmap: Q1 bets', 'Roadmap: what to cut']);
    // The feed keeps its own words: none.
    expect(await page.evaluate(() => document.querySelectorAll('[aria-label="Search the feed"]').length)).toBe(0);
    await field.fill('nothing like it');
    await page.getByText('No boards match').waitFor({ timeout: 5000 });
    // The tab bar is one round button now; a tap ends the search and the list comes back.
    await field.blur();
    await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button').first().click();
    await page.waitForTimeout(300);
    expect((await titles(page)).length).toBe(3);
    await ctx.close();
  }, 60_000);

  it('on a laptop: the field is under the rail on Taste, and Escape clears then ends it', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').waitFor({ timeout: 10_000 });
    const field = page.getByRole('searchbox', { name: 'Search boards' }).or(page.getByRole('textbox', { name: 'Search boards' }));
    await field.waitFor({ timeout: 5000 });
    await field.fill('gift');
    await page.waitForTimeout(200);
    expect(await titles(page)).toEqual(['Gift ideas']);
    await field.press('Escape');
    await page.waitForTimeout(200);
    expect((await titles(page)).length).toBe(3);
    await ctx.close();
  }, 60_000);
});
