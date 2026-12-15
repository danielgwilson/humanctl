// Send can finish after a new copy of the thread is already on screen.
import type { Browser, Route } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { launch, moreItem, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice({ owner: { name: 'Taylor', voter: 'taylor' } });
  browser = await launch();
  expect(s.cli(['post', 'Current report', '--workspace', 'reports', '--id', 'current']).status).toBe(0);
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

it.each(['Feed', 'Archived'])('a late confirmation keeps every reply once in %s', async (place) => {
  const archived = place === 'Archived';
  const id = 'chart-' + place.toLowerCase();
  const title = 'Report in ' + place;
  const doc = { title, blocks: [{ type: 'review', text: 'Check the range.' }] };
  expect(s.cli(['post', '-', '--id', id, '--workspace', 'reports'], JSON.stringify(doc)).status).toBe(0);
  const post = `${s.url}/api/posts/agent-box/reports/${id}`;
  const save = async (path: string, body: object): Promise<void> => {
    const res = await fetch(post + path, {
      method: 'POST', headers: { ...s.api, 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify(body),
    });
    expect(res.status).toBe(200);
  };
  const first = 'Keep the chart.';
  const next = 'Use daily totals.';
  // Two deliberate sends of the same words are distinct replies.
  if (archived) await save('/archive', { on: true });
  else await save('/replies', { text: first });

  const ctx = await signedIn(browser, s, 'laptop-797');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/api/stream', (r) => r.abort());
    let release!: (r: Route) => void;
    const sending = new Promise<Route>((resolve) => { release = resolve; });
    await page.route(post + '/replies', release, { times: 1 });
    await page.goto(s.url);
    const current = page.getByRole('heading', { name: 'Current report', exact: true });
    const row = page.getByRole('heading', { name: title, exact: true });
    const open = async (): Promise<void> => {
      await current.waitFor();
      if (archived) await page.getByRole('button', { name: 'Archived', exact: true }).click();
      await row.first().click();
    };
    await open();
    const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    const field = screen.getByPlaceholder(/^Reply to /);
    const send = screen.getByRole('button', { name: 'Send reply' });
    const confirmed = screen.locator('[data-slot="reply-thread"] .reply-bubble:not(.is-pending)');
    await field.fill(first);
    await send.click();
    const route = await sending;
    // Both writes reach the server. Hold only the first response to this page.
    const receipt = await route.fetch();
    expect(receipt.status()).toBe(200);
    await save('/replies', { text: next });
    if (archived) {
      await field.blur();
      await page.keyboard.press('Escape');
      await screen.waitFor({ state: 'hidden' });
      await row.first().waitFor();
      await page.keyboard.press('Escape');
      await current.waitFor();
    }
    const refresh = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/feed' && !new URL(r.url()).searchParams.has('archived'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await refresh).status()).toBe(200);
    if (archived) await open();
    const expected = archived ? [first, next] : [first, first, next];
    await expect.poll(() => confirmed.allTextContents()).toEqual(expected);
    await field.fill('Add labels.');
    expect(await send.isDisabled()).toBe(true);
    await route.fulfill({ response: receipt });
    await expect.poll(() => send.isEnabled()).toBe(true);
    expect(await field.inputValue()).toBe('Add labels.');
    expect(await confirmed.allTextContents()).toEqual(expected);
  } finally {
    await ctx.close();
  }
});

it('a reply to a newer post stays off the older copy in Archived', async () => {
  const post = s.url + '/api/posts/agent-box/reports/meeting';
  const plan = (day: string) => {
    const doc = { title: 'Meet on ' + day + '?', blocks: [{ type: 'text', text: 'In the morning.' }] };
    expect(s.cli(['post', '-', '--id', 'meeting', '--workspace', 'reports'], JSON.stringify(doc)).status).toBe(0);
  };
  const archive = async (on: boolean): Promise<void> => {
    const r = await fetch(post + '/archive', {
      method: 'POST', headers: { ...s.api, 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify({ on }),
    });
    expect(r.status).toBe(200);
  };
  plan('Friday');
  await archive(true);
  const ctx = await signedIn(browser, s, 'laptop-797');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/api/stream', (r) => r.abort());
    const archived = (u: URL) => u.pathname === '/api/feed' && u.searchParams.has('archived');
    const refresh = async (): Promise<void> => {
      const loaded = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/feed' && !archived(new URL(r.url())));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await loaded).status()).toBe(200);
    };
    const heading = (name: string) => page.getByRole('heading', { name, exact: true }).first();
    const current = heading('Current report');
    const way = page.getByRole('button', { name: 'Archived', exact: true });
    await page.goto(s.url);
    await current.waitFor();
    await way.click();
    await heading('Meet on Friday?').waitFor();
    await page.keyboard.press('Escape');
    await current.waitFor();

    // A second client brings the post back and revises it. Answer on the current copy.
    await archive(false);
    plan('Monday');
    await refresh();
    await heading('Meet on Monday?').click();
    const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    const field = screen.getByPlaceholder(/^Reply to /);
    await field.fill('Yes, use that day.');
    await screen.getByRole('button', { name: 'Send reply' }).click();
    await screen.locator('p.reply-bubble:not(.is-pending)').filter({ hasText: 'Yes, use that day.' }).waitFor();
    await field.blur();
    await page.keyboard.press('Escape');
    await screen.waitFor({ state: 'hidden' });
    await current.waitFor();

    // File it again. Offline, the old archived copy must not reappear with Monday's reply.
    await archive(true);
    await refresh();
    await heading('Meet on Monday?').waitFor({ state: 'hidden' });
    await page.route(archived, (r) => r.abort());
    const failed = page.waitForEvent('requestfailed', (req) => archived(new URL(req.url())));
    await way.click();
    await failed;
    await current.waitFor({ state: 'hidden' });
    expect(await heading('Meet on Friday?').count()).toBe(0);
  } finally {
    await ctx.close();
  }
});

it.each(['visible', 'unhide before Send', 'unhide during Send'])('keeps the question and reply together when a review returns to Archived (%s)', async (visibility) => {
  const id = 'schedule-' + visibility.toLowerCase().replaceAll(' ', '-');
  const hidden = async (on: boolean): Promise<void> => {
    const r = await fetch(s.url + '/api/hidden', {
      method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
      body: JSON.stringify({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'reports', id, hidden: on }),
    });
    expect(r.status).toBe(200);
  };
  const plan = (day: string) => {
    const doc = { title: 'Review on ' + day + '?', blocks: [{ type: 'review', text: 'Pick a day.' }] };
    expect(s.cli(['post', '-', '--id', id, '--workspace', 'reports'], JSON.stringify(doc)).status).toBe(0);
  };
  plan('Friday');
  const filed = await fetch(`${s.url}/api/posts/agent-box/reports/${id}/archive`, {
    method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ on: true }),
  });
  expect(filed.status).toBe(200);
  if (visibility !== 'visible') await hidden(true);
  const ctx = await signedIn(browser, s, 'laptop-797');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/api/stream', (r) => r.abort());
    const refresh = async (): Promise<boolean> => {
      const feed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/feed' && !new URL(r.url()).searchParams.has('archived'));
      const boards = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/boards');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const result = await feed;
      expect(result.status()).toBe(200);
      const { items } = await result.json();
      await (await boards).finished();
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      return items.some((p: { id: string }) => p.id === id);
    };
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Current report' }).waitFor();
    if (visibility !== 'visible') {
      const show = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/feed' && new URL(r.url()).searchParams.has('hidden'));
      await moreItem(page, /^Show hidden/);
      expect((await show).status()).toBe(200);
    }
    await page.getByRole('button', { name: 'Archived', exact: true }).click();
    await page.getByRole('heading', { name: 'Review on Friday?' }).first().click();
    const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    const field = screen.getByPlaceholder(/^Reply to /);
    await field.waitFor();

    // The open screen prefers Feed. The older copy in Archived still says Friday.
    plan('Monday');
    const question = 'Would 10 am work?';
    expect(s.cli(['posts', 'reply', id, question, '--workspace', 'reports']).status).toBe(0);
    if (visibility === 'unhide before Send') await hidden(false);
    expect(await refresh()).toBe(true);
    const heading = screen.getByRole('heading', { name: 'Review on Monday?', exact: true });
    const agent = screen.locator('.reply-agent p');
    await heading.waitFor();
    await expect.poll(() => agent.allTextContents()).toEqual([question]);
    const answer = screen.locator('.reply-bubble:not(.is-pending)');
    await field.fill('Yes, that works.');
    const send = screen.getByRole('button', { name: 'Send reply' });
    if (visibility === 'unhide during Send') {
      let capture!: (route: Route) => void;
      const held = new Promise<Route>((resolve) => { capture = resolve; });
      await page.route((url) => url.pathname.endsWith(`/${id}/replies`), capture, { times: 1 });
      await send.click();
      const route = await held;
      await hidden(false);
      expect(await refresh()).toBe(true);
      await route.continue();
    } else await send.click();
    await expect.poll(() => answer.allTextContents()).toEqual(['Yes, that works.']);
    expect(await refresh()).toBe(false);
    expect(await heading.count()).toBe(1);
    expect(await agent.allTextContents()).toEqual([question]);
    expect(await answer.allTextContents()).toEqual(['Yes, that works.']);
  } finally {
    await ctx.close();
  }
});
