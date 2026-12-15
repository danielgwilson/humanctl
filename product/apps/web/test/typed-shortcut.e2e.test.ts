// Cmd/Ctrl+Enter and Send should agree while a previous reply is on its way.
import type { Browser, Route } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice({ owner: { name: 'Taylor', voter: 'taylor' } });
  browser = await launch();
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

it.each(['Control', 'Meta'])('%s+Enter leaves the next reply alone until Send is enabled', async (modifier) => {
  const id = 'busy-' + modifier.toLowerCase();
  const doc = { title: 'Chart', blocks: [{ type: 'review', text: 'Check the range.' }] };
  expect(s.cli(['post', '-', '--id', id, '--workspace', 'reports'], JSON.stringify(doc)).status).toBe(0);
  const ctx = await signedIn(browser, s, 'laptop-797');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    await page.route('**/api/stream', (route) => route.abort());
    const post = `${s.url}/api/posts/agent-box/reports/${id}`;
    const writes: string[] = [];
    page.on('request', (req) => {
      if (req.url() === post + '/replies') writes.push(req.postDataJSON().text);
    });
    let release!: (r: Route) => void;
    const request = new Promise<Route>((resolve) => { release = resolve; });
    await page.route(post + '/replies', release, { times: 1 });
    await page.goto(`${s.url}/i/agent-box/reports/${id}`);
    const field = page.getByPlaceholder(/^Reply to /);
    const send = page.getByRole('button', { name: 'Send reply' });
    const first = 'Keep the chart.';
    const second = 'Add labels.\nUse the short names.';
    const shortcut = modifier + '+Enter';
    await field.fill(first);
    await send.click();
    const pending = await request;
    await field.press(shortcut);
    expect(await field.inputValue()).toBe('');
    await field.fill('Add labels.');
    await field.press('End');
    await field.press('Enter');
    await field.pressSequentially('Use the short names.');
    expect(await send.isDisabled()).toBe(true);
    await field.press(shortcut);
    await pending.continue();
    await expect.poll(() => send.isEnabled()).toBe(true);
    expect(await field.inputValue()).toBe(second);
    expect(writes).toEqual([first]);
    const stored = async () => {
      const result = await fetch(post, { headers: s.api });
      expect(result.status).toBe(200);
      const { replies } = await result.json() as { replies: { text: string }[] };
      return replies.map((r) => r.text);
    };
    expect(await stored()).toEqual([first]);
    await field.press(shortcut);
    await expect.poll(stored).toEqual([first, second]);
    expect(writes).toEqual([first, second]);
  } finally {
    await ctx.close();
  }
});
