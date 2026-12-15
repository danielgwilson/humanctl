// The server took the first answer, but neither its receipt nor the live update reached the page.
// A manual retry gets that answer back, even when the person has changed it since.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice({ owner: { name: 'Sam', voter: 'sam' } });
  browser = await launch();
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

async function dropReceipt(page: Page, id: string, failure: 'abort' | 'partial' | 'gateway' = 'abort') {
  const doc = { title: 'Tree for the garden?', blocks: [{ type: 'choices', question: 'Which tree?', options: [{ id: 'oak', label: 'Oak' }, { id: 'ash', label: 'Ash' }] }] };
  expect(s.cli(['post', '-', '--id', id, '--workspace', 'garden'], JSON.stringify(doc)).status).toBe(0);
  await page.route('**/api/stream', (route) => route.abort());
  const keys: Array<string | undefined> = [];
  await page.route(`**/api/posts/agent-box/garden/${id}/answer`, async (route) => {
    const response = await route.fetch();
    keys.push(route.request().headers()['idempotency-key']);
    if (keys.length > 1) await route.fulfill({ response });
    else if (failure === 'partial') await route.fulfill({ response, body: '{"ok":' });
    else if (failure === 'gateway') await route.fulfill({ status: 504, json: { error: 'gateway timeout' } });
    else await route.abort();
  });
  return () => {
    expect(keys[0]).toBeTruthy();
    expect(keys).toEqual([keys[0], keys[0]]);
    // Changing the request id here would record the edit as another answer, even on a conflict.
    const db = new DatabaseSync(path.join(s.data, 'humanctl.sqlite'), { readOnly: true });
    try {
      const key = `post:agent-box/garden/${id}`;
      expect(db.prepare('SELECT 1 FROM replies WHERE item_key = ?').get(key)).toBeUndefined();
      return db.prepare('SELECT choice_id, note, outcome FROM answers WHERE ask_key = ?').all(key);
    } finally {
      db.close();
    }
  };
}

it.each([
  { id: 'same', size: 'laptop-797', edited: false, choice: false, failure: 'abort' },
  { id: 'edited', size: 'laptop-669', edited: true, choice: false, failure: 'abort' },
  { id: 'partial', size: 'phone-956', edited: true, choice: true, failure: 'partial' },
  { id: 'timeout', size: 'phone-956', edited: false, choice: true, failure: 'gateway' },
] as const)('retries an answer from the open post ($id)', async ({ id, size, edited, choice, failure }) => {
  const ctx = await signedIn(browser, s, size);
  try {
    const page = await ctx.newPage();
    const stored = await dropReceipt(page, id, failure);
    await page.goto(`${s.url}/i/agent-box/garden/${id}`);
    const field = page.getByPlaceholder(/^Reply to /);
    const send = page.locator('[data-slot="answer-strip"]').getByRole('button', { name: choice ? 'Oak' : 'Send reply' });
    const press = size === 'phone-956' ? 'tap' : 'click';
    await field.fill('By the pond');
    await send[press]();
    await page.getByRole('status').filter({ hasText: "Couldn't confirm your answer" }).waitFor({ timeout: 5000 });
    expect(await field.inputValue()).toBe('By the pond');
    if (edited) await field.fill('By the path');
    await send[press]();
    await page.locator('[data-variant="open"] [data-slot="settled-answer"]').filter({ hasText: 'By the pond' }).waitFor({ timeout: 5000 });
    expect(stored()).toEqual([{ choice_id: choice ? 'oak' : null, note: 'By the pond', outcome: 'held' }]);
    await page.getByRole('status').filter({ hasText: edited ? 'Only your first answer was saved' : 'Answer saved' }).waitFor({ timeout: 5000 });
    expect(await field.inputValue()).toBe(edited ? 'By the path' : '');
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain('By the path');
  } finally {
    await ctx.close();
  }
});

it('never announces success for an edited choice on the feed', async () => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const page = await ctx.newPage();
    const stored = await dropReceipt(page, 'row');
    await page.goto(s.url);
    const row = page.locator('[data-variant="row"][data-id="post:agent-box/garden/row"]');
    await row.getByRole('button', { name: 'Oak' }).tap();
    await page.getByRole('status').filter({ hasText: "Couldn't confirm your answer" }).waitFor({ timeout: 5000 });
    // The animated line announces success before the settled answer replaces it.
    const messages = await row.evaluateHandle((el) => {
      const heard: string[] = [];
      new MutationObserver(() => {
        const status = el.querySelector('[role="status"]')?.textContent;
        if (status) heard.push(status);
      }).observe(el, { subtree: true, childList: true, characterData: true });
      return heard;
    });
    await row.getByRole('button', { name: 'Ash' }).tap();
    await row.locator('[data-slot="settled-answer"]').filter({ hasText: 'You chose Oak' }).waitFor({ timeout: 5000 });
    expect(stored()).toEqual([{ choice_id: 'oak', note: null, outcome: 'held' }]);
    expect(await messages.jsonValue()).toContain('Sending Ash');
    expect(await messages.jsonValue()).not.toContain('Answer sent');
    await page.getByRole('status').filter({ hasText: 'Only your first answer was saved' }).waitFor({ timeout: 5000 });
  } finally {
    await ctx.close();
  }
});

it('keeps a second Enter from posting an answer as a reply before its receipt arrives', async () => {
  const ctx = await signedIn(browser, s, 'phone-956');
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  try {
    const page = await ctx.newPage();
    const doc = { title: 'Where should the sign go?', blocks: [{ type: 'question', text: 'Which entrance?' }] };
    expect(s.cli(['post', '-', '--id', 'entrance', '--workspace', 'garden'], JSON.stringify(doc)).status).toBe(0);
    const replies: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/replies')) replies.push(r.url()); });
    await page.route('**/entrance/answer', async (r) => {
      const response = await r.fetch();
      await held;
      await r.fulfill({ response });
    });
    await page.goto(s.url + '/i/agent-box/garden/entrance');
    const field = page.getByPlaceholder(/^Reply to /);
    await field.fill('West gate');
    await field.press('Control+Enter');
    await page.locator('[data-variant="open"] [data-slot="settled-answer"]').filter({ hasText: 'West gate' }).waitFor({ timeout: 7000 });
    expect(await page.getByRole('button', { name: 'Send reply', exact: true }).last().isDisabled()).toBe(true);
    await field.press('Control+Enter');
    expect(await field.inputValue()).toBe('West gate');
    release();
    await expect.poll(() => field.inputValue()).toBe('');
    expect(replies).toEqual([]);
  } finally {
    release();
    await ctx.close();
  }
});
