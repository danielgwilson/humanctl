// Right-click and Shift+F10 open the app menu on posts, replies and board cards. Preserve the
// browser menu in text fields and suppress it on app controls.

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
  post('d1', { title: 'Shipped the thing', blocks: [{ type: 'text', text: 'Done.' }] });
  const put = s.cli(['boards', 'put', '-', '--id', 'cm-board'], JSON.stringify({ meta: { title: 'Claims', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it this week' }, { id: 'c2', n: 2, title: 'Wait a day' }] }] }] }));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  post('d2', { title: 'Another note', blocks: [{ type: 'text', text: 'Also done.' }] });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const menu = (page: Page) => page.locator('[data-slot="context-menu"]');
const items = async (page: Page): Promise<string[]> => (await menu(page).locator('[role="menuitem"]').allTextContents()).map((t) => t.replace(/[UECSZ←→↑↓]$/, '').trim());

describe('the context menu', () => {
  it('opens on a feed row with its actions, and Archive takes the row off the feed', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/`);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]', { hasText: 'Shipped the thing' });
    await row.click({ button: 'right', position: { x: 40, y: 20 } });
    await menu(page).waitFor();
    expect(await items(page)).toEqual(['Mark read', 'Archive', 'Copy as markdown', 'Select']);
    // Mark read runs the swipe's code path: the same row now offers Mark unread.
    await menu(page).getByText('Mark read').click();
    await menu(page).waitFor({ state: 'detached' });
    await row.click({ button: 'right', position: { x: 40, y: 20 } });
    await menu(page).waitFor();
    expect(await items(page)).toEqual(['Mark unread', 'Archive', 'Copy as markdown', 'Select']);
    await page.keyboard.press('Escape');
    await menu(page).waitFor({ state: 'detached' });
    // Shift+F10 on the focused row opens it too.
    await row.focus();
    await page.keyboard.press('Shift+F10');
    await menu(page).waitFor();
    await menu(page).getByText('Archive').click();
    await expect.poll(() => page.locator('[data-slot="post-card"][data-variant="row"]', { hasText: 'Shipped the thing' }).count()).toBe(0);
    await ctx.close();
  }, 60_000);

  it('opens on a reply with Copy text, and shows no browser menu on app chrome', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    const r = await fetch(`${s.url}/api/posts/agent-box/e2e/d2/replies`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ text: 'A reply to copy' }) });
    expect(r.status).toBeLessThan(300);
    await page.goto(`${s.url}/`);
    await page.getByText('Another note').first().click();
    const reply = page.locator('[data-slot="reply-thread"]').getByText('A reply to copy');
    await reply.click({ button: 'right' });
    await menu(page).waitFor();
    expect(await items(page)).toEqual(['Copy text']);
    await page.keyboard.press('Escape');
    // The large title is chrome: its contextmenu is cancelled, so the browser draws nothing. A field keeps it.
    const prevented = await page.evaluate(() => {
      const fire = (el: Element): boolean => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      return { chrome: fire(document.querySelector('[data-slot="tab-bar"]')!), field: fire(document.querySelector('textarea, input')!) };
    });
    expect(prevented).toEqual({ chrome: true, field: false });
    await ctx.close();
  }, 60_000);

  it('opens on the board card with its answers, and an answer moves to the next card', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/cm-board`);
    const card = page.locator('[data-slot="board-card"]').first();
    await card.waitFor();
    await card.click({ button: 'right' });
    await menu(page).waitFor();
    const names = await items(page);
    expect(names.length).toBeGreaterThanOrEqual(3);
    expect(names).toContain('Skip');
    await menu(page).getByText('Agree', { exact: true }).click();
    await expect.poll(async () => (await page.locator('[data-slot="nav-bar"]').textContent()) ?? '').toContain('1 / 2');
    await ctx.close();
  }, 60_000);
});

describe('the feed hairline', () => {
  it('draws between rows that sit in their menu boxes', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/`);
    const rows = page.locator('[data-slot="post-card"][data-variant="row"]');
    await rows.nth(1).waitFor();
    const line = await rows.nth(1).evaluate((el) => getComputedStyle(el, '::before').content);
    const first = await rows.nth(0).evaluate((el) => getComputedStyle(el, '::before').content);
    expect(line).toBe('""');
    expect(first).not.toBe('""');
    await ctx.close();
  }, 60_000);
});
