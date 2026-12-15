// Follow a result from the actual Feed. Only synthetic microphone input is allowed.
import fs from 'node:fs';
import { chromium, type Browser, type Locator, type Page, type Route } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;
const source = '/i/agent-box/lunch/table';
const result = '/i/agent-box/print/table';
const note = '12 tables near the window.\nKeep the aisle clear.';
const open = (p: Page) => p.locator('[data-slot="push-screen"][aria-hidden="false"]').last();
const field = (p: Page) => open(p).locator('textarea');
const map = (p: Page) => open(p).getByRole('link', { name: 'Open map' });

beforeAll(async () => {
  s = await startSlice();
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  browser = await chromium.launch({
    ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const post = (workspace: string, title: string, block: object) => {
    expect(s.cli(['post', '-', '--id', 'table', '--workspace', workspace], JSON.stringify({ title, blocks: [block] })).status).toBe(0);
  };
  // Same short ID across workspaces. The result must not inherit either draft.
  post('print', 'Seating map', { type: 'text', text: 'Read the table numbers by the door.' });
  post('lunch', 'Lunch plan', { type: 'text', text: 'Bring placemats for everyone.' });
  post('notes', 'Invitations', { type: 'question', text: `Who needs a [printed copy](${result})?` });
  expect(s.cli(['posts', 'reply', 'post:agent-box/lunch/table', `[Open map](${result})`]).status).toBe(0);
  const board = { meta: { title: 'Napkins', voterMode: 'solo' }, sections: [{ id: 's', families: [
    { id: 'f', name: 'Colors', judge: 'agree', items: [{ id: 'one', n: 1, title: 'Sea blue' }] },
  ] }] };
  expect(s.cli(['boards', 'put', '-', '--id', 'colors'], JSON.stringify(board)).status).toBe(0);
});

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

async function trial(test: (p: Page) => Promise<void>, replies = 0): Promise<void> {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    const writes: string[] = [];
    ctx.on('request', (r) => {
      if (r.method() === 'POST' && /\/(voice|answer|replies)$/.test(new URL(r.url()).pathname)) writes.push(new URL(r.url()).pathname);
    });
    await p.goto(s.url);
    await test(p);
    expect(writes).toEqual(replies ? ['/api/posts/agent-box/lunch/table/replies'] : []);
  } finally {
    await ctx.close();
  }
}

async function follow(p: Page, link: Locator, board = false): Promise<void> {
  const from = p.url();
  const [other] = await Promise.all([p.context().waitForEvent('page', { timeout: 5000 }), link.tap()]);
  await other.waitForURL(s.url + (board ? '/taste/colors' : result), { timeout: 6000 });
  expect(await other.evaluate(() => window.opener === null && !document.referrer)).toBe(true);
  if (board) await other.locator('[data-slot="board-card"]').first().waitFor({ timeout: 6000 });
  else {
    await open(other).getByText('Seating map', { exact: true }).first().waitFor({ timeout: 6000 });
    expect(await field(other).inputValue()).toBe('');
  }
  await other.close();
  expect(p.url()).toBe(from);
}

it('leaves Try again reachable on a cold link until the post actually opens', async () => {
  await trial(async (p) => {
    let offline = true;
    await p.route('**/api/stream', (r) => r.abort());
    await p.route('**/api/feed*', (r) => offline ? r.fulfill({ status: 503, json: { error: 'Unavailable' } }) : r.continue());
    await p.goto(s.url + result);
    await p.getByText('Try again', { exact: true }).first().waitFor();
    const retry = p.getByRole('button', { name: 'Try again' });
    expect(await retry.count()).toBe(1);
    offline = false;
    await retry.tap();
    await open(p).getByText('Seating map', { exact: true }).first().waitFor();
    expect(await p.locator('main[inert]').count()).toBe(1);
  });
});

it('keeps a draft with the original reply and opens in place again after clearing it', async () => {
  await trial(async (p) => {
    await p.goto(s.url + source);
    await field(p).fill(note);
    await field(p).blur();
    await follow(p, map(p));
    expect(await field(p).inputValue()).toBe(note);
    await field(p).fill('');
    await map(p).press('Enter');
    await p.waitForURL(s.url + result);
    await p.goBack();
    await map(p).waitFor();
    expect(await field(p).inputValue()).toBe('');
  });
});

it.each([503, 200])('recovers a reply after visiting a link during a failed send (%i)', async (status) => {
  await trial(async (p) => {
    await p.goto(s.url + source);
    let pending: Route | undefined;
    await p.route('**/replies', (r) => { pending = r; });
    await field(p).fill(note);
    await open(p).getByRole('button', { name: 'Send reply' }).tap();
    await expect.poll(() => !!pending).toBe(true);
    expect(await field(p).inputValue()).toBe('');
    await follow(p, map(p));
    await pending!.fulfill(status === 200 ? { status, body: '{' } : { status, json: { error: 'Try later' } });
    await expect.poll(() => field(p).inputValue()).toBe(note);
  }, 1);
});

it.each(['newer text', 'another thread', 'a return to the same post'])('keeps a late refusal separate from %s', async (where) => {
  await trial(async (p) => {
    const lunch = p.locator('[data-variant="row"]').filter({ hasText: 'Lunch plan' }).first().locator('h2');
    await lunch.tap();
    let pending: Route | undefined;
    await p.route('**/replies', (r) => { pending = r; });
    await field(p).fill(note);
    await open(p).getByRole('button', { name: 'Send reply' }).tap();
    await expect.poll(() => !!pending).toBe(true);
    await open(p).getByText('Sending', { exact: true }).waitFor();
    if (where !== 'newer text') {
      await p.goBack();
      const title = where === 'another thread' ? 'Seating map' : 'Lunch plan';
      await p.locator('[data-variant="row"]').filter({ hasText: title }).first().locator('h2').tap();
      await open(p).getByText(title, { exact: true }).first().waitFor();
      expect(await open(p).getByText('Sending', { exact: true }).count()).toBe(0);
      expect(await field(p).inputValue()).toBe('');
    }
    const next = 'Ask the caterer for more plates.';
    await field(p).fill(next);
    if (where === 'newer text') await follow(p, map(p));
    await pending!.fulfill({ status: 503, json: { error: 'Try later' } });
    await expect.poll(() => open(p).getByRole('button', { name: 'Send reply' }).isEnabled()).toBe(true);
    expect(await field(p).inputValue()).toBe(next);
    const restore = open(p).getByRole('button', { name: 'Restore reply' });
    expect(await restore.count()).toBe(0);
    await field(p).fill('');
    if (where === 'newer text') {
      await restore.tap();
      expect(await field(p).inputValue()).toBe(note);
    }
    expect(await restore.count()).toBe(0);
  }, 1);
});

it('keeps text while following a question link', async () => {
  await trial(async (p) => {
    await p.locator('[data-variant="row"]').filter({ hasText: 'Invitations' }).first().locator('h2').tap();
    await field(p).fill(note);
    await follow(p, open(p).getByRole('link', { name: 'printed copy' }));
    expect(await field(p).inputValue()).toBe(note);
  });
});

it('keeps a reply while opening the linked board', async () => {
  await trial(async (p) => {
    await p.locator('[data-variant="row"]').filter({ hasText: 'Napkins' }).first().locator('h2').tap();
    await field(p).fill('First try blue.');
    await follow(p, open(p).getByText(/^Open board/).first(), true);
    expect(await field(p).inputValue()).toBe('First try blue.');
  });
});

it('keeps a voice note through links on this post, the Feed and a different post', async () => {
  await trial(async (p) => {
    const lunch = p.locator('[data-variant="row"]').filter({ hasText: 'Lunch plan' }).first().locator('h2');
    await lunch.tap();
    const mic = p.getByRole('button', { name: 'Record a voice note' });
    await mic.press('Enter');
    await p.getByRole('button', { name: 'Send voice note' }).waitFor();
    await p.waitForTimeout(700); // Collect a nonempty clip from the synthetic microphone.
    await follow(p, map(p));
    const resume = p.getByRole('button', { name: 'Resume voice note' });
    await resume.waitFor();
    await p.goBack();
    const link = p.getByRole('link', { name: 'printed copy' });
    await follow(p, link);
    await p.locator('[data-variant="row"]').filter({ hasText: 'Invitations' }).first().locator('h2').tap();
    await follow(p, open(p).getByRole('link', { name: 'printed copy' }));
    expect(await resume.count()).toBe(0);
    await p.goBack();
    await lunch.tap();
    await resume.tap();
    await p.getByRole('button', { name: 'Delete the recording' }).tap();
    await mic.waitFor();
    await map(p).tap();
    await p.waitForURL(s.url + result);
  });
});

it('offers a held reply beside a kept recording on the changed question', async () => {
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 320, height: 568 });
    page.setDefaultTimeout(6500);
    await page.route('**/api/stream', (r) => r.abort());
    const put = (title: string, choices: string[]) => {
      const options = choices.flatMap((label) => ['--option', label.toLowerCase() + '|' + label]);
      const r = s.cli(['ask', 'create', '--id', 'plans', '--title', title, '--prompt', title, ...options, '--json']);
      expect(r.status).toBe(0);
      return (JSON.parse(r.out) as { hub: { key: string } }).hub.key;
    };
    const key = put('Where to meet?', ['Hall', 'Garden']);
    await page.goto(s.url);
    const row = page.locator('[data-variant="row"]').filter({ hasText: 'Where to meet?' }).first().locator('h2');
    await row.tap();
    const button = (name: string) => open(page).getByRole('button', { name, exact: true });
    await button('Hall').tap();
    await open(page).locator('[data-slot="settled-answer"]').first().waitFor();
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/(voice|answer|replies)$/.test(new URL(r.url()).pathname)) writes.push(r.url());
    });
    await button('Record a voice note').press('Enter');
    await button('Send voice note').waitFor();
    await page.waitForTimeout(800);
    await page.goBack();
    await row.tap();
    await button('Resume voice note').waitFor();
    const words = 'Check the ramp at the hall.';
    await field(page).fill(words);
    expect(put('Reserve a van?', ['Friday', 'Saturday'])).toBe(key);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await button('Friday').waitFor();
    const remove = button('Delete this recording');
    await remove.waitFor();
    expect(await field(page).inputValue()).toBe('');
    const restore = button('Restore earlier text');
    expect(await restore.count()).toBe(1);

    // Simulate the smaller available area above a phone keyboard.
    await page.setViewportSize({ width: 320, height: 360 });
    const reachable = async (control: Locator) => {
      await control.scrollIntoViewIfNeeded();
      await expect.poll(() => control.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      })).toBe(true);
    };
    await reachable(field(page));
    await reachable(remove);
    await reachable(restore);
    await restore.tap();
    await page.keyboard.type(' 12');
    expect(await field(page).inputValue()).toBe(words + ' 12');
    await reachable(field(page));
    await reachable(remove);
    expect(writes).toEqual([]);
  } finally { await ctx.close(); }
});
