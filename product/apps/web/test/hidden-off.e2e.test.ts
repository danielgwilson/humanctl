// Turning Hidden off immediately clears locked card content and removes hidden posts from the
// Needs you count. Keep unsent replies for the next Show. The first response after Show creates
// no arrivals. Leaving a board turns Hidden off.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }, { id: 'c2', n: 2, title: 'A pasta maker' }] }] }] };

async function hide(body: Record<string, unknown>): Promise<void> {
  const r = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status !== 200) throw new Error(`hide: ${r.status} ${await r.text()}`);
}

function post(id: string, doc: Record<string, unknown>): void {
  const r = s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify(doc));
  if (r.status !== 0) throw new Error(`post ${id}: ${r.err}`);
}

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (let i = 1; i <= 8; i += 1) post(`f${i}`, { title: `Filler post ${i}`, blocks: [{ type: 'text', text: 'A paragraph long enough to take a few lines on the phone, so the feed is taller than the screen.' }] });
  post('v1', { title: 'Review the cache change', blocks: [{ type: 'review', text: 'Read the diff before I merge.' }] });
  post('h1', { title: 'Review the salary bands', blocks: [{ type: 'review', text: 'Private.' }] });
  post('h2', { title: 'Dinner on Friday', blocks: [{ type: 'text', text: 'Private.' }] });
  await hide({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'e2e', id: 'h1' });
  await hide({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'e2e', id: 'h2' });
  const put = s.cli(['boards', 'put', '-', '--id', 'gift'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  await hide({ scope: 'board', boardId: 'gift', hidden: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** Another app takes the focus: hidden things go off (lib/hidden.ts). */
async function away(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.hasFocus = () => false;
    window.dispatchEvent(new Event('blur'));
  });
  await page.waitForTimeout(50);
  await page.evaluate(() => { document.hasFocus = Document.prototype.hasFocus; });
}

describe('hidden things going off and on', () => {
  it('suppresses the empty state when all boards are hidden and counts them only while shown', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    // Check the Taste badge separately from the Needs you badge on Feed.
    const badge = page.locator('[data-slot="tab-bar"] button', { hasText: 'Taste' }).locator('.tab-badge');
    // A hidden board still prevents the empty state.
    await page.waitForTimeout(1500);
    expect(await page.getByText('No boards yet').count()).toBe(0);
    expect(await badge.count()).toBe(0);
    // Once visible, the unstarted board counts toward the badge.
    await moreItem(page, /^Show hidden/);
    await expect.poll(async () => (await badge.count()) ? badge.first().innerText() : '', { timeout: 5000 }).toBe('1');
    await ctx.close();
  }, 60_000);

  it('drops the hidden posts from the need count in the render that turns hidden things off', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('button', { name: 'More', exact: true }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1000);
    await moreItem(page, /^Show hidden/);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Needs you/ }).waitFor({ timeout: 5000 });
    expect(await page.getByRole('menuitem', { name: /^Needs you/ }).textContent()).toContain('2');
    // The row turns them off and draws at once; the read that follows is held back 4 s, so a count that drops now
    // dropped in the render, not when a read landed.
    await page.route((u) => u.pathname === '/api/feed', async (r) => { await new Promise((ok) => setTimeout(ok, 4000)); await r.continue(); });
    await page.getByRole('menuitem', { name: /^Hide again/ }).click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect.poll(async () => (await page.getByRole('menuitem', { name: /^Needs you/ }).textContent()) ?? '', { timeout: 2000 }).toMatch(/1$/);
    await ctx.close();
  }, 60_000);

  it('holds no hidden post behind the pill when hidden things come on further down the feed', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Filler post 8' }).waitFor({ timeout: 10_000 });
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    // The "..." button sits with the large title, scrolled off; a tap through Playwright would scroll back to it first.
    await page.evaluate(() => document.querySelector<HTMLElement>('button[aria-label="More"]')?.click());
    await page.getByRole('menuitem', { name: /^Show hidden/ }).click();
    await page.locator('[data-slot="hidden-bar"]').waitFor({ state: 'attached', timeout: 5000 });
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
    expect(await page.getByRole('button', { name: /new posts?$/ }).count()).toBe(0);
    expect(await page.getByRole('heading', { name: 'Dinner on Friday' }).count()).toBe(1);
    await ctx.close();
  }, 60_000);

  it('keeps an unsent reply on a hidden post when hidden things go off, for Show to bring back', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/i/agent-box/e2e/h2`);
    await page.getByText('This post is hidden').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Show$/ }).first().click();
    const field = page.getByPlaceholder(/^Reply to /);
    await field.click({ timeout: 10_000 });
    await page.keyboard.type('half a thought');
    await away(page);
    await page.getByText('This post is hidden').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /^Show$/ }).first().click();
    await field.waitFor({ timeout: 10_000 });
    expect(await field.inputValue()).toBe('half a thought');
    await ctx.close();
  }, 60_000);

  it('a board locked by hidden things going off shows none of its card, and I does not open its details', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/gift`);
    await page.getByText('This board is hidden').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Show$/ }).first().click();
    // The panel beside the card is open by default on a laptop, with the card's words, its comment bar and the count.
    await page.getByPlaceholder('Comment on this card').first().waitFor({ timeout: 10_000 });
    await page.getByText('0 / 2').waitFor();
    await away(page);
    await page.getByText('This board is hidden').waitFor({ timeout: 5000 });
    const leaks = async (): Promise<Record<string, number>> => ({
      note: await page.getByPlaceholder('Comment on this card').count(),
      card: await page.getByText('A record player').count(),
      count: await page.getByText('0 / 2').count(),
    });
    expect(await leaks()).toEqual({ note: 0, card: 0, count: 0 });
    await page.keyboard.press('i');
    await page.waitForTimeout(300);
    expect(await leaks()).toEqual({ note: 0, card: 0, count: 0 });
    await ctx.close();
  }, 60_000);

  it('turns Hidden off when leaving a hidden board', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/gift`);
    await page.getByText('This board is hidden').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Show$/ }).first().click();
    await page.getByPlaceholder('Comment on this card').first().waitFor({ timeout: 10_000 });
    await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: /^Feed/ }).click();
    await page.getByRole('heading', { name: 'Review the cache change' }).waitFor({ timeout: 10_000 });
    const shown = async (): Promise<Record<string, number>> => ({
      bar: await page.locator('[data-slot="hidden-bar"]').count(),
      post: await page.getByText('Dinner on Friday').count(),
      salary: await page.getByText('Review the salary bands').count(),
    });
    expect(await shown()).toEqual({ bar: 0, post: 0, salary: 0 });
    await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: /^Taste/ }).click();
    await page.getByRole('heading', { name: 'Taste', exact: true }).first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(300);
    expect(await page.getByText('Gift ideas').count()).toBe(0);
    await ctx.close();
  }, 60_000);
});
