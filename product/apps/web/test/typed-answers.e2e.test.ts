// The field stays editable while the server accepts an answer. Hold only the receipt.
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

it.each([
  ['phone-800', 'reduce'],
  ['laptop-797', 'reduce'],
  ['phone-800', 'no-preference'],
  ['laptop-797', 'no-preference'],
] as const)('Add condition keeps leading digits out of answer shortcuts (%s, %s)', async (size, reducedMotion) => {
  const id = 'minutes-' + size + '-' + reducedMotion;
  const doc = { title: id, blocks: [{ type: 'choices', question: 'Which format?', options: [{ id: 'group', label: 'Group' }, { id: 'pairs', label: 'Pairs' }] }] };
  const put = s.cli(['post', '-', '--id', id, '--workspace', 'plans'], JSON.stringify(doc));
  expect(put.status, put.err).toBe(0);
  const ctx = await signedIn(browser, s, size);
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await page.emulateMedia({ reducedMotion });
    const writes: string[] = [];
    page.on('request', r => { if (/\/(answer|replies)$/.test(r.url())) writes.push(r.url()); });
    await page.goto(s.url);
    const add = page.locator(`[data-variant="row"][data-id="post:agent-box/plans/${id}"]`).getByRole('button', { name: 'Add condition' });
    if (size === 'phone-800') await add.tap();
    else await add.click();
    const strip = page.locator('[data-slot="answer-strip"]');
    const field = strip.getByRole('textbox');
    await field.waitFor();
    // Send keystrokes to the document. Targeting the field would mask a failed focus.
    const note = '12 minutes for questions';
    await page.keyboard.type(note);
    expect(writes).toEqual([]);
    expect(await field.inputValue()).toBe(note);
    const receipt = page.waitForResponse(r => r.url().endsWith('/answer'));
    const choice = strip.getByRole('button', { name: 'Pairs' });
    if (size === 'phone-800') await choice.tap();
    else await choice.click();
    expect((await (await receipt).json()).answer).toMatchObject({ choiceId: 'pairs', note, outcome: 'held' });
    expect(writes).toHaveLength(1);
  } finally {
    await ctx.close();
  }
});

const original = 'Keep the chart.';
const next = 'Add the dates.';
it.each([
  ['freeform', 'send', next],
  ['choice', 'tap', next],
  ['number', 'digit', next],
  ['retyped', 'send', original],
  ['emptied', 'tap', ''],
  ['neighbor', 'send', original],
  ['reopened', 'tap', original],
  ['unchanged', 'send', null],
] as const)('a successful answer clears only its own draft (%s)', async (id, control, edit) => {
  const title = 'Which chart for ' + id + '?';
  const doc = { title, blocks: [{ type: 'choices', question: 'Which chart?', options: [{ id: 'daily', label: 'Daily' }, { id: 'weekly', label: 'Weekly' }] }] };
  const put = (id: string, title: string) => s.cli(['post', '-', '--id', id, '--workspace', 'reports'], JSON.stringify({ ...doc, title })).status;
  if (id === 'neighbor') expect(put('other', 'Another question')).toBe(0);
  expect(put(id, title)).toBe(0);
  const ctx = await signedIn(browser, s, control === 'digit' ? 'laptop-797' : 'phone-800');
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5000);
    await page.route('**/api/stream', (r) => r.abort());
    const url = `${s.url}/api/posts/agent-box/reports/${id}/answer`;
    const writes: string[] = [];
    page.on('request', (r) => { if (/\/(answer|replies)$/.test(r.url())) writes.push(r.url()); });
    let take!: (r: Route) => void;
    const sent = new Promise<Route>((resolve) => { take = resolve; });
    await page.route(url, take, { times: 1 });
    await page.goto(s.url);
    const open = (name: string) => page.getByRole('heading', { name, exact: true }).first().click();
    await open(title);
    const screen = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    const field = screen.getByPlaceholder(/^Reply to /);
    await field.fill(original);
    if (control === 'digit') {
      await field.blur();
      await page.keyboard.press('1');
    } else {
      await screen.getByRole('button', { name: control === 'tap' ? 'Daily' : 'Send reply', exact: true }).tap();
    }
    const route = await sent;
    const receipt = await route.fetch();
    expect(receipt.status()).toBe(200);
    expect((await receipt.json()).answer).toMatchObject({ note: original, outcome: 'held', choiceId: control === 'send' ? null : 'daily' });
    if (id === 'neighbor' || id === 'reopened') {
      await page.goBack();
      await open(id === 'neighbor' ? 'Another question' : title);
      expect(await field.inputValue()).toBe('');
    }
    if (id === 'retyped') await field.fill(next);
    if (edit !== null) await field.fill(edit);
    expect(await field.inputValue()).toBe(edit ?? original);
    await route.fulfill({ response: receipt });
    const answered = id === 'neighbor' ? page.locator(`[data-variant="row"][data-id="post:agent-box/reports/${id}"]`) : screen;
    await answered.locator('[data-slot="settled-answer"]').filter({ hasText: original }).waitFor({ state: 'attached' });
    expect(await field.inputValue()).toBe(edit ?? '');
    expect(writes).toEqual([url]);
  } finally {
    await ctx.close();
  }
});

it('opens the first choice on each tall question and brings Add condition into view', async () => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const options = Array.from({ length: 12 }, (_, i) => ({ id: 'room-' + i, label: 'Room ' + (i + 1) }));
    for (const id of ['morning', 'noon', 'evening']) {
      const doc = { title: id, blocks: [{ type: 'choices', question: 'Where to meet?', options }] };
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'rooms'], JSON.stringify(doc)).status).toBe(0);
    }
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await page.setViewportSize({ width: 320, height: 360 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const writes: string[] = [];
    page.on('request', r => { if (/\/(answer|replies)$/.test(r.url())) writes.push(r.url()); });
    await page.goto(s.url);
    const row = (id: string) => page.locator('[data-variant="row"][data-id="post:agent-box/rooms/' + id + '"]');
    const strip = page.locator('[data-slot="push-screen"][aria-hidden="false"] [data-slot="answer-strip"]');
    const field = strip.getByRole('textbox');
    await row('morning').locator('h2').tap();
    await field.scrollIntoViewIfNeeded();
    expect(await strip.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await page.goBack();
    await row('noon').locator('h2').tap();
    expect(await strip.evaluate(el => el.scrollTop)).toBe(0);
    await page.goBack();
    const add = row('evening').getByRole('button', { name: 'Add condition' });
    await add.scrollIntoViewIfNeeded();
    const top = () => add.evaluate(el => el.getBoundingClientRect().top);
    const start = await top();
    await add.tap();
    await field.waitFor();
    const visible = () => field.evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.activeElement === el && r.top >= 0 && r.bottom <= innerHeight;
    });
    expect(await visible()).toBe(true);
    await page.goBack();
    await expect.poll(top).toBe(start);
    await add.tap();
    await page.keyboard.type('12 seats');
    expect(await field.inputValue()).toBe('12 seats');
    expect(writes).toEqual([]);
    const receipt = page.waitForResponse(r => r.url().endsWith('/answer'));
    await strip.getByRole('button', { name: 'Room 12', exact: true }).tap();
    expect((await (await receipt).json()).answer).toMatchObject({ choiceId: 'room-11', note: '12 seats', outcome: 'held' });
    expect(writes).toHaveLength(1);
  } finally {
    await ctx.close();
  }
});

it('reveals an offscreen option in an open question before a number key can send it', async () => {
  const ctx = await signedIn(browser, s, 'laptop-797');
  try {
    const options = Array.from({ length: 12 }, (_, i) => ({ id: 'path-' + i, label: 'Path ' + (i + 1) }));
    const doc = { title: 'Hike', blocks: [{ type: 'choices', question: 'Which path?', options }] };
    expect(s.cli(['post', '-', '--id', 'hike', '--workspace', 'rooms'], JSON.stringify(doc)).status).toBe(0);
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await page.setViewportSize({ width: 1100, height: 360 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const writes: string[] = [];
    page.on('request', r => { if (r.url().endsWith('/answer')) writes.push(r.url()); });
    await page.goto(s.url + '/i/agent-box/rooms/hike');
    const ninth = page.locator('[data-slot="answer-strip"]').getByRole('button', { name: 'Path 9', exact: true });
    await ninth.waitFor();
    expect(await ninth.evaluate(el => el.getBoundingClientRect().top >= innerHeight)).toBe(true);
    await page.keyboard.press('9');
    expect(await ninth.evaluate(el => el === document.activeElement && el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
    expect(writes).toEqual([]);
    const receipt = page.waitForResponse(r => r.url().endsWith('/answer'));
    await page.keyboard.press('9');
    expect((await (await receipt).json()).answer).toMatchObject({ choiceId: 'path-8', outcome: 'held' });
    expect(writes).toHaveLength(1);
  } finally {
    await ctx.close();
  }
});
