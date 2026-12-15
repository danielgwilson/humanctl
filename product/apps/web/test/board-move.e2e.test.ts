// Keep a pending write on its original board during navigation. A card with the same ID on the next
// board must show its own comment bar while the write finishes (busy.ts).

import type { Browser, Page, Route } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const board = (title: string) => ({ meta: { title, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'c1', n: 1, title: `${title}: the first claim` },
] }] }] });

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['move-a', 'move-b', 'private-a', 'public-b', 'new-reader', 'round-trip', 'copied', 'tap-a', 'tap-b', 'tap-hidden']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(board(id)));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  const headers = { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' };
  const two = board('copy-index');
  two.sections[0]!.families[0]!.items.push({ id: 'c2', n: 2, title: 'The next claim' });
  expect(s.cli(['boards', 'put', '-', '--id', 'copy-index'], JSON.stringify(two)).status).toBe(0);
  expect((await fetch(`${s.url}/api/boards/copy-index/votes/c1`, { method: 'PUT', headers, body: JSON.stringify({ v: 'agree' }) })).status).toBe(200);
  for (const id of ['private-a', 'public-b', 'copied']) {
    const pins = [{ n: 1, text: `Only on ${id}`, t: new Date().toISOString() }];
    expect((await fetch(`${s.url}/api/boards/${id}/pins/c1`, { method: 'PUT', headers, body: JSON.stringify({ pins, op: 'add', pin: 1 }) })).status).toBe(200);
  }
  for (const boardId of ['private-a', 'tap-hidden']) {
    expect((await fetch(`${s.url}/api/hidden`, { method: 'POST', headers, body: JSON.stringify({ scope: 'board', boardId, hidden: true }) })).status).toBe(200);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const noteOn = async (boardId: string): Promise<string> => {
  const b = (await (await fetch(`${s.url}/api/boards/${boardId}`, { headers: s.api })).json()) as { cardList: Array<{ id: string; note: string | null }> };
  return b.cardList.find((c) => c.id === 'c1')?.note ?? '';
};

/** Hold the save until the next board or voter is on screen. */
async function holdSave(page: Page, boardId: string): Promise<() => Promise<void>> {
  let arrived!: (route: Route) => void;
  const pending = new Promise<Route>((resolve) => { arrived = resolve; });
  await page.route(`**/api/boards/${boardId}/pins/c1*`, arrived, { times: 1 });
  return async () => {
    const route = await pending;
    const done = page.waitForEvent('requestfinished', (r) => r === route.request());
    await route.fulfill({ status: 503, json: { ok: false, error: 'fixture refusal' } });
    await done;
    await painted(page);
  };
}

const painted = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

it('a delayed drawer answer cannot vote on a same-ID card after a board change', async () => {
  const ctx = await signedIn(browser, s, 'phone-956');
  const page = await ctx.newPage();
  try {
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/votes/')) sent.push(`${new URL(r.url()).pathname} ${(r.postDataJSON() as { v: string }).v}`);
    });
    await page.clock.install();
    await page.goto(`${s.url}/taste/tap-a`);
    await page.getByRole('group', { name: /^tap-a: the first claim/ }).tap();
    const answer = page.locator('.board-details-answers').getByRole('button', { name: 'Agree', exact: true });
    await answer.waitFor();
    // The drawer normally waits 280 ms for its close. Keep that timer paused until b's card has arrived.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await answer.tap({ timeout: 5000 });
    await page.evaluate(() => { history.pushState(null, '', '/taste/tap-b'); dispatchEvent(new PopStateEvent('popstate')); });
    await page.getByText('tap-b: the first claim', { exact: true }).first().waitFor({ timeout: 5000 });
    await page.clock.runFor(1500);
    await page.clock.resume();
    await painted(page);
    expect(sent).toEqual([]);
    // The same button path still works when the card stays put.
    await page.getByRole('group', { name: /^tap-b: the first claim/ }).tap({ timeout: 5000 });
    const saved = page.waitForResponse(`${s.url}/api/boards/tap-b/votes/c1`);
    await page.locator('.board-details-answers').getByRole('button', { name: 'Disagree' }).tap();
    expect((await saved).status()).toBe(200);
    expect(sent).toEqual(['/api/boards/tap-b/votes/c1 disagree']);
  } finally {
    await ctx.close();
  }
});

it('a drawer answer still saves on its own card when Hidden switches off', async () => {
  const ctx = await signedIn(browser, s, 'phone-956');
  const page = await ctx.newPage();
  try {
    await page.clock.install();
    await page.goto(`${s.url}/taste/tap-hidden`);
    const locked = page.getByText('This board is hidden');
    await locked.waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: /^Show$/ }).first().tap();
    await page.getByRole('group', { name: /^tap-hidden: the first claim/ }).tap();
    const answer = page.locator('.board-details-answers').getByRole('button', { name: 'Agree', exact: true });
    await answer.waitFor();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await answer.tap({ timeout: 5000 });
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      Reflect.deleteProperty(document, 'hidden');
    });
    await locked.waitFor({ timeout: 5000 });
    const saved = page.waitForResponse(`${s.url}/api/boards/tap-hidden/votes/c1?hidden=1`, { timeout: 5000 });
    await page.clock.runFor(1500);
    expect((await saved).status()).toBe(200);
    const read = await fetch(`${s.url}/api/boards/tap-hidden?hidden=1`, { headers: s.api });
    expect((await read.json() as { cardList: Array<{ vote: string }> }).cardList[0]?.vote).toBe('agree');
    expect(await locked.isVisible()).toBe(true);
  } finally {
    await ctx.close();
  }
});

describe('a refused read while editing a comment', () => {
  it('keeps a suspended field on the second card of a device copy without sending on recovery', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/copy-index`);
      await page.waitForFunction(() => localStorage.getItem('humanctl:board-copy:v1' + ':' + document.documentElement.dataset.humanctlProfile)?.includes('copy-index'), null, { timeout: 5000 });
      let refuse!: () => void;
      const hold = new Promise<void>((resolve) => { refuse = resolve; });
      let resumed = false;
      let puts = 0;
      await page.route('**/api/boards/copy-index/pins/*', (r) => { puts++; return r.abort(); });
      await page.route('**/api/boards/copy-index', async (route) => {
        if (resumed) return route.continue();
        await hold;
        await route.fulfill({ status: 401, json: { ok: false, error: 'temporary refusal' } });
      });
      await page.reload();
      const next = page.getByText('The next claim', { exact: true }).first();
      await next.waitFor({ timeout: 5000 });
      const field = page.getByPlaceholder('Comment on this card');
      await field.fill('Still typing on the second card');
      refuse();
      await page.getByText(/Signed out/).first().waitFor({ timeout: 5000 });
      resumed = true;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await next.waitFor({ timeout: 5000 });
      await painted(page);
      expect(puts).toBe(0);
      expect(await field.inputValue()).toBe('Still typing on the second card');
      await field.clear();
    } finally {
      await ctx.close();
    }
  });

  for (const path of [[], ['move-b'], ['move-b', 'new-reader']]) {
    it(`restores words only in the same opening when a queued refresh signs back in after ${path.length} board changes`, async () => {
      const ctx = await signedIn(browser, s, 'laptop-797');
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/taste/new-reader`);
        const field = page.getByPlaceholder('Comment on this card');
        await field.fill('Only in this opening');
        const held: Route[] = [];
        const writes: string[] = [];
        page.on('request', (r) => { if (r.url().includes('/pins/')) writes.push(r.method()); });
        await page.route('**/api/boards', (route) => { if (held.length < 2) held.push(route); else return route.continue(); });
        // The second focus queues another refresh behind the first in useLive.
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect.poll(() => held.length).toBe(1);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await held[0]!.fulfill({ status: 401, json: { ok: false, error: 'signed out' } });
        await expect.poll(() => held.length).toBe(2);
        await page.getByText(/Signed out/).first().waitFor({ timeout: 5000 });
        for (const id of path) {
          await page.evaluate((id) => { history.pushState(null, '', `/taste/${id}`); dispatchEvent(new PopStateEvent('popstate')); }, id);
          await painted(page);
        }
        expect(await field.count()).toBe(0);
        await held[1]!.continue();
        await page.getByText(`${path.at(-1) ?? 'new-reader'}: the first claim`).first().waitFor({ timeout: 5000 });
        expect(await field.inputValue()).toBe(path.length ? '' : 'Only in this opening');
        expect(writes).toEqual([]);
        await field.clear();
      } finally {
        await ctx.close();
      }
    });
  }

  for (const status of [401, 404]) {
    it(`suspends on ${status} until a successful read, and keeps words only for the same voter`, async () => {
      const ctx = await signedIn(browser, s, 'laptop-797');
      const page = await ctx.newPage();
      try {
        const url = `${s.url}/api/boards/new-reader`;
        await page.goto(`${s.url}/taste/new-reader`);
        const field = page.getByPlaceholder('Comment on this card');
        await field.fill('Still typing');
        const writes: string[] = [];
        page.on('request', (r) => { if (r.url().includes('/pins/')) writes.push(r.method()); });
        let code = status;
        let changed = false;
        await page.route(url, async (route) => {
          if (code !== 200) { await route.fulfill({ status: code, json: { ok: false, error: 'temporary refusal' } }); return; }
          if (!changed) { await route.continue(); return; }
          const response = await route.fetch();
          await route.fulfill({ response, json: { ...await response.json() as object, voterId: 'other-voter' } });
        });
        const refresh = async (n: number): Promise<void> => {
          code = n;
          const read = page.waitForResponse((r) => r.url() === url && r.status() === n);
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await (await read).finished();
          await painted(page);
        };
        await refresh(status);
        await field.waitFor({ state: 'detached', timeout: 5000 });
        await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        await refresh(503);
        expect(await field.count()).toBe(0);
        await refresh(200);
        expect(await field.inputValue()).toBe('Still typing');
        await refresh(status);
        changed = true;
        await refresh(200);
        expect(await field.inputValue()).toBe('');
        await field.fill('Unconfirmed voter');
        await refresh(status);
        await page.evaluate(() => { history.pushState(null, '', '/taste/move-b'); dispatchEvent(new PopStateEvent('popstate')); });
        await page.getByText('move-b: the first claim').first().waitFor();
        expect(await field.inputValue()).toBe('');
        expect(writes).toEqual([]);
      } finally {
        await ctx.close();
      }
    });
  }

  it('does not send a held draft on pagehide after the app loses sign-in on a list read', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/new-reader`);
      await page.getByPlaceholder('Comment on this card').fill('Still typing');
      const writes: string[] = [];
      page.on('request', (r) => { if (r.url().includes('/pins/')) writes.push(r.method()); });
      await page.route('**/api/boards', (route) => route.fulfill({ status: 401, json: { ok: false, error: 'signed out' } }));
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByText(/Signed out/).first().waitFor({ timeout: 5000 });
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await painted(page);
      expect(writes).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});

describe('words in the comment bar when the page moves to another board', () => {
  it('keeps the old thread off the new board after Hidden turns off and the old write fails', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/private-a`);
      await page.getByRole('button', { name: 'Show', exact: true }).first().click();
      await page.getByText('Only on private-a').first().waitFor();
      const refuse = await holdSave(page, 'private-a');
      const field = page.getByPlaceholder('Comment on this card');
      await field.fill('New on private-a');
      await page.evaluate(() => { history.pushState(null, '', '/taste/public-b'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByText('Only on public-b').first().waitFor();
      const off = page.waitForResponse((r) => r.url() === `${s.url}/api/boards/public-b` && r.status() === 200);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
        Reflect.deleteProperty(document, 'hidden');
      });
      await (await off).finished();
      await painted(page);
      await refuse();
      expect(await page.locator('[data-slot="card-comments"] .reply-bubble').allTextContents()).toEqual(['Only on public-b']);
      expect(await field.inputValue()).toBe('');
      expect(await page.getByText(/fixture refusal/).count()).toBe(0);
      expect(await noteOn('public-b')).toBe('Only on public-b');
    } finally {
      await ctx.close();
    }
  });

  it('keeps the thread from the device copy after moving in place and failing to save before a live read', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/copied`);
      await page.waitForFunction(() => localStorage.getItem('humanctl:board-copy:v1' + ':' + document.documentElement.dataset.humanctlProfile)?.includes('Only on copied'), null, { timeout: 5000 });
      await page.evaluate(() => { history.pushState(null, '', '/taste/missing'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByText('No such board').first().waitFor();
      await page.route('**/api/boards/copied', (route) => route.abort('connectionrefused'));
      await page.goBack();
      await page.getByText('Only on copied').first().waitFor();
      const refuse = await holdSave(page, 'copied');
      const field = page.getByPlaceholder('Comment on this card');
      await field.fill('Unsent');
      await page.getByRole('button', { name: 'Send reply' }).click();
      await refuse();
      await expect.poll(() => field.inputValue()).toBe('Unsent');
      expect(await page.locator('[data-slot="card-comments"] .reply-bubble').allTextContents()).toEqual(['Only on copied']);
      await field.clear();
    } finally {
      await ctx.close();
    }
  });

  it('uses the fresh thread on returning to the original board before a refused save lands', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/round-trip`);
      const refuse = await holdSave(page, 'round-trip');
      const field = page.getByPlaceholder('Comment on this card');
      await field.fill('Old draft');
      await page.evaluate(() => { history.pushState(null, '', '/taste/move-b'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByText('move-b: the first claim').first().waitFor();
      const headers = { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' };
      const pins = [{ n: 1, text: 'From another device', t: new Date().toISOString() }];
      expect((await fetch(`${s.url}/api/boards/round-trip/pins/c1`, { method: 'PUT', headers, body: JSON.stringify({ pins, op: 'add', pin: 1 }) })).status).toBe(200);
      await page.goBack();
      await page.getByText('From another device').first().waitFor({ timeout: 5000 });
      await field.fill('Current draft');
      await refuse();
      expect(await field.inputValue()).toBe('Current draft');
      expect(await page.locator('[data-slot="card-comments"] .reply-bubble').allTextContents()).toEqual(['From another device']);
      await field.clear();
    } finally {
      await ctx.close();
    }
  });

  it('never restores a refused draft for a different voter on the same board and card', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/new-reader`);
      const field = page.getByPlaceholder('Comment on this card');
      await field.fill('First voter only');
      const refuse = await holdSave(page, 'new-reader');
      const sent = page.waitForRequest('**/api/boards/new-reader/pins/c1');
      await page.getByRole('button', { name: 'Send reply' }).click();
      await sent;
      await page.route('**/api/boards/new-reader', async (route) => {
        const response = await route.fetch();
        const view = await response.json() as object;
        await route.fulfill({ response, json: { ...view, voterId: 'other-voter', spec: board('Second voter') } });
      });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.getByText('Second voter: the first claim', { exact: true }).first().waitFor();
      await refuse();
      expect(await field.inputValue()).toBe('');
      expect(await page.getByText(/First voter only|fixture refusal/).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  });

  it('are sent to their own board; the same card id there draws its own bar', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/move-a`);
      const note = page.getByPlaceholder('Comment on this card');
      await note.waitFor({ timeout: 10_000 });
      // Board a's comment save is held 2 s, so it is still out when board b draws.
      await page.route('**/api/boards/move-a/pins/c1', async (route) => { await new Promise((r) => { setTimeout(r, 2000); }); await route.continue(); });
      await note.click();
      await page.keyboard.type('Only on board a');
      // The page's router, no reload: the board screen moves to board b in place, which sends a's words as a comment at once.
      await page.evaluate(() => { history.pushState(null, '', '/taste/move-b'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByText('move-b: the first claim').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(500);
      expect(await page.getByPlaceholder('Comment on this card').inputValue()).toBe('');
      await expect.poll(() => noteOn('move-a'), { timeout: 8000 }).toBe('Only on board a');
      expect(await noteOn('move-b')).toBe('');
      expect(await page.getByPlaceholder('Comment on this card').inputValue()).toBe('');
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
