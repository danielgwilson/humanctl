// Taste initially groups boards by creation day, newest first. Keep grouping and sort choices on this
// device. Expand project rows in place. Use the same session names as the Sessions screen.

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;
let put: (id: string, title: string, repo: string, session?: string) => Promise<void>;

const spec = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'F', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  const v = JSON.parse(s.cli(['version']).out) as { version: string; wire: number };
  put = async (id: string, title: string, repo: string, session?: string): Promise<void> => {
    const r = await fetch(`${s.url}/api/boards/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${s.token}`, connection: 'close', 'content-type': 'application/json', 'x-humanctl-client': `cli/${v.version} wire/${v.wire}` }, body: JSON.stringify({ spec: spec(title), origin: { repo, ...(session ? { session } : {}) } }) });
    if (r.status !== 200) throw new Error(`put ${id}: ${r.status} ${await r.text()}`);
  };
  await put('r1', 'Roadmap: Q1 bets', 'roadmap-taste');
  await put('t1', 'Tidepool icons', 'tidepool');
  await put('r2', 'Roadmap: what to cut', 'roadmap-taste');
  // Give the first Roadmap board a vote so it sorts first by Last vote.
  const vote = await fetch(`${s.url}/api/boards/r1/votes/c1`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ v: 'agree' }) });
  if (vote.status !== 200) throw new Error(`vote: ${vote.status}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const labels = (page: Page): Promise<string[]> => page.locator('.board-list-label').allTextContents();
const titles = (page: Page): Promise<string[]> => page.locator('[data-slot="board-list"] .board-list-title').allTextContents();
async function choose(page: Page, row: 'Group by' | 'Order', choice: string): Promise<void> {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const menu = page.getByRole('menu', { name: 'More' });
  await menu.getByRole('menuitem', { name: new RegExp(`^${row}`) }).click();
  await menu.getByRole('menuitemradio', { name: choice }).click();
  await page.waitForTimeout(300);
}

describe('grouping the Taste tab', () => {
  it('groups by the day made by default, and by project from the pull-down, kept across a reload', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').first().waitFor({ timeout: 10_000 });
    expect(await labels(page)).toEqual(['Today']);
    expect(await titles(page)).toEqual(['Roadmap: what to cut', 'Tidepool icons', 'Roadmap: Q1 bets']);

    await choose(page, 'Group by', 'Project');
    expect(await titles(page)).toEqual(['roadmap-taste', 'tidepool']);
    const roadmap = page.getByRole('button', { name: /^roadmap-taste/ });
    expect(await roadmap.getAttribute('aria-expanded')).toBe('false');
    await roadmap.click();
    expect(await roadmap.getAttribute('aria-expanded')).toBe('true');
    expect(await titles(page)).toEqual(['roadmap-taste', 'Roadmap: what to cut', 'Roadmap: Q1 bets', 'tidepool']);

    // The choice stays on this device.
    await page.reload();
    await page.getByRole('button', { name: /^roadmap-taste/ }).waitFor({ timeout: 10_000 });
    expect(await page.evaluate(() => localStorage.getItem('humanctl:taste-group'))).toBe('project');

    // Ordered by Last vote, the answered Roadmap board comes first in its project.
    await choose(page, 'Order', 'Last vote');
    await page.getByRole('button', { name: /^roadmap-taste/ }).click();
    expect((await titles(page)).slice(0, 3)).toEqual(['roadmap-taste', 'Roadmap: Q1 bets', 'Roadmap: what to cut']);
    await ctx.close();
  }, 60_000);

  it('opens the matching Roadmap project when searching for "roadmap" in project groups', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').first().waitFor({ timeout: 10_000 });
    if ((await page.evaluate(() => localStorage.getItem('humanctl:taste-group'))) !== 'project') await choose(page, 'Group by', 'Project');
    await page.getByRole('button', { name: 'Search boards' }).click();
    await page.getByRole('searchbox', { name: 'Search boards' }).or(page.getByRole('textbox', { name: 'Search boards' })).fill('roadmap');
    await page.waitForTimeout(300);
    // A new browser keeps no choice: ordered by Newest board, the newer Roadmap board first.
    expect(await titles(page)).toEqual(['roadmap-taste', 'Roadmap: what to cut', 'Roadmap: Q1 bets']);
    expect(await page.getByRole('button', { name: /^roadmap-taste/ }).getAttribute('aria-expanded')).toBe('true');
    await ctx.close();
  }, 60_000);

  it("groups by session: a session the machine's digest lists by its title, another by its id, and No session last", async () => {
    await put('s1', 'Grid tiles', 'taste', 'cc-session-1');
    await put('s2', 'Cover row', 'taste', 'cc-session-1');
    await put('s3', 'Keys poll', 'taste', '0b9f6e2c-41a7-4c1e-9d2a-77f0c1e4a9b3');
    const digest = await fetch(`${s.url}/api/machines/agent-box/digest`, { method: 'PUT', headers: { authorization: `Bearer ${s.token}`, connection: 'close', 'content-type': 'application/json', 'x-humanctl-client': 'cli/0 wire/1' }, body: JSON.stringify({ sessions: [{ harness: 'claude', id: 'cc-session-1', title: 'Taste grid follow-ups', state: 'idle', lastActiveMs: Date.now() }], titles: true }) });
    if (digest.status !== 200) throw new Error(`digest: ${digest.status} ${await digest.text()}`);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste`);
    await page.locator('[data-slot="board-list"]').first().waitFor({ timeout: 10_000 });
    await choose(page, 'Group by', 'Session');
    // Put the latest session first (s3) and the three boards without sessions last.
    await page.getByText('Session 0b9f6e2c').first().waitFor({ timeout: 5000 });
    expect(await labels(page)).toEqual(['Session 0b9f6e2c', 'Taste grid follow-ups', 'No session']);
    expect(await titles(page)).toEqual(['Keys poll', 'Cover row', 'Grid tiles', 'Roadmap: what to cut', 'Tidepool icons', 'Roadmap: Q1 bets']);
    expect(await page.evaluate(() => localStorage.getItem('humanctl:taste-group'))).toBe('session');
    // The grid keeps the same sections.
    await moreItem(page, 'Show as a grid');
    await page.locator('[data-slot="board-tiles"]').first().waitFor({ timeout: 5000 });
    expect(await page.locator('.board-tiles-label').allTextContents()).toEqual(['Session 0b9f6e2c', 'Taste grid follow-ups', 'No session']);
    await ctx.close();
  }, 60_000);
});
