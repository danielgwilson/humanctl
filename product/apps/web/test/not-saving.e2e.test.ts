// Keep a locally saved answer visible after a temporary failure. Offer Retry saving in All cards
// and Retry on the board. A permanent refusal restores the server's answer.

import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Browser, BrowserContext, Locator, Page, Route } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Claims', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Claims', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Ship it this week' },
  { id: 'c2', n: 2, title: 'Wait a day' },
] }] }] };

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
  for (const id of ['gs', 'gs-board', 'gs-board-400', 'gs-over', 'gs-live', 'gs-mem', 'gs-gone', 'gs-in', 'gs-rw']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  for (const id of ['st-a', 'st-b', 'gs-a', 'gs-b', 'gs-left', 'gs-direct', 'gs-retry', 'gs-round', 'gs-alt', 'gs-voter', 'gs-reopen', 'gs-reopen-retry']) {
    const name = id === 'st-a' ? 'Alpha' : id === 'st-b' ? 'Beta' : id;
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify({ meta: { title: name, voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name, judge: 'agree', items: [{ id: 'c1', n: 1, title: `${name} first claim` }, { id: 'c2', n: 2, title: `${name} second claim` }] }] }] }));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

function stored(boardId = 'gs'): string {
  const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
  try {
    return (db.prepare("SELECT v FROM votes WHERE board_id = ? AND card_id = 'c1'").get(boardId) as { v: string } | undefined)?.v ?? '';
  } finally {
    db.close();
  }
}

describe('All cards, a vote that does not save', () => {
  it('stays drawn under a banner with Retry saving, which sends it', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/gs?view=board`);
      await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
      const url = '**/api/boards/gs/votes/c1';
      await page.route(url, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }));
      const tile = page.locator('[data-card="c1"]');
      await tile.hover();
      await tile.getByRole('button', { name: 'Agree', exact: true }).click();
      // After four attempts, show the failure banner and keep the answer on the tile.
      const banner = page.locator('[data-slot="board-grid"] .board-grid-banner');
      await banner.waitFor({ timeout: 10_000 });
      expect(await banner.innerText()).toContain('Not saving to the board (local only). The last save failed (unavailable). Votes are kept in this browser. 1 change is waiting on this device and will save when the board reconnects.');
      expect(await tile.getByRole('button', { name: 'Agree', exact: true }).getAttribute('aria-pressed')).toBe('true');
      expect(stored()).toBe('');
      await page.unroute(url);
      await banner.getByRole('button', { name: 'Retry saving' }).click();
      await expect.poll(() => stored(), { timeout: 10_000 }).toBe('agree');
      await banner.waitFor({ state: 'detached', timeout: 5000 });
      expect(await tile.getByRole('button', { name: 'Agree', exact: true }).getAttribute('aria-pressed')).toBe('true');
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

/** Another device's answer on a card, under a write id of its own when `key` is given. */
async function deviceB(boardId: string, card: string, v: string, key?: string): Promise<void> {
  const r = await fetch(`${s.url}/api/boards/${boardId}/votes/${card}`, { method: 'PUT', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify({ v }) });
  if (r.status !== 200) throw new Error(`device b: ${r.status}`);
}

/** All cards: Agree on c1 kept under a 503, with the banner up; the server is answering again after. */
async function keptOnGrid(page: Page, boardId: string): Promise<Locator> {
  await page.goto(`${s.url}/taste/${boardId}?view=board`);
  await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
  const url = `**/api/boards/${boardId}/votes/c1`;
  await page.route(url, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable' }) }));
  const tile = page.locator('[data-card="c1"]');
  await tile.hover();
  await tile.getByRole('button', { name: 'Agree', exact: true }).click();
  const banner = page.locator('[data-slot="board-grid"] .board-grid-banner');
  await banner.waitFor({ timeout: 10_000 });
  await page.unroute(url);
  return banner;
}

describe('a local answer superseded or later accepted by the server', () => {
  it('another device answered it since: the next read, or Retry saving, draws theirs and the banner goes', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      const banner = await keptOnGrid(page, 'gs-over');
      await deviceB('gs-over', 'c1', 'disagree', 'device-b-1');
      // B's answer reaches the page live and its read already settles it; Retry saving does the same if it is first.
      await banner.getByRole('button', { name: 'Retry saving' }).click({ timeout: 1500 }).catch(() => undefined);
      await banner.waitFor({ state: 'detached', timeout: 5000 });
      const tile = page.locator('[data-card="c1"]');
      await expect.poll(() => tile.getByRole('button', { name: 'Disagree', exact: true }).getAttribute('aria-pressed')).toBe('true');
      expect(stored('gs-over')).toBe('disagree');
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('goes out on the next read once the server answers again, with no tap, and the banner goes', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      const banner = await keptOnGrid(page, 'gs-live');
      // A change on another card reaches the page live, and the page reads the board again.
      await deviceB('gs-live', 'c2', 'partly');
      await expect.poll(() => stored('gs-live'), { timeout: 10_000 }).toBe('agree');
      await banner.waitFor({ state: 'detached', timeout: 5000 });
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('a local answer with site storage blocked', () => {
  it('is held in the page\'s memory and goes out on the next read', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    // Site data blocked, as Chrome does it: reading localStorage or sessionStorage at all throws.
    await ctx.addInitScript(() => { for (const n of ['localStorage', 'sessionStorage']) Object.defineProperty(window, n, { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } }); });
    const page = await ctx.newPage();
    try {
      const banner = await keptOnGrid(page, 'gs-mem');
      await deviceB('gs-mem', 'c2', 'partly');
      await expect.poll(() => stored('gs-mem'), { timeout: 10_000 }).toBe('agree');
      await banner.waitFor({ state: 'detached', timeout: 5000 });
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('a local answer during navigation to another board', () => {
  const move = (page: Page, id: string): Promise<void> => page.evaluate((to) => {
    history.pushState(null, '', `/taste/${to}?view=board`);
    dispatchEvent(new PopStateEvent('popstate'));
  }, id);
  const copied = (page: Page, id: string) => page.waitForFunction((id) => {
    const copy = JSON.parse(localStorage.getItem('humanctl:board-copy:v1' + ':' + document.documentElement.dataset.humanctlProfile) ?? 'null') as { boardId: string } | null;
    return copy?.boardId === id;
  }, id, { timeout: 5000 });

  // Hold all matching requests, including live refreshes. Release them only after inspecting the intervening draw.
  const hold = async (page: Page, path: string) => {
    const held: Route[] = [];
    let released = false;
    const url = `${s.url}/api/boards/${path}`;
    await page.route(url, (route) => { if (released) return route.continue(); held.push(route); });
    return {
      pending: (count = 1) => expect.poll(() => held.length, { timeout: 5000 }).toBeGreaterThanOrEqual(count),
      release: async (refuse = false): Promise<void> => {
        released = true;
        await Promise.all(held.map(async (route) => {
          const done = page.waitForEvent('requestfinished', (r) => r === route.request());
          if (refuse) await route.fulfill({ status: 400, json: { error: 'refused' } });
          else await route.continue();
          await done;
        }));
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      },
    };
  };

  it('stays with its board: a card of the same id on the next board is drawn as its own', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      const banner = await keptOnGrid(page, 'gs-a');
      const tile = page.locator('[data-card="c1"]');
      const agree = tile.getByRole('button', { name: 'Agree', exact: true });
      await copied(page, 'gs-a');
      const readsA = await hold(page, 'gs-a');
      const readsB = await hold(page, 'gs-b');
      const save = await hold(page, 'gs-a/votes/c1');
      const writes: string[] = [];
      page.on('request', (r) => { if (r.url().includes('/votes/')) writes.push(new URL(r.url()).pathname); });
      // A route change must not bind the new board's handlers to the old board's buttons, even for one render.
      const mixed = await page.evaluateHandle(() => {
        const seen: string[] = [];
        new MutationObserver(() => {
          const title = document.querySelector('.board-grid-name')?.textContent;
          if (title && location.pathname !== `/taste/${title}`) seen.push(`${location.pathname} showing ${title}`);
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
        return seen;
      });
      await move(page, 'gs-b');
      await readsB.pending();
      expect(await page.evaluate(() => location.pathname)).toBe('/taste/gs-b');
      await page.locator('[data-slot="board-skeleton"]').waitFor({ timeout: 5000 });
      expect(await banner.count()).toBe(0);
      expect(await tile.count()).toBe(0);
      expect(await page.locator('[data-slot="board-controls"]').count()).toBe(0);
      for (const key of ['z', 'ArrowRight', 'r']) await page.keyboard.press(key);
      expect(await page.locator('[data-slot="board-results"]').count()).toBe(0);

      // Turn back before b lands. The copy predates the vote, but a still owns both the answer and the banner.
      await move(page, 'gs-a');
      await readsA.pending();
      await tile.getByText('gs-a first claim').waitFor({ timeout: 5000 });
      await banner.waitFor({ timeout: 5000 });
      expect(await agree.getAttribute('aria-pressed')).toBe('true');
      await readsB.release();
      expect(await tile.innerText()).toContain('gs-a first claim');
      expect(await agree.getAttribute('aria-pressed')).toBe('true');

      // This time b loads and replaces a's copy. The answer must also survive returning without a copy.
      await move(page, 'gs-b');
      await tile.getByText('gs-b first claim').waitFor({ timeout: 5000 });
      expect(await banner.count()).toBe(0);
      expect(await agree.getAttribute('aria-pressed')).toBe('false');
      await copied(page, 'gs-b');
      await move(page, 'gs-a');
      await readsA.pending(2);
      await page.locator('[data-slot="board-skeleton"]').waitFor({ timeout: 5000 });
      expect(await tile.count()).toBe(0);
      expect(writes).toEqual([]);
      await readsA.release();
      await save.pending();
      await banner.waitFor({ timeout: 5000 });
      expect(await agree.getAttribute('aria-pressed')).toBe('true');
      expect(await mixed.jsonValue()).toEqual([]);
      await save.release();
      await banner.waitFor({ state: 'detached', timeout: 5000 });
      expect(writes).toEqual(['/api/boards/gs-a/votes/c1']);
      expect([stored('gs-a'), stored('gs-b')]).toEqual(['agree', '']);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  const holdVote = async (page: Page, board: string, retry: boolean) => {
    const banner = retry ? await keptOnGrid(page, board) : null;
    const save = await hold(page, `${board}/votes/c1`);
    if (banner) await banner.getByRole('button', { name: 'Retry saving' }).click();
    else {
      await page.goto(`${s.url}/taste/${board}?view=board`);
      const tile = page.locator('[data-card="c1"]');
      await tile.hover();
      await tile.getByRole('button', { name: 'Agree', exact: true }).click();
    }
    await save.pending();
    return save;
  };

  for (const retry of [false, true]) {
    it(`a late refusal of the ${retry ? 'retried' : 'first'} vote leaves the next board's answer and undo intact`, async () => {
      const b = retry ? 'gs-retry' : 'gs-direct';
      await deviceB(b, 'c1', 'disagree');
      const ctx = await signedIn(browser, s, 'laptop-797');
      const page = await ctx.newPage();
      try {
        const tile = page.locator('[data-card="c1"]');
        const agree = tile.getByRole('button', { name: 'Agree', exact: true });
        const save = await holdVote(page, 'gs-left', retry);
        await move(page, b);
        await tile.getByText(`${b} first claim`).waitFor({ timeout: 5000 });
        await save.release(true);
        const after = await tile.getByRole('button', { name: 'Disagree', exact: true }).getAttribute('aria-pressed');
        await tile.hover();
        await agree.click();
        await expect.poll(() => stored(b)).toBe('agree');
        // SQLite may show Agree while its response is still in flight. Only the Undo confirms the final value.
        const undo = page.waitForResponse(r => r.url() === `${s.url}/api/boards/${b}/votes/c1` && r.request().postDataJSON().undo === true);
        await page.keyboard.press('z');
        expect((await undo).status()).toBe(200);
        expect([after, stored(b), stored('gs-left')]).toEqual(['true', 'disagree', '']);
      } finally {
        await ctx.close();
      }
    });

    it(`a stale refusal of a ${retry ? 'retried' : 'direct'} write preserves a newer offline vote after reopening`, async () => {
      const id = retry ? 'gs-reopen-retry' : 'gs-reopen';
      const ctx = await signedIn(browser, s, 'laptop-797');
      const page = await ctx.newPage();
      try {
        const old = await holdVote(page, id, retry);
        await copied(page, id);
        // Going through Taste unmounts the old writer. The next opening has a fresh writer and the same outbox.
        await page.evaluate(() => { history.pushState(null, '', '/taste'); dispatchEvent(new PopStateEvent('popstate')); });
        await page.locator('[data-slot="board-grid"]').waitFor({ state: 'detached', timeout: 5000 });
        const reads = await hold(page, id);
        await move(page, id);
        await reads.pending();
        const url = `${s.url}/api/boards/${id}/votes/c1`;
        const offline = (route: Route) => route.fulfill({ status: 503, json: { error: 'unavailable' } });
        await page.route(url, offline);
        const tile = page.locator('[data-card="c1"]');
        await tile.hover();
        await tile.getByRole('button', { name: 'Partly', exact: true }).click();
        const banner = page.locator('.board-grid-banner');
        await banner.waitFor({ timeout: 10_000 });
        await old.release(true);
        expect(stored(id)).toBe('');
        await page.unroute(url, offline);
        await reads.release();
        await expect.poll(() => stored(id), { timeout: 5000 }).toBe('partly');
        await banner.waitFor({ state: 'detached', timeout: 5000 });
      } finally {
        await ctx.close();
      }
    });
  }

  it('keeps pending votes and their undos with the voter who made them', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      const save = await hold(page, 'gs-voter/votes/c1');
      await page.goto(`${s.url}/taste/gs-voter?view=board`);
      const tile = page.locator('[data-card="c1"]');
      await tile.hover();
      await tile.getByRole('button', { name: 'Agree', exact: true }).click();
      await save.pending();
      // A refresh names a different voter on the same board, with no vote yet.
      await page.route('**/api/boards/gs-voter', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json() as object, voterId: 'another', title: 'Another voter' } });
      });
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await page.locator('.board-grid-name').filter({ hasText: 'Another voter' }).waitFor({ timeout: 5000 });
      expect(await tile.locator('[aria-pressed="true"]').count()).toBe(0);
      await save.release(true);
      await page.keyboard.press('z');
      await page.getByText('Nothing to undo.').waitFor({ timeout: 5000 });
      expect(stored('gs-voter')).toBe('');
    } finally {
      await ctx.close();
    }
  });

  it('returns to its pending vote, then keeps a newer edit when the original is refused', async () => {
    await deviceB('gs-alt', 'c1', 'disagree');
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      const save = await hold(page, 'gs-round/votes/c1');
      await page.goto(`${s.url}/taste/gs-round?view=board`);
      const tile = page.locator('[data-card="c1"]');
      const agree = tile.getByRole('button', { name: 'Agree', exact: true });
      await tile.hover();
      await agree.click();
      await save.pending();
      await move(page, 'gs-alt');
      await copied(page, 'gs-alt');
      expect(await tile.getByRole('button', { name: 'Disagree', exact: true }).getAttribute('aria-pressed')).toBe('true');
      await move(page, 'gs-round');
      await tile.getByText('gs-round first claim').waitFor({ timeout: 5000 });
      expect(await agree.getAttribute('aria-pressed')).toBe('true');
      await tile.hover();
      const partly = tile.getByRole('button', { name: 'Partly', exact: true });
      await partly.click();
      await save.release(true);
      await expect.poll(() => stored('gs-round')).toBe('partly');
      expect(await partly.getAttribute('aria-pressed')).toBe('true');
      expect(stored('gs-alt')).toBe('disagree');
    } finally {
      await ctx.close();
    }
  });
});

describe('the board, a vote that does not save', () => {
  const answerRefused = async (boardId: string, status: number): Promise<{ page: Page; ctx: BrowserContext; count: () => Promise<string> }> => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/${boardId}`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.route(`**/api/boards/${boardId}/votes/c1`, (route) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: status === 503 ? 'unavailable' : 'refused' }) }));
    await page.keyboard.press('ArrowRight');
    await page.getByText(/^#1 not saved/).waitFor({ timeout: 10_000 });
    await page.unroute(`**/api/boards/${boardId}/votes/c1`);
    const bar = page.locator('[data-slot="board-shell"] > [data-slot="nav-bar"]');
    return { page, ctx, count: async () => (await bar.innerText()).replace(/\s+/g, ' ') };
  };

  it('keeps the answer drawn with Retry on a failure that may still save; Retry sends it', async () => {
    const { page, ctx, count } = await answerRefused('gs-board', 503);
    try {
      // Keep displaying and counting the local vote.
      await page.waitForTimeout(600);
      expect(await count()).toMatch(/1 \/ 2/);
      expect(stored('gs-board')).toBe('');
      await page.getByRole('button', { name: 'Retry' }).click();
      await expect.poll(() => stored('gs-board'), { timeout: 10_000 }).toBe('agree');
      expect(await count()).toMatch(/1 \/ 2/);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('puts back what the server holds on a refusal, with no Retry', async () => {
    const { page, ctx, count } = await answerRefused('gs-board-400', 400);
    try {
      await expect.poll(count, { timeout: 5000 }).toMatch(/0 \/ 2/);
      expect(await page.getByRole('button', { name: 'Retry' }).count()).toBe(0);
      expect(stored('gs-board-400')).toBe('');
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('board read status', () => {
  const refused = (status: number, error: string) => (route: Route): Promise<void> => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error }) });

  it('No such board clears when the board is there again, with no reload', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.route('**/api/boards/gs-gone', refused(404, 'no such board'));
      await page.goto(`${s.url}/taste/gs-gone`);
      await page.getByText('No such board').waitFor({ timeout: 10_000 });
      await page.unroute('**/api/boards/gs-gone');
      // Any change on the server makes the page read again.
      await deviceB('gs-gone', 'c2', 'agree');
      await page.getByText('Ship it this week').first().waitFor({ timeout: 10_000 });
      expect(await page.getByText('No such board').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('the sign-in line clears when the page is signed in again elsewhere', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.route('**/api/boards/gs-in', refused(401, 'sign-in needed'));
      await page.goto(`${s.url}/taste/gs-in`);
      await page.getByText(/sign.?in/i).first().waitFor({ timeout: 10_000 });
      await page.unroute('**/api/boards/gs-in');
      await deviceB('gs-in', 'c2', 'agree');
      await page.getByText('Ship it this week').first().waitFor({ timeout: 10_000 });
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('a late read of the old board does not draw over the board the page moved to', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/st-a`);
      await page.getByText('Alpha first claim').first().waitFor({ timeout: 10_000 });
      // The next read of board a is held 2 s; the page moves to board b meanwhile.
      await page.route('**/api/boards/st-a', async (route) => { await new Promise((r) => { setTimeout(r, 2000); }); await route.continue(); });
      await deviceB('st-a', 'c2', 'agree');
      await page.waitForTimeout(300);
      await page.evaluate(() => { history.pushState(null, '', '/taste/st-b'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByText('Beta first claim').first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(2500);
      expect(await page.getByText('Beta first claim').count()).toBeGreaterThan(0);
      expect(await page.getByText('Alpha first claim').count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('pressing Z after the server rejects an undo', () => {
  it('keeps the step, so the next Z sends the undo again', async () => {
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/taste/gs-rw`);
      await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
      let puts = 0;
      // The answer goes through; every undo after it is refused.
      await page.route('**/api/boards/gs-rw/votes/c1', async (route) => {
        puts += 1;
        if (puts === 1) { await route.continue(); return; }
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'refused' }) });
      });
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => stored('gs-rw'), { timeout: 10_000 }).toBe('agree');
      await page.keyboard.press('z');
      await expect.poll(() => puts, { timeout: 10_000 }).toBe(2);
      await page.getByText(/^#1 not saved/).waitFor({ timeout: 10_000 });
      await page.keyboard.press('z');
      await expect.poll(() => puts, { timeout: 10_000 }).toBe(3);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});
