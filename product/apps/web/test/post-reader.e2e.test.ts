// A refused page request can mean that the sign-in proxy switched accounts.
// The old page must go quiet until the original reader gets a fresh Feed.
import { ensureUser, openDataFolder } from '@humanctl/db';
import type { Browser, Route } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;
const email = 'second@example.test';
const title = 'Lunch plan';
const words = 'Save two seats by the window.';
const here = '/i/agent-box/picnic/plan';

beforeAll(async () => {
  s = await startSlice({ seed: (data) => {
    const folder = openDataFolder(data);
    try { ensureUser(folder.db, { email, addedVia: 'proxy' }); } finally { folder.db.close(); }
  } });
  browser = await launch();
  expect(s.cli(['post', title, '--workspace', 'picnic', '--id', 'plan']).status).toBe(0);
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

it.each(['reading', 'sending', 'waiting', 'using a cached copy'])('hides work on a change of reader while %s', async (when) => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    const writes: string[] = [];
    p.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (r.method() === 'POST' && /\/(answer|replies|voice)$/.test(path)) writes.push(path);
    });
    await p.route('**/api/stream', (r) => r.abort());
    const cached = when === 'using a cached copy';
    if (cached) {
      await p.goto(s.url);
      const heading = p.getByRole('heading', { name: title }).first();
      await heading.waitFor();
      await p.route('**/api/feed*', (r) => r.fulfill({ status: 503, json: { error: 'Later' } }));
      await p.reload();
      await heading.tap();
      await p.unroute('**/api/feed*');
    } else await p.goto(s.url + here);
    const field = p.locator('[data-slot="push-screen"][aria-hidden="false"] textarea');
    await field.fill(words);
    const send = p.getByRole('button', { name: 'Send reply' });
    let pending: Route | undefined;
    if (when === 'waiting') {
      await p.route('**/replies', (r) => { pending = r; });
      await send.tap();
      await expect.poll(() => !!pending).toBe(true);
    }
    // A real second account can read its own Feed. The first tab still has
    // its initial profile and the server will refuse it under this account.
    const second = { ...s.person, 'x-humanctl-email': email };
    const own = await fetch(s.url + '/api/feed', { headers: second });
    expect(own.status).toBe(200);
    expect((await own.json() as { items: unknown[] }).items).toEqual([]);
    await ctx.setExtraHTTPHeaders(second);
    const refused = p.waitForResponse((r) => r.status() === 401 && new URL(r.url()).pathname.endsWith(when === 'sending' || cached ? '/replies' : '/feed'));
    if (when === 'sending' || cached) await send.tap();
    else await p.evaluate(() => window.dispatchEvent(new Event('focus')));
    await refused;
    const retry = p.getByRole('button', { name: 'Try again' });
    await expect.poll(() => retry.count()).toBe(1);
    if (pending) await pending.fulfill({ status: 503, json: { error: 'Unavailable' } });
    const obscured = async (): Promise<void> => {
      expect(await p.locator('textarea').count()).toBe(0);
      const content = await p.locator('body').textContent();
      expect(content).not.toContain(title);
      expect(content).not.toContain(words);
    };
    await obscured();
    for (const code of [401, 503]) {
      if (code === 503) {
        await ctx.setExtraHTTPHeaders(s.person);
        await p.route('**/api/feed*', (r) => r.fulfill({ status: code, json: { error: 'Try later' } }), { times: 1 });
      }
      const read = p.waitForResponse((r) => r.status() === code && new URL(r.url()).pathname === '/api/feed');
      await retry.tap();
      await read;
      await p.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      await obscured();
    }
    await retry.tap();
    await field.waitFor();
    expect(await field.inputValue()).toBe(words);
    expect(writes).toEqual(when === 'reading' ? [] : ['/api/posts/agent-box/picnic/plan/replies']);
  } finally { await ctx.close(); }
});

it.each(['boards', 'feed'])('acts on sign-out without waiting for a stalled %s read', async (peer) => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url + here);
    const field = page.locator('[data-slot="push-screen"][aria-hidden="false"] textarea');
    await field.fill(words);
    const slow = peer === 'feed' ? '**/api/feed*' : '**/api/boards';
    const denied = peer === 'feed' ? '**/api/boards' : '**/api/feed*';
    let held: Route | undefined;
    await page.route(slow, (r) => { held = r; }, { times: 1 });
    await page.route(denied, (r) => r.fulfill({ status: 401, json: { error: 'Signed out' } }), { times: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => Boolean(held)).toBe(true);
    await expect.poll(() => field.count()).toBe(0);
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.tap();
    await field.waitFor();
    await held!.continue();
    expect(await field.inputValue()).toBe(words);
  } finally { await ctx.close(); }
});

it.each(['typing', 'refused', 'signed out', 'changed ask'])('keeps old words out of a reissued question after %s', async (when) => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const id = when.replace(' ', '-');
    const page = await ctx.newPage();
    page.setDefaultTimeout(6500);
    await page.route('**/api/stream', (r) => r.abort());
    const put = (question: string, labels: string[]) => {
      const options = labels.flatMap((label) => ['--option', label.toLowerCase() + '|' + label]);
      const result = s.cli(['ask', 'create', '--title', question, '--prompt', question, '--id', id, '--workspace', 'picnic', ...options, '--json']);
      expect(result.status).toBe(0);
      return (JSON.parse(result.out) as { hub: { key: string } }).hub.key;
    };
    const key = put('Where should we meet?', ['Hall', 'Garden']);
    await page.goto(s.url + '/i/' + key.slice(5));
    const detail = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    const field = detail.locator('textarea');
    const pick = (name: string) => detail.getByRole('button', { name, exact: true }).tap();
    if (when !== 'changed ask') {
      await pick('Hall');
      await detail.locator('[data-slot="settled-answer"]').first().waitFor();
    }
    const text = 'Check the seating at the hall.';
    await field.fill(text);
    if (when === 'refused' || when === 'signed out') {
      const status = when === 'refused' ? 503 : 401;
      await page.route('**/replies', (r) => r.fulfill({ status, json: { error: 'Unavailable' } }), { times: 1 });
      await detail.getByRole('button', { name: 'Send reply' }).tap();
      if (status === 401) await page.getByText('Signed out', { exact: true }).waitFor();
      else await expect.poll(() => field.inputValue()).toBe(text);
    }
    expect(put('When should we collect the van?', ['Friday', 'Saturday'])).toBe(key);
    if (when === 'signed out') await page.getByRole('button', { name: 'Try again' }).tap();
    else await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await detail.getByRole('button', { name: 'Friday', exact: true }).waitFor();
    const [response] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/answer')),
      pick('Friday'),
    ]);
    expect(response.request().postDataJSON()).toEqual({ choiceId: 'friday' });
    expect((await response.json()).answer).toMatchObject({ choiceId: 'friday', note: null });
    await detail.getByRole('button', { name: 'Restore reply' }).tap();
    expect(await field.inputValue()).toBe(text);
  } finally { await ctx.close(); }
});

it.each(['list', 'same post', 'hidden elsewhere'])('checks the previous Archived copy before showing a signed-in page again (%s)', async (scenario) => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const id = scenario.replace(' ', '-');
    const name = 'Van schedule ' + id;
    const body = JSON.stringify({ title: name, blocks: [{ type: 'text', text: 'Reserve front seats.' }] });
    expect(s.cli(['post', '-', '--id', id, '--workspace', 'picnic'], body).status).toBe(0);
    const headers = { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' };
    const archived = await fetch(s.url + '/api/posts/agent-box/picnic/' + id + '/archive', {
      method: 'POST', headers, body: JSON.stringify({ on: true }),
    });
    expect(archived.status).toBe(200);
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    const matches = (u: URL): boolean => u.pathname === '/api/feed' && u.searchParams.has('archived');
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url);
    const feed = page.getByRole('heading', { name: title, exact: true }).first();
    const button = page.getByRole('button', { name: 'Archived', exact: true });
    await feed.waitFor();
    await button.tap();
    const row = page.getByRole('heading', { name, exact: true }).first();
    await row.waitFor();
    const field = page.locator('[data-slot="push-screen"][aria-hidden="false"] textarea');
    if (scenario === 'list') {
      await page.keyboard.press('Escape');
      await feed.waitFor();
    } else {
      await row.tap();
      await field.fill(words);
    }
    await ctx.setExtraHTTPHeaders({ ...s.person, 'x-humanctl-email': email });
    if (scenario === 'list') await button.tap();
    else await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    const privatePage = async (): Promise<void> => {
      expect(await page.locator('textarea').count()).toBe(0);
      expect(await page.locator('body').textContent()).not.toContain(name);
    };
    await privatePage();
    if (scenario === 'hidden elsewhere') {
      const hide = { scope: 'item', type: 'post', host: 'agent-box', workspace: 'picnic', id, hidden: true };
      expect((await fetch(s.url + '/api/hidden', { method: 'POST', headers, body: JSON.stringify(hide) })).status).toBe(200);
    }
    await ctx.setExtraHTTPHeaders(s.person);
    let pending: Route | undefined;
    await page.route(matches, (r) => { pending = r; }, { times: 1 });
    const fresh = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/boards' && r.ok());
    await retry.tap();
    await (await fresh).finished();
    await expect.poll(() => Boolean(pending)).toBe(true);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await privatePage();
    await pending!.continue();
    await retry.waitFor({ state: 'hidden' });
    if (scenario === 'same post') await expect.poll(() => field.inputValue()).toBe(words);
    else if (scenario === 'list') await row.waitFor();
    else {
      await privatePage();
      const show = page.getByRole('button', { name: 'Show', exact: true });
      await show.waitFor();
      await privatePage();
      await show.tap();
      await field.waitFor();
      expect(await field.inputValue()).toBe(words);
    }
  } finally { await ctx.close(); }
});

it('hides a refused Feed while marking a post read and ignores old refusals after reconnect', async () => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const post = { title: 'Day trip', blocks: [{ type: 'text', text: 'Return by noon.' }] };
    expect(s.cli(['post', '-', '--id', 'trip', '--workspace', 'picnic'], JSON.stringify(post)).status).toBe(0);
    const page = await ctx.newPage();
    page.setDefaultTimeout(7000);
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url + '/i/agent-box/picnic/trip');
    const field = page.locator('[data-slot="push-screen"][aria-hidden="false"] textarea');
    await field.fill(words);

    // Let the server actually refuse all three requests. Only delay delivery to the page.
    const hold = async (pattern: string) => {
      let capture!: (r: Route) => void;
      const pending = new Promise<Route>((resolve) => { capture = resolve; });
      await page.route(pattern, (r) => capture(r), { times: 1 });
      return { response: pending.then(async (route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(401);
        return async () => {
          await route.fulfill({ response });
          await (await route.request().response())?.finished();
        };
      }) };
    };
    await ctx.setExtraHTTPHeaders({ ...s.person, 'x-humanctl-email': email });
    const feed = await hold('**/api/feed*');
    const boards = await hold('**/api/boards');
    const read = await hold('**/trip/read');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const [deny, lateBoards, lateRead] = await Promise.all([feed.response, boards.response, read.response]);
    await deny();
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.waitFor({ timeout: 3000 });
    expect(await field.count()).toBe(0);
    expect(await page.locator('body').textContent()).not.toContain(post.title);

    await ctx.setExtraHTTPHeaders(s.person);
    await retry.tap();
    await field.waitFor();
    for (const deliver of [lateBoards, lateRead]) {
      await deliver();
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      expect(await retry.count()).toBe(0);
      expect(await field.inputValue()).toBe(words);
    }
  } finally { await ctx.close(); }
}, 25_000);

it('keeps the reading position in a different thread when a reply succeeds late', async () => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const doc = { title: 'Trip notes', blocks: [{ type: 'text', text: 'Leave a picnic blanket by each table.\n\n'.repeat(40) }] };
    expect(s.cli(['post', '-', '--id', 'travel', '--workspace', 'picnic'], JSON.stringify(doc)).status).toBe(0);
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url);
    await page.getByRole('heading', { name: title, exact: true }).first().tap();
    const detail = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    const field = detail.locator('textarea');
    const send = detail.getByRole('button', { name: 'Send reply' });
    let pending: Route | undefined;
    await page.route('**/replies', (r) => { pending = r; }, { times: 1 });
    await field.fill('Leave a seat for the driver.');
    await send.tap();
    await expect.poll(() => !!pending).toBe(true);
    await page.goBack();
    await page.getByRole('heading', { name: doc.title, exact: true }).first().tap();
    await detail.getByText(doc.title, { exact: true }).first().waitFor();
    await field.fill(words);
    const scroll = (move: boolean) => detail.evaluate((el, move) => {
      const body = [...el.children].find((c) => c.scrollHeight > c.clientHeight + 150);
      if (!body) throw new Error('Expected a long thread');
      if (move) body.scrollTop = 42;
      return body.scrollTop;
    }, move);
    expect(await scroll(true)).toBe(42);
    await pending!.continue();
    await expect.poll(() => send.isEnabled()).toBe(true);
    expect(await field.inputValue()).toBe(words);
    expect(await scroll(false)).toBe(42);
  } finally { await ctx.close(); }
});
