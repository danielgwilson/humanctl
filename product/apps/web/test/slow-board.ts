// The board chunk on a slow network (heavy: a real browser, throttled through CDP). A throwaway server with one
// board; Chrome throttled to about 400 kbit/s with 300 ms of latency. Four cases:
//   1. A direct link to the board: the loading shell shows, then the board's card.
//   2. From Taste with the idle prefetch off (Save-Data): the loading shell shows, then the board.
//   3. From Taste after the idle prefetch has fetched the chunk: no loading shell, the board at once.
//   4. The chunk request is dropped: the message and Try again show, and Try again (a reload) loads the board.
// Also checks that the first load of the feed does not fetch the board chunk before the browser is idle.
//
//   npm run slow -w @humanctl/web

import type { BrowserContext, Page } from 'playwright-core';

import { launch, signedIn, startSlice } from './harness.ts';

const BOARD = { meta: { title: 'Slow board', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Plans', why: 'What ships this week.', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it this week' }] }] }] };
const SHELL = '[data-slot="board-skeleton"]';
const CARD = '[data-slot="board-card"]';

const s = await startSlice();
const browser = await launch();
const failures: string[] = [];
const ok = (cond: boolean, what: string): void => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failures.push(what); };

async function throttle(ctx: BrowserContext, page: Page): Promise<void> {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 50_000, uploadThroughput: 50_000 });
}

async function open(saveData: boolean): Promise<{ ctx: BrowserContext; page: Page; chunks: string[]; errors: string[] }> {
  const ctx = await signedIn(browser, s, 'phone-956');
  if (saveData) await ctx.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g' } }));
  const page = await ctx.newPage();
  const chunks: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => { if (/\/assets\/board-.*\.js/.test(r.url())) chunks.push(r.url()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, chunks, errors };
}

try {
  const put = s.cli(['boards', 'put', '-', '--id', 'b1'], JSON.stringify(BOARD));
  if (put.status !== 0) throw new Error(`boards put: ${put.err}`);

  // 1. Direct link.
  {
    const { ctx, page, errors } = await open(false);
    await throttle(ctx, page);
    await page.goto(`${s.url}/taste/b1`, { waitUntil: 'commit' });
    await page.locator(SHELL).waitFor({ state: 'attached', timeout: 30_000 });
    ok(true, 'direct link: the loading shell shows');
    await page.locator(CARD).first().waitFor({ timeout: 60_000 });
    ok(await page.locator(SHELL).count() === 0, 'direct link: the board replaces the shell');
    ok(errors.length === 0, `direct link: no page errors ${errors.join('; ')}`);
    await ctx.close();
  }

  // 2. Taste, prefetch off.
  {
    const { ctx, page, chunks, errors } = await open(true);
    await throttle(ctx, page);
    await page.goto(`${s.url}/taste`);
    await page.getByText('Slow board').first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(3000);
    ok(chunks.length === 0, 'taste with Save-Data: the board chunk is not prefetched');
    await page.getByText('Slow board').first().click();
    await page.locator(SHELL).waitFor({ state: 'attached', timeout: 30_000 });
    ok(true, 'taste, no prefetch: the loading shell shows');
    await page.locator(CARD).first().waitFor({ timeout: 60_000 });
    ok(chunks.length === 1, 'taste, no prefetch: the chunk was fetched once, on open');
    ok(errors.length === 0, `taste, no prefetch: no page errors ${errors.join('; ')}`);
    await ctx.close();
  }

  // 3. Taste, prefetched while idle.
  {
    const { ctx, page, chunks, errors } = await open(false);
    await throttle(ctx, page);
    const arrived = page.waitForResponse((r) => /\/assets\/board-.*\.js/.test(r.url()), { timeout: 60_000 });
    await page.goto(`${s.url}/taste`);
    await page.getByText('Slow board').first().waitFor({ timeout: 60_000 });
    await (await arrived).finished();
    await page.waitForTimeout(1500);
    ok(chunks.length === 1, 'taste: the idle prefetch fetched the board chunk once');
    // Opening asks again, and the answer comes from the HTTP cache the prefetch filled (CDP: no bytes on the wire).
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    const urls = new Map<string, string>();
    const cached = new Set<string>();
    cdp.on('Network.requestWillBeSent', (e) => { urls.set(e.requestId, e.request.url); });
    cdp.on('Network.requestServedFromCache', (e) => { cached.add(e.requestId); });
    cdp.on('Network.responseReceived', (e) => { if (e.response.fromDiskCache || e.response.fromPrefetchCache) cached.add(e.requestId); });
    cdp.on('Network.loadingFinished', (e) => { if (e.encodedDataLength === 0) cached.add(e.requestId); });
    await page.getByText('Slow board').first().click();
    await page.locator(CARD).first().waitFor({ timeout: 10_000 });
    const reopened = [...urls].filter(([, u]) => /\/assets\/board-.*\.js/.test(u)).map(([id]) => id);
    ok(reopened.length >= 1 && reopened.every((id) => cached.has(id)), `taste, prefetched: opening took the chunk from the cache (${reopened.length} requests)`);
    ok(errors.length === 0, `taste, prefetched: no page errors ${errors.join('; ')}`);
    await ctx.close();
  }

  // 4. The chunk request fails: the page stays up with a message and Try again, and the retry loads the board.
  {
    const { ctx, page, chunks, errors } = await open(true);
    let refused = 0;
    await page.route(/\/assets\/board-.*\.js/, (route) => { if (refused < 1) { refused += 1; return route.abort('connectionreset'); } return route.continue(); });
    await page.goto(`${s.url}/taste`);
    await page.getByText('Slow board').first().click();
    await page.locator('[data-slot="notice"]').waitFor({ state: 'attached', timeout: 30_000 });
    ok(await page.getByText('The board did not load').count() === 1, 'chunk refused: the message shows, the page stays up');
    ok(await page.locator('[data-slot="tab-bar"]').count() > 0, 'chunk refused: the tab rail is still there');
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.locator(CARD).first().waitFor({ timeout: 60_000 });
    ok(refused === 1 && chunks.length >= 2, 'chunk refused: Try again reloaded, requested the chunk again, and the board appeared');
    ok(errors.length === 0, `chunk refused: no uncaught page errors ${errors.join('; ')}`);
    await ctx.close();
  }

  // 5. The idle prefetch's request fails, then the network is back and the board is opened.
  {
    const { ctx, page, chunks, errors } = await open(false);
    let refused = 0;
    await page.route(/\/assets\/board-.*\.js/, (route) => { if (refused < 1) { refused += 1; return route.abort('connectionreset'); } return route.continue(); });
    await page.goto(`${s.url}/taste`);
    await page.getByText('Slow board').first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(3000);
    ok(refused === 1, 'failed prefetch: the idle prefetch asked for the chunk and was refused');
    await page.getByText('Slow board').first().click();
    const board = await page.locator(CARD).first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
    ok(board, 'failed prefetch: the board opens on the recovered network');
    ok(chunks.length >= 2, `failed prefetch: opening asked for the chunk again (${chunks.length} requests)`);
    ok(errors.length === 0, `failed prefetch: no uncaught page errors ${errors.join('; ')}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await s.close();
}
if (failures.length) { console.error(`${failures.length} failed`); process.exit(1); }
console.log('slow-board: all passed');
