// Group all boards by date by default. Grouping by status collapses completed boards into "Done (n)".
// The Filter sheet narrows by status, project, machine and agent, with counts for each value.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const spec = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'F', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const v = JSON.parse(s.cli(['version']).out) as { version: string; wire: number };
  const put = async (id: string, repo: string, agent: string): Promise<void> => {
    const r = await fetch(`${s.url}/api/boards/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${s.token}`, connection: 'close', 'content-type': 'application/json', 'x-humanctl-client': `cli/${v.version} wire/${v.wire}` }, body: JSON.stringify({ spec: spec(`Board ${id}`), origin: { repo, agent } }) });
    if (r.status !== 200) throw new Error(`put ${id}: ${r.status} ${await r.text()}`);
  };
  const vote = async (id: string, card: string): Promise<void> => {
    const r = await fetch(`${s.url}/api/boards/${id}/votes/${card}`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'agree' }) });
    if (r.status !== 200) throw new Error(`vote: ${r.status}`);
  };
  await put('a-new', 'alpha', 'claude');
  await put('b-mid', 'alpha', 'codex');
  await put('c-done', 'beta', 'claude');
  await vote('b-mid', 'c1');
  await vote('c-done', 'c1');
  await vote('c-done', 'c2');
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const rows = (page: Page) => page.locator('[data-slot="board-list"] .board-list-row');

describe('the Taste status groups and Filter sheet', () => {
  it('keeps every board by date by default, groups by status with Done collapsed, and filters from the sheet', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await rows(page).first().waitFor();
    expect(await rows(page).count()).toBe(3);
    expect(await page.locator('.board-list-label').allTextContents()).toEqual(['Today']);

    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menu', { name: 'More' }).getByRole('menuitem', { name: /^Group by/ }).click();
    await page.getByRole('menuitemradio', { name: 'Status' }).click();
    await expect.poll(() => page.locator('.board-list-label').allTextContents()).toEqual(['To vote (1)', 'In progress (1)']);
    // Two boards and the one Done row.
    expect(await rows(page).count()).toBe(3);
    const done = page.getByRole('button', { name: /^Done \(1\)/ });
    expect(await done.getAttribute('aria-expanded')).toBe('false');
    await done.click();
    await expect.poll(() => rows(page).count()).toBe(4);

    await page.getByRole('button', { name: /^Filter/ }).click();
    const sheet = page.locator('[data-slot="sheet"]');
    await sheet.waitFor();
    const section = (name: string) => sheet.getByRole('region', { name });
    expect(((await section('Project').textContent()) ?? '').replace(/\s/g, '')).toContain('alpha2');
    await section('Agent').getByRole('button', { name: /^codex/ }).click();
    expect(await sheet.getByText('1 of 3 boards').count()).toBe(1);
    // The other values now count under the codex pick: one alpha board, and beta has none, so it is not listed.
    const project = ((await section('Project').textContent()) ?? '').replace(/\s/g, '');
    expect(project).toContain('alpha1');
    expect(project).not.toContain('beta');
    await sheet.getByRole('button', { name: 'Clear filters' }).click();
    expect(await sheet.getByText('3 of 3 boards').count()).toBe(1);
    expect(await sheet.getByRole('button', { name: 'Clear filters' }).count()).toBe(0);
    await ctx.close();
  }, 60_000);
});
