// Archiving removes a board from Taste lists and counts. Searching by title or tag still finds
// the archived row. Details supports restoring the board and editing its tags and project.
// Keep tags and project text out of list rows.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const [id, title] of [['mk-a', 'Open alpha'], ['mk-b', 'Open beta'], ['mk-c', 'Finished gamma']] as const) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(title)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  const r = await fetch(`${s.url}/api/boards/mk-c/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'agree' }) });
  if (r.status !== 200) throw new Error(`vote: ${r.status}`);
  for (const args of [['archive', 'mk-b'], ['tag', 'mk-b', '#hero'], ['project', 'mk-a', 'Brand']]) {
    const m = s.cli(['boards', ...args]);
    if (m.status !== 0) throw new Error(`boards ${args[0]}: ${m.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const titles = (page: Page): Promise<string[]> => page.locator('[data-slot="board-list"] .board-list-title').allTextContents();

describe('board marks on the page', () => {
  it('leaves an archived board out of the list and the counts, finds it by search, and keeps tags and project off the rows', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').waitFor({ timeout: 10_000 });
    expect((await titles(page)).sort()).toEqual(['Finished gamma', 'Open alpha']);
    const tabs = page.locator('[data-slot="segmented-control"][aria-label="Show boards"]');
    expect(((await tabs.getByRole('button', { name: /Unfinished/ }).textContent()) ?? '').replace(/\s/g, '')).toContain('1');
    // The archived board is in no count: Done holds the one finished board.
    expect(((await tabs.getByRole('button', { name: /Done/ }).textContent()) ?? '').replace(/\s/g, '')).toContain('1');
    const rowText = (await page.locator('[data-slot="board-list"]').textContent()) ?? '';
    expect(rowText).not.toContain('Brand');
    expect(rowText).not.toContain('hero');
    await page.getByRole('button', { name: 'Search boards' }).click();
    const field = page.getByRole('searchbox', { name: 'Search boards' }).or(page.getByRole('textbox', { name: 'Search boards' }));
    await field.fill('#hero');
    await page.waitForTimeout(200);
    expect(await titles(page)).toEqual(['Open beta']);
    expect(((await page.locator('[data-slot="board-list"]').textContent()) ?? '')).toContain('Archived');
    await field.fill('brand');
    await page.waitForTimeout(200);
    expect(await titles(page)).toEqual(['Open alpha']);
    await ctx.close();
  }, 60_000);

  it('opens an archived board from search, restores it in Settings, and edits tags and project', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/mk-b`);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const tags = page.getByRole('textbox', { name: 'Tags' });
    await tags.waitFor();
    expect(await tags.inputValue()).toBe('#hero');
    await tags.fill('#hero Icons');
    await page.getByRole('textbox', { name: 'Project' }).fill('Brand book');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(async () => JSON.parse(s.cli(['boards', 'list', '--archived']).out).boards[0]?.tags).toEqual(['hero', 'icons']);
    expect(JSON.parse(s.cli(['boards', 'list', '--archived']).out).boards[0]).toMatchObject({ project: 'Brand book', projectSet: 'Brand book', archived: true });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Restore board' }).click();
    await expect.poll(async () => JSON.parse(s.cli(['boards', 'list']).out).boards.length).toBe(3);
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').waitFor({ timeout: 10_000 });
    expect((await titles(page)).sort()).toEqual(['Finished gamma', 'Open alpha', 'Open beta']);
    await ctx.close();
  }, 60_000);
});

describe('the palette', () => {
  it('offers an archived board only for typed words', async () => {
    // The test before restored it.
    expect(s.cli(['boards', 'archive', 'mk-b']).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').waitFor({ timeout: 10_000 });
    await page.keyboard.press('Control+k');
    const palette = page.locator('[data-slot="palette"]');
    await palette.waitFor({ timeout: 5000 });
    // The Boards group only: a board's feed card in Posts is the feed's, not a Taste list.
    const boardsGroup = (((await palette.textContent()) ?? '').split('Boards')[1] ?? '').split('Posts')[0] ?? '';
    expect(boardsGroup).toContain('Open alpha');
    expect(boardsGroup).not.toContain('Open beta');
    await page.keyboard.type('beta');
    await page.waitForTimeout(300);
    expect((((await palette.textContent()) ?? '').split('Boards')[1] ?? '').split('Posts')[0]).toContain('Open beta');
    await ctx.close();
  }, 60_000);
});
