// Verify the All, Unfinished and Done counts, status filtering and saved selection after a reload.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const [id, title] of [['st-open-a', 'Open alpha'], ['st-open-b', 'Open beta'], ['st-done', 'Finished gamma']] as const) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(title)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  const r = await fetch(`${s.url}/api/boards/st-done/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'agree' }) });
  if (r.status !== 200) throw new Error(`vote: ${r.status}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('the Taste status tabs', () => {
  it('counts unfinished and done boards, narrows the list, and keeps the tab after a reload', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    const rows = page.locator('[data-slot="board-list"] .board-list-row');
    await rows.first().waitFor();
    expect(await rows.count()).toBe(3);
    const tabs = page.locator('[data-slot="segmented-control"][aria-label="Show boards"]');
    expect(((await tabs.getByRole('button', { name: /Unfinished/ }).textContent()) ?? '').replace(/\s/g, '')).toContain('2');
    expect(((await tabs.getByRole('button', { name: /Done/ }).textContent()) ?? '').replace(/\s/g, '')).toContain('1');
    await tabs.getByRole('button', { name: /Unfinished/ }).click();
    await expect.poll(() => rows.count()).toBe(2);
    await page.reload();
    await rows.first().waitFor();
    expect(await rows.count()).toBe(2);
    await page.locator('[data-slot="segmented-control"][aria-label="Show boards"]').getByRole('button', { name: /Done/ }).click();
    await expect.poll(() => rows.count()).toBe(1);
    expect(await rows.first().textContent()).toContain('Finished gamma');
    await ctx.close();
  }, 60_000);
});
