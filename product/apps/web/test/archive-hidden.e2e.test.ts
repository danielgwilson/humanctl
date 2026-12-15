// Archived has a separate cache for the list and the open post. Both must follow the Hidden switch and
// hide actions, including when a read or write from before the change lands later.

import type { Browser, Page, Route } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, swipe, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

async function hide(body: Record<string, unknown>): Promise<void> {
  const r = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status !== 200) throw new Error(`hide: ${r.status} ${await r.text()}`);
}

function post(id: string, doc: Record<string, unknown>, project?: string): void {
  const r = s.cli(['post', '-', '--id', id, '--workspace', 'e2e', ...(project ? ['--project', project] : [])], JSON.stringify(doc));
  if (r.status !== 0) throw new Error(`post ${id}: ${r.err}`);
}

async function archive(id: string, title: string, text: string, project: string, type: 'text' | 'review' = 'text'): Promise<void> {
  post(id, { title, blocks: [{ type, text }] }, project);
  const r = await fetch(`${s.url}/api/posts/agent-box/e2e/${id}/archive`, {
    method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ on: true }),
  });
  expect(r.status).toBe(200);
}

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  post('visible', { title: 'Market list', blocks: [{ type: 'text', text: 'Carrots.' }] });
  post('hidden', { title: 'Picnic plans', blocks: [{ type: 'text', text: 'Bring a blanket.' }] });
  await archive('a1', 'Archived recipe', 'Apples.', 'Recipes');
  await archive('a2', 'Surprise menu', 'Peach cobbler.', 'Dinner');
  for (const id of ['a2', 'hidden']) await hide({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'e2e', id });
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('Hidden in Archived', () => {
  const plain = (u: URL): boolean => u.pathname === '/api/feed' && !u.searchParams.has('archived') && !u.searchParams.has('hidden');

  async function showArchive(page: Page, hidden = true): Promise<void> {
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Market list' }).waitFor({ timeout: 10_000 });
    if (hidden) {
      await moreItem(page, /^Show hidden/, 'tap');
      await page.getByText('Showing hidden').waitFor();
    }
    await page.getByRole('button', { name: 'Archived', exact: true }).tap();
  }

  /** Hold one request so its response can land after the visibility change. */
  async function hold(page: Page, match: (u: URL) => boolean): Promise<{ pending: Promise<Route> }> {
    let take!: (r: Route) => void;
    const pending = new Promise<Route>((resolve) => { take = resolve; });
    // Keep interception active while other held routes finish. Removing the last route resumes all requests.
    let taken = false;
    await page.route(match, async (r) => {
      if (taken) return r.fallback();
      taken = true;
      take(r);
    });
    return { pending };
  }

  async function landed(page: Page, route: Route): Promise<void> {
    const response = await route.request().response();
    expect(response?.ok()).toBe(true);
    await response?.finished();
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  }

  it('checks the open Archived list after a Save receipt breaks in transit', async () => {
    // Other scenarios assert exact menu counts, so keep these posts isolated.
    const local = await startSlice();
    const ctx = await signedIn(browser, local, 'phone-956');
    try {
      for (const [id, title] of [['walk', 'Short trail'], ['receipt', 'Route notes']] as const) {
        const doc = { title, blocks: [{ type: 'text', text: 'Take water.' }] };
        expect(local.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
      }
      const archived = await fetch(local.url + '/api/posts/agent-box/e2e/receipt/archive', {
        method: 'POST', headers: { ...local.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
        body: JSON.stringify({ on: true }),
      });
      expect(archived.status).toBe(200);
      const page = await ctx.newPage();
      await page.route('**/api/stream', (r) => r.abort());
      await page.goto(local.url);
      await page.getByRole('heading', { name: 'Short trail' }).waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: 'Archived', exact: true }).tap();
      const row = page.locator('[data-slot="post-card"]:visible').filter({ hasText: 'Route notes' }).first();
      const held = await hold(page, (u) => u.pathname.endsWith('/receipt/marks'));
      await row.getByRole('button', { name: 'Save', exact: true }).tap({ timeout: 5000 });
      const mark = await held.pending;
      const saved = await mark.fetch();
      expect((await saved.json()).marks.savedAt).toBeTruthy();
      await mark.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":' });
      await page.getByText(/confirm the change/).first().waitFor({ timeout: 3000 });
      await row.getByRole('button', { name: /Remove from Saved/ }).waitFor({ timeout: 3000 });
    } finally { await ctx.close(); await local.close(); }
  });

  it('locks a hidden post opened from Archived before pagehide returns and restores it on Show', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      await showArchive(page);
      await page.getByRole('heading', { name: 'Surprise menu' }).tap();
      const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
      await screen.getByText('Peach cobbler.').waitFor({ timeout: 5000 });
      const { pending } = await hold(page, (u) => u.pathname.endsWith('/a2/replies'));
      await screen.getByPlaceholder(/^Reply to /).fill('Add vanilla');
      await screen.getByRole('button', { name: 'Send reply' }).tap();
      const sent = await pending;
      await screen.getByText('Add vanilla').waitFor({ timeout: 5000 });
      const state = await page.evaluate(() => {
        window.dispatchEvent(new Event('pagehide'));
        const text = document.body.textContent ?? '';
        return {
          title: text.includes('Surprise menu'), body: text.includes('Peach cobbler.'), reply: text.includes('Add vanilla'),
          field: Boolean(document.querySelector('[data-slot="push-screen"] textarea')), locked: text.includes('This post is hidden'),
        };
      });
      expect(state).toEqual({ title: false, body: false, reply: false, field: false, locked: true });
      await sent.continue();
      await landed(page, sent);
      expect(await page.getByText(/Surprise menu|Peach cobbler|Add vanilla/).count()).toBe(0);
      await screen.getByRole('button', { name: 'Show', exact: true }).tap();
      await screen.getByText('Peach cobbler.').waitFor({ timeout: 5000 });
      await screen.getByText('Add vanilla').waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  it('removes the hidden Archived row and its count on Hide even when the next read fails', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      await showArchive(page);
      await page.getByRole('heading', { name: 'Surprise menu' }).waitFor();
      await moreItem(page, 'Select posts', 'tap');
      const bar = page.getByRole('toolbar', { name: 'Selected posts' });
      await bar.getByRole('button', { name: 'Select all' }).tap();
      expect(await bar.innerText()).toContain('2 selected');
      await page.route((u) => u.pathname === '/api/feed' && !u.searchParams.has('hidden'), (r) => r.abort());
      await page.getByRole('button', { name: 'Hide', exact: true }).tap();
      expect(await page.getByText(/Surprise menu|Peach cobbler/).count()).toBe(0);
      expect(await page.locator('[data-slot="large-title"] p').first().innerText()).toMatch(/^1 archived post\b/);
      expect(await bar.innerText()).toContain('1 selected');
      await bar.getByRole('button', { name: 'Cancel' }).tap();
      await page.getByRole('heading', { name: 'Archived recipe' }).tap();
      await page.locator('[data-slot="push-screen"]').getByText('Apples.').waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  it('drops an Archived read made with Hidden on that lands after Hidden goes off', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      const { pending } = await hold(page, (u) => u.pathname === '/api/feed' && u.searchParams.has('archived') && u.searchParams.has('hidden'));
      await showArchive(page);
      const read = await pending;
      const response = await read.fetch();
      const data = await response.json() as { items: Array<{ hidden?: boolean }> };
      await page.getByRole('button', { name: 'Hide', exact: true }).tap();
      const ordinary = page.getByRole('heading', { name: 'Archived recipe' });
      await ordinary.waitFor({ timeout: 5000 });
      // The old snapshot predates the ordinary row. Applying it would lose that row even with a render filter.
      await read.fulfill({ response, json: { ...data, items: data.items.filter((p) => p.hidden) } });
      await landed(page, read);
      expect(await ordinary.count()).toBe(1);
      expect(await page.getByText(/Surprise menu|Peach cobbler/).count()).toBe(0);
      await moreItem(page, /^Show hidden/, 'tap');
      await page.getByRole('heading', { name: 'Surprise menu' }).waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  for (const scope of ['item', 'project'] as const) {
    it(`hides an Archived ${scope} with Hidden off, even after a late read and Save`, async () => {
      const ctx = await signedIn(browser, s, 'phone-956');
      try {
        const page = await ctx.newPage();
        const title = scope === 'item' ? 'Picnic menu' : 'Train times';
        const project = scope === 'item' ? 'Picnic' : 'Travel';
        await archive(scope, title, 'Plan for Saturday.', project);
        if (scope === 'project') {
          await archive('tickets', 'Travel tickets', 'Packing list.', project);
          await archive('public', 'Station map', 'Platform four.', project);
          await hide({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'e2e', id: 'public', hidden: false });
        }
        await showArchive(page, false);
        const row = page.getByRole('heading', { name: title });
        await row.waitFor({ timeout: 5000 });
        // Open from cache while the second read is still in flight.
        await page.getByRole('button', { name: /^Show all / }).tap();
        const old = await hold(page, (u) => u.pathname === '/api/feed' && u.searchParams.has('archived'));
        await page.getByRole('button', { name: 'Archived', exact: true }).tap();
        const read = await old.pending;
        const snapshot = await read.fetch();
        await row.tap();
        const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
        const save = await hold(page, (u) => u.pathname.endsWith('/marks'));
        await screen.getByRole('button', { name: 'Save', exact: true }).tap();
        const mark = await save.pending;
        const saved = await mark.fetch();
        const hideRequest = await hold(page, (u) => u.pathname === '/api/hidden');
        await screen.getByRole('button', { name: scope === 'item' ? 'Hide post' : 'Hide everything from Travel', exact: true }).tap();
        const hidden = await hideRequest.pending;
        await page.waitForURL(`${s.url}/`);
        expect(await row.count()).toBe(0);
        if (scope === 'project') expect(await page.getByText('Travel tickets').count()).toBe(0);
        // Neither the stale archive nor the prior Save may bring back a row while Hide is pending.
        await read.fulfill({ response: snapshot });
        await mark.fulfill({ response: saved });
        await landed(page, read);
        await landed(page, mark);
        expect(await page.getByRole('heading', { name: 'Archived recipe' }).count()).toBe(1);
        expect(await page.getByText(title, { exact: true }).count()).toBe(0);
        await hidden.continue();
        await landed(page, hidden);
        expect(await row.count()).toBe(0);
        if (scope === 'project') {
          // The server knows an explicit Show takes precedence over a project rule.
          await page.getByRole('heading', { name: 'Station map' }).waitFor({ timeout: 5000 });
          expect(await page.getByText('Travel tickets').count()).toBe(0);
        }
        await page.goForward();
        await screen.getByText('This post is hidden').waitFor({ timeout: 5000 });
        await screen.getByRole('button', { name: 'Show', exact: true }).tap();
        await screen.getByRole('heading', { name: title }).waitFor({ timeout: 5000 });
      } finally {
        await ctx.close();
      }
    });
  }

  it('uses the server result after a failed Hide or Undo and keeps unrelated archived posts offline', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      await archive('dessert', 'Dessert menu', 'Pears.', 'Dining');
      await showArchive(page, false);
      const target = page.getByRole('heading', { name: 'Dessert menu' });
      const ordinary = page.getByRole('heading', { name: 'Archived recipe' });
      const toast = page.locator('[data-slot="toast"]');
      const failWrite = async (): Promise<void> => {
        await page.route(`${s.url}/api/hidden`, (r) => r.fulfill({ status: 503, json: { error: 'try later' } }), { times: 1 });
      };
      const hideTarget = async (): Promise<void> => {
        await target.tap({ timeout: 5000 });
        await page.getByRole('button', { name: 'Hide post', exact: true }).tap();
      };
      await failWrite();
      await hideTarget();
      await toast.getByText(/Not saved/).waitFor({ timeout: 5000 });
      await target.waitFor({ timeout: 5000 });
      await hideTarget();
      const undo = toast.getByRole('button', { name: 'Undo' });
      await undo.tap({ timeout: 5000 });
      await target.waitFor({ timeout: 5000 });
      // A failed archive refresh and failed Undo must not reveal the post or remove unrelated cached rows.
      await page.route((u) => u.pathname === '/api/feed' && u.searchParams.has('archived'), (r) => r.abort());
      await hideTarget();
      await undo.waitFor({ timeout: 5000 });
      await failWrite();
      await undo.tap();
      await toast.getByText(/Not saved/).waitFor({ timeout: 5000 });
      expect(await target.count()).toBe(0);
      await ordinary.tap({ timeout: 5000 });
      await page.locator('[data-slot="push-screen"]').getByText('Apples.').waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  it('waits for the server to resolve a source host when Taste restores a rule with Undo', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      await archive('camp', 'Trail map', 'North entrance.', 'Camping');
      await hide({ scope: 'source', match: { repo: 'Camping', host: 'other-box' } });
      await showArchive(page, false);
      const row = page.getByRole('heading', { name: 'Trail map' });
      await row.waitFor({ timeout: 5000 });
      const tabs = page.getByRole('navigation', { name: 'Tabs' });
      await tabs.getByRole('button', { name: /^Taste/ }).tap();
      const toggle = page.getByRole('button', { name: 'Hidden', exact: true });
      await toggle.tap();
      await page.getByRole('button', { name: 'Unhide Everything from Camping on other-box' }).tap({ timeout: 5000 });
      const toast = page.locator('[data-slot="toast"]');
      await toast.getByRole('button', { name: 'Undo' }).tap({ timeout: 5000 });
      await toast.getByText('Hiding everything from Camping on other-box').waitFor({ timeout: 5000 });
      await toggle.tap();
      const { pending } = await hold(page, (u) => u.pathname === '/api/feed' && u.searchParams.has('archived'));
      await tabs.getByRole('button', { name: /^Feed/ }).tap();
      const read = await pending;
      expect(await row.count()).toBe(0);
      expect(await page.getByRole('heading', { name: 'Archived recipe' }).count()).toBe(1);
      await read.continue();
      await row.waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  it('keeps the active count when hiding a snoozed archived review and turning Hidden off again', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      await page.route('**/api/stream', (r) => r.abort());
      post('active', { title: 'Review the route', blocks: [{ type: 'review', text: 'Check the stops.' }] });
      await archive('later', 'Review the menu', 'Check the sides.', 'Meals', 'review');
      const until = new Date(Date.now() + 3_600_000).toISOString();
      const snooze = await fetch(`${s.url}/api/posts/agent-box/e2e/later/marks`, {
        method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ mark: 'snoozed', on: true, until }),
      });
      expect(snooze.status).toBe(200);
      await showArchive(page, false);
      await page.locator('[data-slot="post-card"][data-snoozed]').filter({ hasText: 'Review the menu' }).tap({ timeout: 5000 });
      const { pending } = await hold(page, (u) => u.pathname === '/api/hidden');
      await page.getByRole('button', { name: 'Hide post', exact: true }).tap({ timeout: 5000 });
      const write = await pending;
      await page.waitForURL(`${s.url}/`);
      const tabs = page.getByRole('navigation', { name: 'Tabs' });
      await tabs.getByRole('button', { name: /^Taste/ }).tap();
      await page.waitForURL(`${s.url}/taste`);
      const badge = tabs.getByRole('button', { name: /^Feed/ }).locator('.tab-badge');
      expect(await badge.allTextContents()).toEqual(['1']);
      const refresh = page.waitForResponse((r) => plain(new URL(r.url())));
      await write.continue();
      await (await refresh).finished();
      const shown = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/feed' && new URL(r.url()).searchParams.has('hidden'));
      await moreItem(page, /^Show hidden/, 'tap');
      const data = await (await shown).json();
      expect(data.items).toContainEqual(expect.objectContaining({ id: 'later', needsYou: true, hidden: true, snoozedUntil: until }));
      expect(data.needsYou).toBe(1);
      await page.route(plain, (r) => r.abort());
      const failed = page.waitForEvent('requestfailed', (r) => plain(new URL(r.url())));
      await moreItem(page, /^Hide again/, 'tap');
      await failed;
      expect(await badge.allTextContents()).toEqual(['1']);
    } finally {
      await ctx.close();
    }
  });

  for (const scope of ['item', 'project'] as const) {
    it(`keeps an archived review out of Forward during a pending ${scope} Hide and a failed feed read`, async () => {
      const ctx = await signedIn(browser, s, 'phone-956');
      try {
        const page = await ctx.newPage();
        const id = `review-${scope}`;
        const title = `Check the ${scope} plan`;
        const project = `Plans-${scope}`;
        await archive(id, title, 'Check the map.', project, 'review');
        await showArchive(page, false);
        await page.getByRole('heading', { name: title }).tap();
        const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
        const save = await hold(page, (u) => u.pathname.endsWith('/marks'));
        await screen.getByRole('button', { name: 'Save', exact: true }).tap();
        const mark = await save.pending;
        const saved = await mark.fetch();
        // Reviews stay in Needs you after archiving. This feed read began before Hide.
        const stale = await hold(page, plain);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        const read = await stale.pending;
        const snapshot = await read.fetch();
        expect((await snapshot.json()).items).toContainEqual(expect.objectContaining({ id, needsYou: true, archivedAt: expect.any(String) }));
        const copied = (): Promise<boolean> => page.evaluate((name) => localStorage.getItem('hub:feed:v2' + ':' + document.documentElement.dataset.humanctlProfile)?.includes(name) ?? false, title);
        expect(await copied()).toBe(true);
        await page.route(plain, (r) => r.abort());
        const hideRequest = await hold(page, (u) => u.pathname === '/api/hidden');
        await screen.getByRole('button', { name: scope === 'item' ? 'Hide post' : `Hide everything from ${project}`, exact: true }).tap();
        const hidden = await hideRequest.pending;
        await page.waitForURL(`${s.url}/`);
        await read.fulfill({ response: snapshot });
        await landed(page, read);
        expect(await copied()).toBe(false);
        await mark.fulfill({ response: saved });
        await landed(page, mark);
        // Hold the link check until the hide lands, just as on a slow connection.
        const check = await hold(page, (u) => u.pathname.endsWith(`/e2e/${id}`));
        await page.goForward();
        await page.waitForURL(`${s.url}/i/agent-box/e2e/${id}`);
        expect(await page.getByText(title, { exact: true }).count()).toBe(0);
        await hidden.continue();
        await landed(page, hidden);
        await (await check.pending).continue();
        await screen.getByText('This post is hidden').waitFor({ timeout: 5000 });
        expect(await page.getByText(title, { exact: true }).count()).toBe(0);
        await screen.getByRole('button', { name: 'Show', exact: true }).tap();
        await screen.getByRole('heading', { name: title }).waitFor({ timeout: 5000 });
      } finally {
        await ctx.close();
      }
    });
  }

  it('reopens an archived post on Show after leaving Archived for Show all', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      await archive('lost', 'Old postcard', 'Good weather.', 'Postcards');
      await showArchive(page, false);
      await page.getByRole('heading', { name: 'Old postcard' }).tap();
      const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
      const reread = page.waitForResponse((r) => new URL(r.url()).searchParams.has('archived'));
      await screen.getByRole('button', { name: 'Hide post', exact: true }).tap();
      await (await reread).finished();
      await page.getByRole('button', { name: /^Show all / }).tap();
      await page.goForward();
      await screen.getByText('This post is hidden').waitFor({ timeout: 5000 });
      await screen.getByRole('button', { name: 'Show', exact: true }).tap();
      await screen.getByRole('heading', { name: 'Old postcard' }).waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  /** Hold a project Hide before or after the server commits it while the phone goes back to the feed. */
  async function mixedProject(page: Page, project: string, delay: 'request' | 'reply' = 'reply'): Promise<() => Promise<void>> {
    await page.route('**/api/stream', (r) => r.abort());
    post(`${project}-live`, { title: `${project} list`, blocks: [{ type: 'text', text: 'Saturday.' }] }, project);
    await archive(`${project}-old`, `${project} plans`, 'Friday.', project);
    await showArchive(page, false);
    await page.getByRole('heading', { name: `${project} plans` }).tap();
    const { pending } = await hold(page, (u) => u.pathname === '/api/hidden');
    await page.getByRole('button', { name: `Hide everything from ${project}`, exact: true }).tap();
    const write = await pending;
    const response = delay === 'reply' ? await write.fetch() : null;
    if (response) expect(response.ok()).toBe(true);
    await page.getByRole('button', { name: /^Show all / }).tap();
    return async () => {
      if (response) await write.fulfill({ response });
      else await write.continue();
      await landed(page, write);
    };
  }

  it('applies a pull during a mixed project Hide without showing its ordinary posts', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      post('garden-keep', { title: 'Seed sources', blocks: [{ type: 'text', text: 'Carrot seeds.' }] }, 'Garden');
      await hide({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'e2e', id: 'garden-keep', hidden: false });
      const finish = await mixedProject(page, 'Garden');
      post('forecast', { title: 'Daily forecast', blocks: [{ type: 'text', text: 'Mild.' }] }, 'Weather');
      const title = await page.locator('#feed-title').boundingBox();
      if (!title) throw new Error('no large title');
      const from = { x: title.x + 24, y: title.y + title.height / 2 };
      const read = page.waitForResponse((r) => plain(new URL(r.url())), { timeout: 5000 });
      await swipe(ctx, page, from, { x: from.x + 4, y: from.y + 260 });
      const items = (await (await read).json()).items;
      expect(items).toContainEqual(expect.objectContaining({ id: 'forecast' }));
      expect(items).not.toContainEqual(expect.objectContaining({ id: 'Garden-live' }));
      await expect.poll(async () => page.locator('[data-slot="pull-mark"]').getAttribute('class')).toBe('pull-mark');
      expect(await page.getByRole('heading', { name: 'Garden list' }).count()).toBe(0);
      expect(await page.getByRole('heading', { name: 'Daily forecast' }).count()).toBe(1);
      expect(await page.evaluate(() => localStorage.getItem('hub:feed:v2' + ':' + document.documentElement.dataset.humanctlProfile))).toBeNull();
      await finish();
      await page.getByRole('heading', { name: 'Seed sources' }).tap({ timeout: 5000 });
      await page.locator('[data-slot="push-screen"]').getByText('Carrot seeds.').waitFor({ timeout: 5000 });
      expect(await page.getByText('Garden list').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  });

  it('withholds new matches on a read before a mixed project Hide reaches the server', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      const finish = await mixedProject(page, 'Orchard', 'request');
      expect(await page.getByText('Orchard list').count()).toBe(0);
      post('orchard-new', { title: 'Apple trees', blocks: [{ type: 'text', text: 'Pruning.' }] }, 'Orchard');
      post('weather-new', { title: 'Tomorrow morning', blocks: [{ type: 'text', text: 'Sunny.' }] }, 'Weather');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByRole('heading', { name: 'Tomorrow morning' }).waitFor({ timeout: 5000 });
      expect(await page.getByText(/Orchard list|Apple trees/).count()).toBe(0);
      expect(await page.evaluate(() => localStorage.getItem('hub:feed:v2' + ':' + document.documentElement.dataset.humanctlProfile))).toBeNull();
      await finish();
      expect(await page.getByText(/Orchard list|Apple trees/).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  });

  it('reads again when an overlapping Hide fails last', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      post('notes', { title: 'Recovery notes', blocks: [{ type: 'text', text: 'Bring pens.' }] });
      const finish = await mixedProject(page, 'Schedule');
      const { pending } = await hold(page, (u) => u.pathname === '/api/hidden');
      const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Recovery notes' });
      await row.getByRole('button', { name: 'More actions' }).tap({ timeout: 5000 });
      await page.locator('[data-slot="post-menu"]').getByRole('menuitem', { name: 'Hide post' }).tap();
      const failed = await pending;
      const firstRead = page.waitForResponse((r) => plain(new URL(r.url())), { timeout: 5000 });
      await finish();
      await (await firstRead).finished();
      const retry = page.waitForResponse((r) => plain(new URL(r.url())), { timeout: 5000 });
      await failed.fulfill({ status: 503, json: { error: 'try later' } });
      await (await retry).finished();
      await row.waitFor({ timeout: 5000 });
      expect(await page.getByText('Schedule list').count()).toBe(0);
      await row.getByRole('heading', { name: 'Recovery notes' }).tap();
      await page.locator('[data-slot="push-screen"]').getByText('Bring pens.').waitFor({ timeout: 5000 });
    } finally {
      await ctx.close();
    }
  });

  it('covers an old Archived copy after another device returns the post to Feed and hides it', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(6000);
      await page.route('**/api/stream', (r) => r.abort());
      await archive('visit', 'Visit on Friday', 'Meet downstairs.', 'Trips');
      await showArchive(page, false);
      await page.getByRole('heading', { name: 'Visit on Friday' }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('heading', { name: 'Market list' }).waitFor();

      const item = { scope: 'item', type: 'post', host: 'agent-box', workspace: 'e2e', id: 'visit' };
      const restored = await fetch(`${s.url}/api/posts/agent-box/e2e/visit/archive`, {
        method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ on: false }),
      });
      expect(restored.status).toBe(200);
      post('visit', { title: 'Visit on Monday', blocks: [{ type: 'text', text: 'Meet upstairs.' }] }, 'Trips');
      await hide(item);
      await moreItem(page, /^Show hidden/, 'tap');
      await page.getByRole('heading', { name: 'Visit on Monday' }).tap();
      const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
      await screen.getByText('Meet upstairs.').waitFor();

      // The old Friday post must be gone before the plain read can even start.
      await page.route(plain, (r) => r.abort(), { times: 1 });
      const failed = page.waitForEvent('requestfailed', (r) => plain(new URL(r.url())));
      const locked = await page.evaluate(() => {
        window.dispatchEvent(new Event('pagehide'));
        const text = document.body.textContent ?? '';
        return text.includes('This post is hidden') && !/Visit on (Friday|Monday)|Meet (down|up)stairs/.test(text);
      });
      await failed;
      expect(locked).toBe(true);
      await screen.getByRole('button', { name: 'Show', exact: true }).tap();
      await screen.getByText('Meet upstairs.').waitFor();

      // A confirmed unhide must release the same key on this page without a reload.
      await hide({ ...item, hidden: false });
      const plainAgain = page.waitForResponse((r) => plain(new URL(r.url())));
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      expect((await plainAgain).status()).toBe(200);
      await screen.getByText('Meet upstairs.').waitFor();
      expect(await screen.getByText('Meet downstairs.').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  });
});
