// Keep the Needs you count on the Feed tab while another screen is open. Answering, closing
// or snoozing a post removes it from the count.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

function post(id: string, doc: Record<string, unknown>): void {
  const r = s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify(doc));
  if (r.status !== 0) throw new Error(`post ${id}: ${r.err}`);
}

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  post('b1', { title: 'Integration is broken', blocks: [{ type: 'review', text: 'Day 4, still broken.' }] });
  post('k1', { title: 'Key rotation is blocked', blocks: [{ type: 'blocker', text: 'Day 1, need the new key.' }] });
  post('d1', { title: 'Shipped the thing', blocks: [{ type: 'text', text: 'Done.' }] });
}, 60_000);

const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }] }] }] };

const feedTab = (page: Page) => page.locator('[data-slot="tab-bar"] button', { hasText: 'Feed' });

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('the needs-you count off the feed', () => {
  it('shows on the Feed tab in Taste, and not on the feed list', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    const feedTab = page.locator('[data-slot="tab-bar"] button', { hasText: 'Feed' });
    await expect.poll(async () => (await feedTab.textContent()) ?? '').toContain('2');
    await page.goto(`${s.url}/`);
    await page.locator('[data-slot="large-title"]').first().waitFor();
    await expect.poll(async () => (await page.locator('[data-slot="tab-bar"] button', { hasText: 'Feed' }).textContent()) ?? '').not.toContain('2');
    await ctx.close();
  }, 60_000);

  it('keeps counting a blocked post that is opened, and a later update through the server', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/`);
    await page.getByText('Key rotation is blocked').first().click();
    // Past the 3 s a review post would be marked seen in.
    await page.waitForTimeout(3500);
    const r = await fetch(`${s.url}/api/feed`, { headers: s.api });
    expect((await r.json() as { needsYou: number }).needsYou).toBe(2);
    // The person marks it seen on purpose; the agent's update then counts it again.
    const mark = await fetch(`${s.url}/api/posts/agent-box/e2e/k1/seen`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ on: true }) });
    expect(mark.status).toBe(200);
    const need = async (): Promise<number> => ((await (await fetch(`${s.url}/api/feed`, { headers: s.api })).json()) as { needsYou: number }).needsYou;
    expect(await need()).toBe(1);
    post('k1', { title: 'Key rotation is blocked', blocks: [{ type: 'blocker', text: 'Day 2, still need the new key.' }] });
    expect(await need()).toBe(2);
    await ctx.close();
  }, 60_000);

  it('drops the count while the post is snoozed', async () => {
    const until = new Date(Date.now() + 3 * 3_600_000).toISOString();
    const snooze = await fetch(`${s.url}/api/posts/agent-box/e2e/k1/marks`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ mark: 'snoozed', on: true, until }) });
    expect(snooze.status).toBe(200);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await expect.poll(async () => (await feedTab(page).textContent()) ?? '').toContain('1');
    expect(await feedTab(page).textContent()).not.toContain('2');
    await ctx.close();
  }, 60_000);

  it('shows on the Feed tab of a board screen', async () => {
    const put = s.cli(['boards', 'put', '-', '--id', 'gift'], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/gift`);
    await expect.poll(async () => (await feedTab(page).textContent()) ?? '').toContain('1');
    await ctx.close();
  }, 60_000);
});
