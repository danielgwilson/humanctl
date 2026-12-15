// Exercise the Unread tab, filter menu, active filter summary and Needs you count.
// Check that the selected filters survive a reload.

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
  post('k1', { title: 'Key rotation is blocked', blocks: [{ type: 'blocker', text: 'Day 1, need the new key.' }] });
  post('d1', { title: 'Shipped the thing', blocks: [{ type: 'text', text: 'Done.' }] });
  post('d2', { title: 'Second post', blocks: [{ type: 'text', text: 'Also done.' }] });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const line = (page: Page) => page.locator('[data-slot="large-title"]').first();
const rows = (page: Page) => page.locator('[data-slot="post-card"][data-variant="row"]');

describe('the feed filter', () => {
  it('shows the Unread tab, narrows to unread and says so on the title line', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/`);
    await rows(page).first().waitFor();
    const all = await rows(page).count();
    expect(all).toBe(3);
    const tabs = page.locator('[data-slot="segmented-control"][aria-label="Show"]');
    await tabs.waitFor();
    await tabs.getByRole('button', { name: /Unread/ }).click();
    const said = async (): Promise<string> => (await line(page).textContent()) ?? '';
    await expect.poll(said).toContain('unread post');
    expect(await said()).toContain(`Show all ${all}`);
    await ctx.close();
  }, 60_000);

  it('opens the menu, sorts oldest first, and keeps the choice after a reload', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/`);
    await rows(page).first().waitFor();
    const first = async (): Promise<string> => ((await rows(page).first().textContent()) ?? '');
    const newest = await first();
    await page.getByRole('button', { name: 'Filter' }).click();
    await page.getByRole('menuitem', { name: /Sort by/ }).click();
    await page.getByRole('menuitemradio', { name: 'Oldest first' }).click();
    await expect.poll(first).not.toBe(newest);
    await page.reload();
    await rows(page).first().waitFor();
    expect(await first()).not.toBe(newest);
    await page.getByRole('button', { name: /Filter/ }).click();
    await page.getByRole('menuitem', { name: /Sort by/ }).click();
    await page.getByRole('menuitemradio', { name: 'Newest first' }).click();
    await expect.poll(first).toBe(newest);
    await ctx.close();
  }, 60_000);

  it('picks a type, then Clear filters brings everything back', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/`);
    await rows(page).first().waitFor();
    await page.getByRole('button', { name: /Filter/ }).click();
    await page.getByRole('menuitem', { name: /Type/ }).click();
    await page.getByRole('menuitemradio', { name: 'Asks' }).click();
    await page.getByText('No posts match').waitFor();
    await page.getByRole('button', { name: 'Filter, on' }).click();
    await page.getByRole('menuitem', { name: 'Clear filters' }).click();
    await expect.poll(() => rows(page).count()).toBe(3);
    await ctx.close();
  }, 60_000);

  it('finds a CLI question under Asks, including on reload and after answering', async () => {
    // A separate store keeps the other three-row fixtures independent of this question.
    const trial = await startSlice();
    const ctx = await signedIn(browser, trial, 'phone-800');
    try {
      const made = trial.cli(['ask', 'create', '--workspace', '.', '--title', 'Choose an outing', '--prompt', 'Where to?',
        '--option', 'pool|Pool|Go swimming', '--option', 'park|Park|Have a picnic']);
      expect(made.status, made.err).toBe(0);
      const blocker = { title: 'Room unavailable', blocks: [{ type: 'blocker', text: 'Need another room.' }] };
      expect(trial.cli(['post', '-', '--id', 'room', '--workspace', 'e2e'], JSON.stringify(blocker)).status).toBe(0);
      const page = await ctx.newPage();
      await page.goto(trial.url);
      await expect.poll(() => rows(page).count()).toBe(2);
      await page.getByRole('button', { name: 'Filter' }).tap();
      await page.getByRole('menuitem', { name: /Type/ }).tap();
      await page.getByRole('menuitemradio', { name: 'Asks' }).tap();
      await expect.poll(() => rows(page).count()).toBe(1);
      const ask = rows(page).filter({ hasText: 'Choose an outing' });
      await ask.getByRole('button', { name: 'Park', exact: true }).tap();
      await ask.getByText('You chose Park', { exact: true }).waitFor({ timeout: 5000 });
      await page.reload();
      await ask.getByText('You chose Park', { exact: true }).waitFor({ timeout: 5000 });
      expect(await rows(page).count()).toBe(1);
      await page.getByRole('button', { name: 'Filter, on' }).tap();
      await page.getByRole('menuitem', { name: 'Clear filters' }).tap();
      await expect.poll(() => rows(page).count()).toBe(2);
    } finally {
      await ctx.close();
      await trial.close();
    }
  }, 60_000);
});
