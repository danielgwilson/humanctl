// An editor on a laptop can still be showing a comment that has already
// changed on the other screen. The replacement may even have the same number.
import { createHash } from 'node:crypto';
import { webkit, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch, signedIn, startSlice, type Slice } from './harness.ts';
import { png } from './picture.ts';

let s: Slice;
let browser: Browser;
beforeAll(async () => {
  s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const executablePath = process.env.HUMANCTL_TEST_WEBKIT;
  browser = executablePath ? await webkit.launch({ executablePath }) : await launch();
  expect(browser.browserType().name()).toBe(executablePath ? 'webkit' : 'chromium');
});
afterAll(async () => {
  await browser?.close();
  await s?.close();
});

const edit = (p: Page) => p.getByRole('button', { name: 'Edit', exact: true });
// The bar that opens on a marker or a new pin sits at the foot; Edit in the thread opens the in-place editor.
const pinBar = (p: Page) => p.locator('[data-slot="board-pin-note"] textarea');
const note = (p: Page) => p.locator('[data-slot="card-comment-edit"] textarea');
const comments = (p: Page) => p.locator('[data-slot="card-comments"] .reply-bubble');
const send = async (p: Page, text: string) => {
  await p.getByPlaceholder('Comment on this card').fill(text);
  await p.getByRole('button', { name: 'Send reply' }).click();
};
const setup = async (id: string, picture = false) => {
  const endpoint = s.url + '/api/boards/' + id;
  const url = s.url + '/taste/' + id;
  const headers = { authorization: 'Bearer ' + s.token, 'x-humanctl-client': 'cli/0.1.0 wire/1', 'content-type': 'application/json' };
  const item = { id: 'visit', n: 1, title: 'Offer one free visit', ...(picture ? { kind: 'image', file: 'visit.png' } : {}) };
  const spec = {
    meta: { title: 'Print fair ' + id, voterMode: 'solo' },
    sections: [{ id: 's', families: [{ id: 'f', judge: picture ? 'look' : 'agree', items: [item] }] }],
  };
  const files: Record<string, string> = {};
  if (picture) {
    const image = png(600, 400);
    const body = JSON.stringify({ path: 'visit.png', content: image.toString('base64') });
    expect((await fetch(endpoint + '/files', { method: 'POST', headers, body })).status).toBe(200);
    files['visit.png'] = createHash('sha256').update(image).digest('hex');
  }
  expect((await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify({ spec, files }) })).status).toBe(200);
  const pins = async () => {
    const response = await fetch(endpoint, { headers: s.api });
    const board = await response.json() as { cardList: Array<{ pins: Array<{ n: number; text: string; x?: number; y?: number }> }> };
    return board.cardList[0]!.pins;
  };
  const words = async () => (await pins()).map(({ n, text }) => [n, text]);
  return { endpoint, url, pins, words };
};
const original = 'June only';
const correction = 'July only';
const changed = 'June 12 only';
const fresh = 'Deposit refundable';
let attempt = 0;

for (const kind of ['edit', 'remove', 'replaced', 'late-edit', 'late-remove'] as const) {
  it('leaves a later comment intact during an older ' + kind, async () => {
    const id = 'condition-' + ++attempt;
    const { endpoint, url, words } = await setup(id);
    const a = await signedIn(browser, s, 'laptop-797');
    const b = await signedIn(browser, s, 'laptop-797');
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    try {
      const first = await a.newPage();
      const second = await b.newPage();
      await second.goto(url);
      await send(second, original);
      await expect.poll(words, { timeout: 5000 }).toEqual([[1, original]]);
      await first.goto(url);
      await edit(first).click();
      expect(await note(first).inputValue()).toBe(original);
      const removing = kind === 'remove' || kind === 'replaced' || kind === 'late-remove';
      const finish = async () => {
        if (removing) await first.locator('[data-slot="card-comment-edit"]').getByRole('button', { name: 'Delete', exact: true }).click();
        else await note(first).press('Control+Enter');
        await note(first).waitFor({ state: 'detached' });
      };
      if (!removing) await note(first).fill(changed);
      const request = endpoint + '/pins/visit';
      let delayed = false;
      if (kind.startsWith('late-')) {
        await first.route(request, async route => {
          delayed = true;
          await wait;
          await route.continue();
        });
        await finish();
        await expect.poll(() => delayed, { timeout: 5000 }).toBe(true);
      }
      const newer = kind === 'replaced' ? fresh : correction;
      if (kind === 'replaced') {
        await second.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect.poll(words, { timeout: 5000 }).toEqual([]);
        await send(second, newer);
      } else {
        await edit(second).click();
        await note(second).fill(newer);
        await note(second).press('Control+Enter');
      }
      await expect.poll(words, { timeout: 5000 }).toEqual([[1, newer]]);
      if (delayed) {
        const result = first.waitForResponse(request, { timeout: 5000 });
        release();
        expect((await result).status()).toBe(409);
      } else {
        // First's bubble is its open editor; the other page shows the newer words.
        await expect.poll(() => comments(second).allTextContents(), { timeout: 8000 }).toEqual([newer]);
        expect(await note(first).inputValue()).toBe(removing ? original : changed);
        await finish();
      }
      await expect.poll(() => comments(first).allTextContents(), { timeout: 5000 }).toEqual([newer]);
      if (!removing) {
        await first.getByRole('button', { name: 'Restore as comment' }).click({ timeout: 5000 });
        expect(await first.getByPlaceholder('Comment on this card').inputValue()).toBe(changed);
      }
      await send(first, 'Keep the price');
      await expect.poll(async () => (await words()).at(-1)?.[1], { timeout: 5000 }).toBe('Keep the price');
      expect(await words()).toEqual([[1, newer], [2, 'Keep the price']]);
    } finally {
      release();
      await a.close();
      await b.close();
    }
  });
}

for (const kind of ['press Delete', 'drag pin'] as const) {
  it('checks the comment under a held pointer before ' + kind, async () => {
    const { url, pins, words } = await setup('holding-' + ++attempt, true);
    const a = await signedIn(browser, s, 'laptop-797');
    const b = await signedIn(browser, s, 'laptop-797');
    try {
      const first = await a.newPage();
      const second = await b.newPage();
      await second.goto(url);
      const picture = second.locator('[data-slot="board-card"] .card-window img').first();
      await picture.waitFor({ timeout: 8000 });
      await second.getByRole('button', { name: 'Pin a comment' }).click({ timeout: 5000 });
      await second.getByRole('group', { name: 'Pin a comment' }).waitFor({ timeout: 5000 });
      const box = await picture.boundingBox();
      if (!box) throw new Error('Missing picture');
      await second.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await pinBar(second).fill(original, { timeout: 5000 });
      await pinBar(second).press('Enter');
      await expect.poll(words, { timeout: 5000 }).toEqual([[1, original]]);
      await first.goto(url);
      const move = kind === 'drag pin';
      const marker = first.locator('[data-slot="board-card"] .pin').first();
      const del = first.getByRole('button', { name: 'Delete', exact: true });
      const start = async () => {
        const target = move ? marker : del;
        await target.hover({ timeout: 6000 });
        const box = await target.boundingBox();
        if (!box) throw new Error('Missing ' + kind);
        await first.mouse.down();
        if (move) {
          const y = box.y + box.height / 2;
          await first.mouse.move(box.x + 20, y);
          await first.mouse.move(box.x + 60, y);
        }
      };
      await start();
      await edit(second).click();
      await note(second).fill(correction);
      await note(second).press('Control+Enter');
      await expect.poll(() => comments(first).allTextContents(), { timeout: 8000 }).toEqual([correction]);
      const updated = (await pins())[0]!;
      await first.mouse.up();
      // A second comment queues after the release. A poll for the
      // original alone could pass before a late mutation arrives.
      await send(first, fresh);
      await expect.poll(async () => (await words()).at(-1)?.[1], { timeout: 5000 }).toBe(fresh);
      expect((await pins())[0]).toEqual(updated);
      // A new press still works.
      if (move) {
        await start();
        await first.mouse.up();
        await expect.poll(async () => (await pins())[0]?.x, { timeout: 5000 }).not.toBe(updated.x);
        expect((await pins())[0]?.text).toBe(correction);
      } else {
        await del.first().click();
        await expect.poll(words, { timeout: 5000 }).toEqual([[2, fresh]]);
      }
    } finally {
      await a.close();
      await b.close();
    }
  });
}

it('keeps both conditions when two different comments claim the next number', async () => {
  const { url, endpoint, words } = await setup('two-adds-' + ++attempt);
  const a = await signedIn(browser, s, 'laptop-797');
  const b = await signedIn(browser, s, 'laptop-797');
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  try {
    const first = await a.newPage();
    const second = await b.newPage();
    await first.goto(url);
    await second.goto(url);
    const request = endpoint + '/pins/visit';
    let delayed = false;
    await first.route(request, async route => {
      delayed = true;
      await wait;
      await route.continue();
    });
    await send(first, original);
    await expect.poll(() => delayed, { timeout: 5000 }).toBe(true);
    await send(second, fresh);
    await expect.poll(words, { timeout: 5000 }).toEqual([[1, fresh]]);
    const result = first.waitForResponse(request, { timeout: 5000 });
    release();
    expect((await result).status()).toBe(409);
    await expect.poll(() => comments(first).allTextContents(), { timeout: 5000 }).toEqual([fresh]);
    await first.reload();
    await first.getByText('Check the comments before sending this.', { exact: true }).waitFor({ timeout: 5000 });
    await first.getByRole('button', { name: 'Restore as comment' }).click({ timeout: 5000 });
    expect(await first.getByPlaceholder('Comment on this card').inputValue()).toBe(original);
    expect(await words()).toEqual([[1, fresh]]);
    await first.getByRole('button', { name: 'Send reply' }).click();
    await expect.poll(words, { timeout: 5000 }).toEqual([[1, fresh], [2, original]]);
  } finally {
    release();
    await a.close();
    await b.close();
  }
});

// Only Chromium exposes separate native touch start and end here.
// Check that Delete is under the finger both times, then tap it again.
it.skipIf(Boolean(process.env.HUMANCTL_TEST_WEBKIT))('checks the comment under a finger in the phone drawer', async () => {
  const { url, endpoint, words } = await setup('press-' + ++attempt);
  const a = await signedIn(browser, s, 'phone-800');
  const b = await signedIn(browser, s, 'laptop-797');
  try {
    const first = await a.newPage();
    const second = await b.newPage();
    await second.goto(url);
    await send(second, original);
    await expect.poll(words, { timeout: 5000 }).toEqual([[1, original]]);
    await edit(second).click();
    await note(second).fill(correction);
    const del = first.getByRole('button', { name: 'Delete', exact: true });
    const outgoing: string[] = [];
    first.on('request', r => { if (r.url() === endpoint + '/pins/visit') outgoing.push(r.method()); });
    await first.goto(url);
    await first.locator('[data-slot="board-card"]').first().waitFor({ timeout: 8000 });
    await first.keyboard.press('i');
    await del.waitFor({ timeout: 5000 });
    await del.tap({ trial: true, timeout: 5000 });
    const point = await del.evaluate(el => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const target = () => first.evaluate(p => document.elementFromPoint(p.x, p.y)?.closest('button')?.textContent, point);
    expect(await target()).toBe('Delete');
    const touch = await a.newCDPSession(first);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await note(second).press('Control+Enter');
    await expect.poll(() => comments(first).allTextContents(), { timeout: 8000 }).toEqual([correction]);
    expect(await target()).toBe('Delete');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await first.waitForTimeout(650);
    expect(outgoing).toEqual([]);
    expect(await words()).toEqual([[1, correction]]);
    await del.tap({ timeout: 5000 });
    await expect.poll(words, { timeout: 5000 }).toEqual([]);
    expect(outgoing).toEqual(['PUT']);
  } finally {
    await a.close();
    await b.close();
  }
});

for (const result of ['success', 'dropped request', 'dropped reply'] as const) {
  it('only confirms a comment after a reply, ' + result, async () => {
    const { url, endpoint, words } = await setup('receipt-' + ++attempt);
    const ctx = await signedIn(browser, s, 'laptop-797');
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    try {
      const page = await ctx.newPage();
      await page.goto(url);
      await send(page, original);
      await expect.poll(words, { timeout: 5000 }).toEqual([[1, original]]);
      let puts = 0;
      await page.route(endpoint + '/pins/visit', async route => {
        puts++;
        await wait;
        if (result === 'success') { await route.continue(); return; }
        if (result === 'dropped reply') await route.fetch();
        await route.abort('connectionfailed');
      });
      await edit(page).click();
      await note(page).fill(correction);
      await note(page).press('Control+Enter');
      await expect.poll(() => puts).toBe(1);
      expect(await words()).toEqual([[1, original]]);
      const saving = page.getByText('Saving comment…', { exact: true });
      const saved = page.getByText('Comment 1 saved on #1.', { exact: true });
      expect(await saved.isVisible()).toBe(false);
      expect(await saving.isVisible()).toBe(true);
      release();
      if (result === 'success') {
        await saved.waitFor({ timeout: 5000 });
        expect(await words()).toEqual([[1, correction]]);
      } else {
        const restore = page.getByRole('button', { name: 'Restore as comment' });
        await restore.waitFor({ timeout: 5000 });
        const current = result === 'dropped reply' ? correction : original;
        await expect.poll(() => comments(page).allTextContents(), { timeout: 5000 }).toEqual([current]);
        expect(await saved.isVisible()).toBe(false);
        await restore.click();
        const field = page.getByPlaceholder('Comment on this card');
        expect(await field.inputValue()).toBe(correction);
        await field.clear();
        expect(await words()).toEqual([[1, current]]);
      }
      expect(await saving.isVisible()).toBe(false);
      expect(puts).toBe(1);
    } finally {
      release();
      await ctx.close();
    }
  });
}

it.each(['this visit', 'previous visit'])('keeps a comment from %s refused by a remote Hide in memory for the original reader', async visit => {
  const boardId = 'hiding-' + ++attempt;
  const { url, endpoint } = await setup(boardId);
  const ctx = await signedIn(browser, s, 'laptop-797');
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  try {
    const page = await ctx.newPage();
    await page.route('**/api/stream', r => r.abort());
    await page.goto(url);
    const request = endpoint + '/pins/visit';
    let puts = 0;
    await page.route(request, async route => {
      puts++;
      await wait;
      await route.continue();
    });
    await send(page, fresh);
    await expect.poll(() => puts).toBe(1);
    if (visit === 'previous visit') {
      await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: /^Taste/ }).click();
      await page.locator('[data-slot="board-list"]').getByText('Print fair ' + boardId, { exact: true }).first().click({ timeout: 6000 });
      await page.getByPlaceholder('Comment on this card').waitFor({ timeout: 5000 });
    }
    const hide = await fetch(s.url + '/api/hidden', {
      method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
      body: JSON.stringify({ scope: 'board', boardId, hidden: true }),
    });
    expect(hide.status).toBe(200);
    const remote = page.waitForResponse(request, { timeout: 5000 });
    release();
    const denied = await remote;
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toMatchObject({ hidden: true });
    const show = page.getByRole('button', { name: 'Show', exact: true }).first();
    await show.waitFor({ timeout: 5000 });
    expect(await page.getByText(fresh, { exact: true }).count()).toBe(0);
    const stored = () => page.evaluate(text => JSON.stringify([localStorage, sessionStorage]).includes(text), fresh);
    expect(await stored()).toBe(false);
    expect(await page.evaluate(id => Object.keys(localStorage).some(key => /^humanctl:boards?-copy:/.test(key) && localStorage.getItem(key)?.includes(id)), boardId)).toBe(false);
    await show.click();
    await page.getByRole('button', { name: 'Restore as comment' }).click({ timeout: 5000 });
    expect(await page.getByPlaceholder('Comment on this card').inputValue()).toBe(fresh);
    expect(await stored()).toBe(false);
    expect(puts).toBe(1);
  } finally {
    release();
    await ctx.close();
  }
});

it('retires a stale read immediately on a remote Hide with another write queued', async () => {
  const boardId = 'overlap-' + ++attempt;
  const { url, endpoint } = await setup(boardId);
  const ctx = await signedIn(browser, s, 'laptop-797');
  const latch = () => {
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    return { wait, release };
  };
  const get = latch(), one = latch(), two = latch();
  try {
    const page = await ctx.newPage();
    await page.route('**/api/stream', r => r.abort());
    await page.goto(url);
    const field = page.getByPlaceholder('Comment on this card');
    await field.waitFor({ timeout: 5000 });
    let held = false, sent = 0;
    await page.route(endpoint, async route => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      held = true;
      await get.wait;
      await route.fulfill({ response });
    }, { times: 1 });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => held, { timeout: 5000 }).toBe(true);
    const request = endpoint + '/pins/visit';
    await page.route(request, async route => {
      sent++;
      await (sent === 1 ? one : two).wait;
      await route.continue();
    });
    await send(page, fresh);
    await expect.poll(() => sent).toBe(1);
    await send(page, original);
    await expect.poll(() => comments(page).allTextContents()).toEqual([fresh, original]);
    const hide = await fetch(s.url + '/api/hidden', {
      method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' },
      body: JSON.stringify({ scope: 'board', boardId, hidden: true }),
    });
    expect(hide.status).toBe(200);
    const denied = page.waitForResponse(request, { timeout: 5000 });
    one.release();
    expect((await denied).status()).toBe(403);
    await expect.poll(() => sent).toBe(2);
    const show = page.getByRole('button', { name: 'Show', exact: true }).first();
    await show.waitFor({ timeout: 5000 });
    const late = page.waitForResponse(r => r.url() === endpoint && r.status() === 200, { timeout: 5000 });
    get.release();
    await (await late).finished();
    // Wait beyond the device copy's deferred write.
    await page.waitForTimeout(800);
    expect(await show.isVisible()).toBe(true);
    expect(await field.count()).toBe(0);
    expect(await page.evaluate(id => Object.keys(localStorage).some(key => key.startsWith('humanctl:board-copy:') && localStorage.getItem(key)?.includes(id)), boardId)).toBe(false);
    expect(await page.evaluate(text => JSON.stringify([sessionStorage, localStorage]).includes(text), fresh)).toBe(false);
    const second = page.waitForResponse(request, { timeout: 5000 });
    two.release();
    expect((await second).status()).toBe(403);
    await show.click();
    await page.getByRole('button', { name: 'Restore as comment' }).first().click({ timeout: 5000 });
    expect(await field.inputValue()).toBe(fresh);
    await field.clear();
    await page.getByRole('button', { name: 'Restore as comment' }).first().click({ timeout: 5000 });
    expect(await field.inputValue()).toBe(original);
    expect(sent).toBe(2);
  } finally {
    one.release();
    two.release();
    get.release();
    await ctx.close();
  }
});
