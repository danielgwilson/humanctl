// A read mark can settle after the stream has asked for a newer question.
// Drop the raced response, then fetch again without needing another event.
import type { Route } from 'playwright-core';
import { expect, it } from 'vitest';

import { launch, signedIn, startSlice } from './harness.ts';

function holdRoute() {
  let resolve!: (r: Route) => void;
  const promise = new Promise<Route>((accept) => { resolve = accept; });
  return { promise, resolve };
}

it('shows a reissued question even if a read mark invalidates its only refresh', async () => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const browser = await launch();
  const ctx = await signedIn(browser, s, 'phone-956');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    // Deliver just one signal by focus. No second change or poll can help.
    await page.route('**/api/stream', (r) => r.abort());
    const mark = holdRoute();
    await page.route('**/entrance/read', (r) => mark.resolve(r), { times: 1 });
    const put = (label: string) => {
      const spec = { title: 'Choose an entrance', blocks: [{ type: 'choices', question: 'Where?', options: [{ id: 'a', label }, { id: 'b', label: 'South' }] }] };
      expect(s.cli(['post', '-', '--id', 'entrance', '--workspace', 'visit'], JSON.stringify(spec)).status).toBe(0);
    };
    put('North');
    await page.goto(s.url + '/i/agent-box/visit/entrance');
    const strip = page.locator('[data-slot="answer-strip"]');
    await strip.getByRole('button', { name: 'North' }).waitFor();
    const marked = await Promise.race([mark.promise, page.waitForTimeout(6500).then(() => null)]);
    if (!marked) throw new Error('automatic read mark missing');
    const receipt = await marked.fetch();
    expect(receipt.ok()).toBe(true);
    put('Garden');
    const feed = holdRoute();
    await page.route('**/api/feed?*', (r) => feed.resolve(r), { times: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const refresh = await Promise.race([feed.promise, page.waitForTimeout(3000).then(() => null)]);
    if (!refresh) throw new Error('focus read missing');
    const replacement = await refresh.fetch();
    expect(await replacement.text()).toContain('Garden');
    const settled = page.waitForResponse('**/entrance/read');
    await marked.fulfill({ response: receipt });
    await (await settled).finished();
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await refresh.fulfill({ response: replacement });
    await strip.getByRole('button', { name: 'Garden' }).waitFor({ timeout: 3000 });
    expect(await strip.getByRole('button', { name: 'North' }).count()).toBe(0);
  } finally {
    await ctx.close();
    await browser.close();
    await s.close();
  }
});

it('a refused Save cannot restore an earlier question over a live replacement', async () => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const browser = await launch();
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.route('**/api/stream', (r) => r.abort());
    const save = holdRoute();
    await page.route('**/entrance/marks', (r) => save.resolve(r), { times: 1 });
    const put = (title: string) => {
      const spec = { title, blocks: [{ type: 'choices', question: title, options: [{ id: 'a', label: 'North' }, { id: 'b', label: 'South' }] }] };
      expect(s.cli(['post', '-', '--id', 'entrance', '--workspace', 'visit'], JSON.stringify(spec)).status).toBe(0);
    };
    put('Which gate for Friday?');
    await page.goto(s.url);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const pending = await Promise.race([save.promise, page.waitForTimeout(5000).then(() => null)]);
    if (!pending) throw new Error('missing Save request');
    put('Which gate for Sunday?');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const card = page.locator('[data-slot="post-card"]:visible').first();
    await expect.poll(() => card.innerText()).toContain('Sunday');
    await pending.fulfill({ status: 503, json: { ok: false, error: 'offline' } });
    await page.getByText(/Not saved/).first().waitFor();
    expect(await card.innerText()).toContain('Sunday');
    expect(await card.innerText()).not.toContain('Friday');
  } finally {
    await ctx.close();
    await browser.close();
    await s.close();
  }
});
