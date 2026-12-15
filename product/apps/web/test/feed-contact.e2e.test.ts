// A Feed update can arrive between a press and its release. Hold the real
// Feed response until the finger or Space is down on the original control.
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { launch, moreItem, signedIn, startSlice } from './harness.ts';

let browser: Browser;

beforeAll(async () => { browser = await launch(); });
afterAll(async () => { await browser?.close(); });

function ask(question: string, first: string, distance?: string) {
  return {
    title: 'Maple trail',
    blocks: [
      ...(distance ? [{ type: 'check', what: 'Distance', result: distance }] : []),
      { type: 'choices', question, options: [{ id: 'ridge', label: first }, { id: 'valley', label: 'Valley' }] },
    ],
  };
}

it('keeps number keys off selections and scrolled-away posts, showing a clipped choice before answering', async () => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'laptop-669');
  try {
    const options = Array.from({ length: 12 }, (_, i) => ({ id: `path-${i + 1}`, label: `Path ${i + 1}` }));
    const doc = { title: 'Maple trail', blocks: [{ type: 'choices', question: 'Which route?', options }] };
    expect(s.cli(['post', '-', '--id', 'older', '--workspace', 'sandbox'], JSON.stringify({ ...doc, title: 'Pine trail' })).status).toBe(0);
    expect(s.cli(['post', '-', '--id', 'trail', '--workspace', 'sandbox'], JSON.stringify(doc)).status).toBe(0);
    const page = await ctx.newPage();
    const writes: string[] = [];
    page.on('request', (r) => { if (r.url().endsWith('/answer')) writes.push(r.postDataJSON().choiceId); });
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Maple trail' });
    const ninth = row.getByRole('button', { name: 'Path 9', exact: true });
    await ninth.waitFor({ timeout: 5000 });
    await moreItem(page, 'Select posts');
    const box = row.getByRole('checkbox', { name: 'Select post' });
    await box.focus();
    await page.keyboard.press('1');
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'detached', timeout: 5000 });
    expect(writes).toEqual([]);
    await row.getByRole('button', { name: 'Path 2', exact: true }).focus();
    await page.keyboard.press('1');
    await row.focus();
    await page.keyboard.press('?');
    await page.getByRole('region', { name: 'Keyboard shortcuts' }).waitFor({ timeout: 5000 });
    await page.keyboard.press('1');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const away = () => row.evaluate((el) => el === document.activeElement && el.getBoundingClientRect().bottom < 0);
    expect(await away()).toBe(true);
    await page.keyboard.press('1');
    expect(await away()).toBe(true);
    expect(writes).toEqual([]);
    // Leave just the top of the button onscreen, without changing the focused post.
    await ninth.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - innerHeight + 8));
    expect(await ninth.evaluate((el) => el.getBoundingClientRect().bottom > innerHeight)).toBe(true);
    await page.keyboard.down('9');
    expect(await ninth.evaluate((el) => document.activeElement === el && el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
    await page.keyboard.down('9');
    await page.keyboard.up('9');
    expect(writes).toEqual([]);
    // The revealed button keeps focus across a scroll, even during a Space press.
    await page.keyboard.down('Space');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    expect(await ninth.evaluate((el) => document.activeElement === el && el.getBoundingClientRect().bottom < 0)).toBe(true);
    await page.keyboard.up('Space');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    expect(writes).toEqual([]);
    // A held Enter must not start activating when the button scrolls back.
    await page.keyboard.down('Enter');
    await ninth.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    expect(writes).toEqual([]);
    await page.keyboard.press('9');
    await row.getByText('You chose Path 9').waitFor({ timeout: 5000 });
    expect(writes).toEqual(['path-9']);
  } finally {
    await ctx.close();
    await s.close();
  }
});

it('keeps number keys off folded asks, including a held key as the row wakes', async () => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'laptop-669');
  try {
    const doc = ask('Which route?', 'Ridge');
    expect(s.cli(['post', '-', '--id', 'later', '--workspace', 'sandbox'], JSON.stringify(doc)).status).toBe(0);
    const post = s.url + '/api/posts/agent-box/sandbox/later';
    const snooze = async (on: boolean): Promise<void> => {
      const mark = { mark: 'snoozed', on, ...(on ? { until: new Date(Date.now() + 3600_000).toISOString() } : {}) };
      const response = await fetch(post + '/marks', {
        method: 'POST', headers: { ...s.api, 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify(mark),
      });
      expect(response.status).toBe(200);
    };
    await snooze(true);
    const page = await ctx.newPage();
    const writes: string[] = [];
    page.on('request', (r) => { if (r.url() === post + '/answer') writes.push(r.postDataJSON().choiceId); });
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]');
    await row.getByRole('button', { name: 'Unsnooze' }).waitFor({ timeout: 5000 });
    await page.keyboard.press('j');
    const focused = () => row.evaluate((el) => el === document.activeElement);
    expect(await focused()).toBe(true);
    await page.keyboard.down('1');
    // Another device wakes it. The same row has focus when the key starts repeating.
    await snooze(false);
    expect(writes).toEqual([]);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await row.getByRole('button', { name: 'Ridge' }).waitFor({ timeout: 5000 });
    expect(await focused()).toBe(true);
    await page.keyboard.down('1');
    await page.keyboard.up('1');
    await page.keyboard.press('2');
    await expect.poll(() => writes.length).toBe(1);
    expect(writes).toEqual(['valley']);
    await row.getByText('You chose Valley').waitFor({ timeout: 5000 });
  } finally {
    await ctx.close();
    await s.close();
  }
});

it.each(['new row', 'archived open post', 'changed question', 'Space through relabel', 'Space through distance change'])('keeps a press from sending another answer after %s', async (change) => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'phone-800');
  let seen = false;
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const page = await ctx.newPage();
  try {
    const writes: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST') writes.push(new URL(r.url()).pathname); });
    const post = (id: string, doc: unknown): void => {
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'sandbox'], JSON.stringify(doc)).status).toBe(0);
    };
    const open = change === 'archived open post';
    const arriving = open || change === 'new row';
    const distance = change === 'Space through distance change';
    const space = change.startsWith('Space');
    const name = distance || change === 'changed question' ? 'Ridge' : 'Island';
    post('old', arriving ? { title: 'Maple trail', blocks: [{ type: 'text', text: 'Toward the marina.' }] } : ask('Which route?', 'Ridge', distance ? '2 km' : undefined));
    await page.route('**/api/stream', (route) => route.abort());
    await page.goto(open ? s.url + '/i/agent-box/sandbox/old' : s.url);
    const first = page.getByRole('button', { name: open ? 'Hide post' : arriving ? 'Reply' : 'Ridge', exact: true });
    await first.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.route('**/api/feed?*', async (route) => {
      const response = await route.fetch();
      seen = true;
      await held;
      await route.fulfill({ response });
    });
    // A focus refresh uses the same Feed response as a live change.
    if (open) {
      // Another device archives the post. The refresh exposes the Feed under the finger.
      const result = await fetch(s.url + '/api/posts/agent-box/sandbox/old/archive', {
        method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
        body: JSON.stringify({ on: true }),
      });
      expect(result.ok).toBe(true);
    }
    const id = arriving ? 'next' : 'old';
    post(id, { ...ask(space || arriving ? 'Which route?' : 'Which route should we avoid?', name, distance ? '20 km' : undefined), title: arriving ? 'Birch trail' : 'Maple trail' });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => seen).toBe(true);
    const clicks = await page.evaluateHandle(() => {
      const events: MouseEvent[] = [];
      window.addEventListener('click', (e) => events.push(e), { capture: true });
      return events;
    });
    const point = await first.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    });
    expect(await first.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true);
    const touch = await ctx.newCDPSession(page);
    if (space) {
      await first.focus();
      await page.keyboard.down('Space');
    } else {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    }
    release();
    const next = page.getByRole('button', { name, exact: true });
    if (distance) await page.getByText('20 km', { exact: true }).waitFor();
    if (!arriving && !space) await page.getByRole('group', { name: 'Which route should we avoid?' }).waitFor();
    expect(await next.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point)).toBe(true);
    if (space) await page.keyboard.up('Space');
    else await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();

    // Assert the browser really clicked the replacement. A canceled gesture alone must not pass.
    expect(await clicks.evaluate((events) => events.map((e) => e.isTrusted && e.defaultPrevented))).toEqual(space ? [] : [true]);
    await clicks.dispose();
    // The original target can be detached. Its touchend cannot cancel the row's pending long press.
    await page.waitForTimeout(700);
    expect(await page.getByRole('menu').count()).toBe(0);
    expect(writes).toEqual([]);
    expect(new URL(page.url()).pathname).toBe('/');
    const read = async (): Promise<string[]> => {
      const response = await fetch(s.url + '/api/feed?limit=20', { headers: s.api });
      const body = await response.json() as { items: Array<{ id: string; answer?: { choiceId: string } }> };
      return body.items.flatMap((item) => item.answer ? [item.id + '/' + item.answer.choiceId] : []);
    };
    expect(await read()).toEqual([]);

    await next.tap();
    await expect.poll(read).toEqual([id + '/ridge']);
    expect(writes).toEqual(['/api/posts/agent-box/sandbox/' + id + '/answer']);
  } finally {
    release();
    // Navigation can start a final intercepted refresh. Let that response finish before disposal.
    await page.unrouteAll({ behavior: 'wait' });
    await ctx.close();
    await s.close();
  }
});

it.each(['feed', 'open'])('does not carry Space across an identical question asked again (%s)', async (view) => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'phone-956');
  try {
    const page = await ctx.newPage();
    const put = () => s.cli(['post', '-', '--id', 'walk', '--workspace', 'sandbox'], JSON.stringify(ask('Which route?', 'Ridge')));
    expect(put().status).toBe(0);
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url + (view === 'feed' ? '/' : '/i/agent-box/sandbox/walk'));
    const scope = view === 'feed' ? page.locator('[data-slot="feed-shell"]') : page.locator('[data-slot="answer-strip"]');
    const button = scope.getByRole('button', { name: 'Ridge', exact: true });
    const sent: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/answer')) sent.push(r.url()); });
    await button.focus();
    await page.keyboard.down('Space');
    expect(put().status).toBe(0);
    const fresh = page.waitForResponse('**/api/feed?*');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await fresh).ok()).toBe(true);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await page.keyboard.up('Space');
    await page.waitForTimeout(300);
    expect(sent).toEqual([]);
    await button.tap();
    await expect.poll(() => sent.length).toBe(1);
  } finally {
    await ctx.close();
    await s.close();
  }
});

it.each(['Space', 'mouse'])('keeps a held %s press from undoing a separate save', async (press) => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const doc = { title: 'Maple trail', blocks: [{ type: 'text', text: 'Toward the marina.' }] };
    expect(s.cli(['post', '-', '--id', 'old', '--workspace', 'sandbox'], JSON.stringify(doc)).status).toBe(0);
    const page = await ctx.newPage();
    const path = '/api/posts/agent-box/sandbox/old/marks';
    const writes: string[] = [];
    page.on('request', (r) => { if (new URL(r.url()).pathname === path) writes.push(r.method()); });
    await page.goto(s.url);
    const save = page.getByRole('button', { name: 'Save', exact: true });
    const remove = page.getByRole('button', { name: 'Saved. Remove from Saved' });
    if (press === 'Space') {
      await save.focus();
      await page.keyboard.down('Space');
    } else {
      await save.hover();
      await page.mouse.down();
    }
    const result = await fetch(s.url + path, {
      method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
      body: JSON.stringify({ mark: 'saved', on: true }),
    });
    expect(result.ok).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await remove.waitFor();
    if (press === 'Space') await page.keyboard.up('Space');
    else await page.mouse.up();
    await page.waitForTimeout(150);
    expect(writes).toEqual([]);
    expect(await remove.evaluate((el) => document.activeElement === el)).toBe(true);

    // An intentional change keeps its button focused for the next press.
    await page.keyboard.press('Space');
    await save.waitFor();
    expect(await save.evaluate((el) => document.activeElement === el)).toBe(true);
    expect(writes).toEqual(['POST']);
  } finally {
    await ctx.close();
    await s.close();
  }
});

it.each(['answer', 'reply'])('checks the meaning of a held %s in the open post', async (action) => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'phone-956');
  try {
    const page = await ctx.newPage();
    const put = (doc: unknown): void => {
      expect(s.cli(['post', '-', '--id', 'trail', '--workspace', 'sandbox'], JSON.stringify(doc)).status).toBe(0);
    };
    const choice = action === 'answer';
    put(choice ? ask('Which route?', 'Ridge') : { title: 'Maple trail', blocks: [{ type: 'text', text: 'On the weekend.' }] });
    await page.route('**/api/stream', (route) => route.abort());
    await page.goto(s.url + '/i/agent-box/sandbox/trail');
    const field = page.getByPlaceholder(/^Reply to /);
    await field.fill('In the morning');
    const strip = page.locator('[data-slot="answer-strip"]');
    const before = strip.getByRole('button', { name: choice ? 'Ridge' : 'Send reply', exact: true });
    const writes: string[] = [];
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (/\/(answer|replies)$/.test(path)) writes.push(path);
    });
    const point = await before.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    });
    const touch = await ctx.newCDPSession(page);
    if (choice) {
      await before.focus();
      await page.keyboard.down('Space');
    } else {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    }
    put(ask('Which route?', 'Island'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const island = strip.getByRole('button', { name: 'Island', exact: true });
    await island.waitFor();
    if (choice) await page.keyboard.up('Space');
    else await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    // The old draft must still be available, but it must never ride along with a new choice by default.
    expect(await field.inputValue()).toBe('');
    expect(writes).toEqual([]);
    await strip.getByRole('button', { name: 'Restore earlier text' }).tap();
    expect(await field.inputValue()).toBe('In the morning');
    expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.type(' at 10');
    expect(await field.inputValue()).toBe('In the morning at 10');
    expect(writes).toEqual([]);
    await island.tap();
    await page.locator('[data-variant="open"] [data-slot="settled-answer"]').filter({ hasText: 'In the morning at 10' }).waitFor();
    expect(writes).toEqual(['/api/posts/agent-box/sandbox/trail/answer']);
  } finally {
    await ctx.close();
    await s.close();
  }
});

it('keeps a reaction working while someone else changes its count', async () => {
  const s = await startSlice();
  const ctx = await signedIn(browser, s, 'laptop-797');
  const page = await ctx.newPage();
  try {
    const doc = { title: 'Maple trail', blocks: [{ type: 'text', text: 'Toward the marina.' }] };
    expect(s.cli(['post', '-', '--id', 'new', '--workspace', 'sandbox'], JSON.stringify(doc)).status).toBe(0);
    let count = 2;
    await page.route('**/api/feed?*', async (route) => {
      const response = await route.fetch();
      const data = await response.json() as { items: { reactions: unknown[] }[] };
      data.items[0]!.reactions = [{ emoji: '👍', count, mine: false }];
      await route.fulfill({ response, json: data });
    });
    await page.goto(s.url);
    const chip = page.getByRole('button', { name: '👍 2', exact: true });
    await chip.focus();
    await page.keyboard.down('Space');
    count++;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByRole('button', { name: '👍 3', exact: true }).waitFor();
    const action = page.waitForRequest('**/api/posts/agent-box/sandbox/new/reactions', { timeout: 3000 });
    await page.keyboard.up('Space');
    expect((await action).postDataJSON()).toEqual({ emoji: '👍', on: true });
  } finally {
    // Navigation can start a final intercepted refresh. Let that response finish before disposal.
    await page.unrouteAll({ behavior: 'wait' });
    await ctx.close();
    await s.close();
  }
});
