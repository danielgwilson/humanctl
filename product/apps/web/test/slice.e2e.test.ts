// The first working path on the page, end to end with real processes and a real browser: the server on an
// ephemeral loopback port (temp data folder, temp HOME), the person signed in through the proxy headers, an agent
// token used by humanctl. The agent posts a question; the phone shows it within 5 s with no reload; a tap
// answers it; the agent's wait prints the answer. Then a one-card board: the CLI puts it, the phone opens it from
// the Taste tab, a comment is sent, a swipe answers the card, the wait prints the vote, and a reload keeps both.

import fs from 'node:fs';
import path from 'node:path';

import { commit, openDataFolder } from '@humanctl/db';
import type { Browser, Locator } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, swipe, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

beforeAll(async () => {
  s = await startSlice();
  browser = await launch();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

describe('the page on the first path', () => {
  it('shows a new post live, answers it with a tap, and the agent hears the answer', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(s.url);
    await page.getByText('Nothing here yet').waitFor({ timeout: 10_000 });

    const title = 'Ship the search bar tonight?';
    const doc = { title, blocks: [{ type: 'text', text: 'It stays above the keyboard now.' }, { type: 'choices', question: 'Merge it?', options: [{ id: 'yes', label: 'Ship it' }, { id: 'no', label: 'Wait' }] }] };
    const t0 = Date.now();
    const post = s.cli(['post', '-', '--id', 'q1', '--workspace', 'e2e'], JSON.stringify(doc));
    expect(post.status, post.err).toBe(0);
    await page.getByRole('heading', { name: title }).waitFor({ timeout: 5000 });
    const shown = Date.now() - t0;
    expect(shown).toBeLessThan(5000);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    expect(await page.getByRole('menuitem', { name: /^Needs you/ }).textContent()).toContain('1');
    await page.keyboard.press('Escape');

    const w = await s.wait(['--post', 'q1', '--workspace', 'e2e']);
    const t1 = Date.now();
    await page.getByRole('button', { name: 'Ship it' }).tap();
    const line = JSON.parse(await w.line()) as Record<string, unknown>;
    const heard = Date.now() - t1;
    expect(line).toMatchObject({ post: 'post:agent-box/e2e/q1', choice: 'yes', voter: 'robin' });
    expect(heard).toBeLessThan(5000);
    expect(await w.exited).toBe(0);
    await page.getByText('You chose Ship it').waitFor({ timeout: 5000 });
    expect(errors).toEqual([]);
    console.log(`page: post on screen ${shown} ms after the CLI started; answer heard by the wait ${heard} ms after the tap`);
    await ctx.close();
  }, 60_000);

  it('answers a one-card board by swipe, saves a comment, and keeps both over a reload', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${s.url}/taste`);
    await page.getByText('No boards yet').waitFor({ timeout: 10_000 });

    const board = { meta: { title: 'One card', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Plans', why: 'What ships this week.', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it this week' }] }] }] };
    const put = s.cli(['boards', 'put', '-', '--id', 'b1'], JSON.stringify(board));
    expect(put.status, put.err).toBe(0);
    // The board arrives on the Taste tab live, with the tab's count.
    await page.getByRole('button', { name: /^One card/ }).tap({ timeout: 5000 });
    await page.getByText('Ship it this week').first().waitFor({ timeout: 5000 });

    // A tap on the card opens its details; the comment bar sends a comment through the API.
    await page.getByRole('group', { name: /^Ship it this week/ }).tap();
    const note = page.getByPlaceholder('Comment on this card');
    await note.waitFor({ timeout: 5000 });
    await note.fill('only after the release notes');
    await page.getByRole('button', { name: 'Send reply' }).tap();
    await page.getByText('only after the release notes').first().waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Close' }).tap();
    await page.waitForTimeout(500);

    const w = await s.wait(['--board', 'b1', '--card', 'c1']);
    const card = await page.getByRole('group', { name: /^Ship it this week/ }).boundingBox();
    if (!card) throw new Error('no card on screen');
    const from = { x: card.x + card.width / 2, y: card.y + card.height * 0.4 };
    const t0 = Date.now();
    await swipe(ctx, page, from, { x: from.x + 260, y: from.y + 10 });
    const vote = JSON.parse(await w.line()) as Record<string, unknown>;
    const heard = Date.now() - t0;
    expect(vote).toMatchObject({ board: 'b1', card: 'c1', vote: 'agree', voter: 'robin' });
    expect(heard).toBeLessThan(5000);
    expect(await w.exited).toBe(0);
    await page.getByRole('heading', { name: 'That’s the board.' }).waitFor({ timeout: 5000 });

    // A finished board opens in All cards. Swipe cards returns to the end screen.
    await page.reload();
    await page.locator('[data-slot="board-grid"]').first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Swipe cards' }).tap();
    await page.getByRole('heading', { name: 'That’s the board.' }).waitFor({ timeout: 10_000 });
    await page.getByText('1 of 1 answered', { exact: true }).waitFor();
    // A reload kept the vote but started a new history. Browsing back cannot undo that answer.
    expect(await page.getByRole('button', { name: 'Undo last answer' }).count()).toBe(0);
    await page.getByRole('button', { name: 'Previous card', exact: true }).tap();
    await page.getByRole('group', { name: /^Ship it this week/ }).tap();
    // The comment is in the thread, and the bar is empty again.
    await page.getByText('only after the release notes').first().waitFor({ timeout: 5000 });
    expect(await page.getByPlaceholder('Comment on this card').inputValue()).toBe('');
    const votes = (await (await fetch(`${s.url}/api/boards/b1`, { headers: s.api })).json()) as { cardList: { vote: string | null; note: string | null }[] };
    expect(votes.cardList).toMatchObject([{ vote: 'agree', note: 'only after the release notes' }]);
    expect(errors).toEqual([]);
    console.log(`page: swipe heard by the wait ${heard} ms after the finger landed`);
    await ctx.close();
  }, 90_000);

  it('marks a review read after three seconds without acknowledging it and preserves a manual unread until close', async () => {
    const doc = { title: 'Review the cache change', blocks: [{ type: 'text', text: 'Two files.' }, { type: 'review', text: 'Read the diff before I merge.' }] };
    const put = s.cli(['post', '-', '--id', 'r1', '--workspace', 'e2e'], JSON.stringify(doc));
    expect(put.status, put.err).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${s.url}/i/agent-box/e2e/r1`);
    const view = async (): Promise<{ needsYou: boolean; readAt: string | null; seenAt: string | null }> => (await (await fetch(`${s.url}/api/posts/agent-box/e2e/r1`, { headers: s.api })).json()) as { needsYou: boolean; readAt: string | null; seenAt: string | null };
    // Before three seconds, the title bar says Post, the post is unread and the reply row has no Seen button.
    await page.getByText('Post', { exact: true }).first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1000);
    expect((await view()).readAt).toBeFalsy();
    expect(await page.getByRole('button', { name: /^(Seen|Unread|Mark unread)$/ }).count()).toBe(0);
    // Reading by opening leaves the review pending.
    await expect.poll(async () => (await view()).readAt, { timeout: 6000 }).toBeTruthy();
    expect(await view()).toMatchObject({ needsYou: true, seenAt: null });
    // S reads it by hand, which settles it (the poster's ack): one action, though opening already stamped it read.
    await page.waitForTimeout(700);
    await page.keyboard.press('s');
    await expect.poll(async () => (await view()).needsYou, { timeout: 5000 }).toBe(false);
    expect((await view()).seenAt).toBeTruthy();
    await page.waitForTimeout(700);
    // S marks the review unread again. The timer stays disabled until the post closes.
    await page.keyboard.press('s');
    await expect.poll(async () => (await view()).readAt, { timeout: 5000 }).toBeFalsy();
    expect((await view()).needsYou).toBe(true);
    await page.waitForTimeout(4000);
    expect((await view()).readAt).toBeFalsy();
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('sends review text as a reply and reports rejected answers in a toast', async () => {
    const doc = { title: 'Review the router change', blocks: [{ type: 'review', text: 'Read the diff before I merge.' }] };
    expect(s.cli(['post', '-', '--id', 'r2', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ask = { title: 'Merge the router change?', blocks: [{ type: 'choices', question: 'Merge it?', options: [{ id: 'yes', label: 'Merge' }, { id: 'no', label: 'Hold' }] }] };
    expect(s.cli(['post', '-', '--id', 'q2', '--workspace', 'e2e'], JSON.stringify(ask)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/i/agent-box/e2e/r2`);
    const field = page.getByPlaceholder(/^Reply to /);
    await field.tap({ timeout: 10_000 });
    await page.keyboard.type('Looks right to me');
    await page.getByRole('button', { name: 'Send reply' }).tap();
    await page.getByText('Looks right to me').first().waitFor({ timeout: 5000 });
    const r2 = (await (await fetch(`${s.url}/api/posts/agent-box/e2e/r2`, { headers: s.api })).json()) as { answer: unknown; replies: Array<{ text: string }> };
    expect(r2.answer).toBeNull();
    expect(r2.replies.map((r) => r.text)).toContain('Looks right to me');
    // The ask is answered elsewhere first; a tap here is refused, and the toast says so. The live stream is held
    // off, so the page still shows the buttons when the answer lands elsewhere.
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(`${s.url}/i/agent-box/e2e/q2`);
    const merge = page.locator('[data-slot="answer-strip"]').getByRole('button', { name: 'Merge' });
    await merge.waitFor({ timeout: 10_000 });
    const other = await fetch(`${s.url}/api/posts/agent-box/e2e/q2/answer`, { method: 'POST', headers: { ...s.api, 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify({ choiceId: 'no' }) });
    expect(other.status).toBe(200);
    await merge.tap();
    await page.getByRole('status').filter({ hasText: 'Already answered somewhere else' }).waitFor({ timeout: 5000 });
    await ctx.close();
  }, 60_000);

  it('leaves the post with one Back press after a reload with the viewer open', async () => {
    const doc = { title: 'A post with a page', blocks: [{ type: 'link', url: 'https://example.com/guide', label: 'Guide' }] };
    expect(s.cli(['post', '-', '--id', 'v1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'A post with a page' }).click();
    await page.locator('[data-slot="push-screen"][aria-hidden="false"]').waitFor({ timeout: 5000 });
    // The viewer's history entry, as opening a picture or page leaves it.
    await page.evaluate(() => window.history.pushState({ humanctl: 'view', items: [{ kind: 'page', url: '/', title: 'x' }], index: 0, share: true }, '', `${location.pathname}#view`));
    await page.reload();
    await page.locator('[data-slot="push-screen"][aria-hidden="false"]').waitFor({ timeout: 10_000 });
    expect(await page.evaluate(() => window.location.hash)).toBe('');
    await page.locator('[data-slot="nav-bar"]').getByRole('button').first().click();
    await page.waitForFunction(() => window.location.pathname === '/', undefined, { timeout: 5000 });
    await ctx.close();
  }, 60_000);

  it('uses J to focus a post and 1 to answer its ask from the feed', async () => {
    const ask = { title: 'Ship the key test tonight?', blocks: [{ type: 'choices', question: 'Ship it?', options: [{ id: 'yes', label: 'Ship' }, { id: 'no', label: 'Wait' }] }] };
    expect(s.cli(['post', '-', '--id', 'k1', '--workspace', 'e2e'], JSON.stringify(ask)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Ship the key test tonight?' }).waitFor({ timeout: 10_000 });
    await page.keyboard.press('j');
    const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
    expect(focused).toMatch(/Ship the key test tonight\?$/);
    await page.keyboard.press('1');
    await page.getByText('You chose Ship').first().waitFor({ timeout: 5000 });
    await ctx.close();
  }, 60_000);

  it('returns to the top of the filtered feed from an open post and clears the filter with Escape', async () => {
    for (let i = 1; i <= 10; i += 1) {
      const doc = { title: `Narrow filler ${i}`, blocks: [{ type: 'text', text: 'A paragraph long enough to take a few lines, so the feed is taller than the window.' }] };
      expect(s.cli(['post', '-', '--id', `n${i}`, '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Narrow filler 1', exact: true }).waitFor({ timeout: 10_000 });
    await page.getByRole('heading', { name: 'Narrow filler 1', exact: true }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
    await page.getByRole('heading', { name: 'Narrow filler 1', exact: true }).click();
    const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    await open.waitFor({ timeout: 5000 });
    await open.locator('.post-machine').click();
    await page.waitForFunction(() => window.location.search.startsWith('?machine='), undefined, { timeout: 5000 });
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.location.search === '', undefined, { timeout: 5000 });
    await ctx.close();
  }, 90_000);

  it('expands the selected answer across the row, collapses the other option and draws a check', async () => {
    const doc = { title: 'Settle the deploy?', blocks: [{ type: 'choices', question: 'Deploy it?', options: [{ id: 'yes', label: 'Deploy' }, { id: 'no', label: 'Hold' }] }] };
    expect(s.cli(['post', '-', '--id', 'st1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The answer is held back a moment, so the held phase can be seen.
    await page.route('**/api/posts/agent-box/e2e/st1/answer', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue(); });
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Settle the deploy?' });
    await row.getByRole('button', { name: 'Deploy' }).tap({ timeout: 10_000 });
    await page.waitForTimeout(300);
    const held = await row.evaluate((r) => {
      const z = r.querySelector('.answer-settle-zone.is-settling');
      const b = [...(z?.querySelectorAll<HTMLElement>('[data-slot="button"]') ?? [])];
      return { zone: Boolean(z), widths: b.map((x) => Math.round(x.getBoundingClientRect().width)), full: Math.round(z?.getBoundingClientRect().width ?? 0), other: b[1] ? getComputedStyle(b[1]).opacity : '' };
    });
    expect(held.zone).toBe(true);
    expect(held.widths[0]).toBe(held.full);
    expect(Number(held.other)).toBe(0);
    expect(await row.getByText('Sending', { exact: true }).count()).toBe(0);
    // Landed: the row ends on the page's own settled line, and the settle is gone.
    await row.locator('[data-slot="settled-answer"]').filter({ hasText: 'You chose Deploy' }).waitFor({ timeout: 5000 });
    await expect.poll(async () => row.locator('[data-slot="answer-settle"]').count(), { timeout: 3000 }).toBe(0);
    const p = (await (await fetch(`${s.url}/api/posts/agent-box/e2e/st1`, { headers: s.api })).json()) as { answer: { choiceId: string } | null };
    expect(p.answer?.choiceId).toBe('yes');
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('animates the next answer when the previous row leaves Needs you during its animation', async () => {
    for (const id of ['sn1', 'sn2']) {
      const doc = { title: `Settle in the needs view ${id}`, blocks: [{ type: 'choices', question: 'Go?', options: [{ id: 'yes', label: `Go ${id}` }, { id: 'no', label: `Stop ${id}` }] }] };
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    // Each answer is held back a moment, so the first row leaves while its settle plays and the second can be seen.
    await page.route('**/api/posts/agent-box/e2e/sn*/answer', async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue(); });
    await page.goto(s.url);
    await moreItem(page, /^Needs you/, 'tap');
    const row = (id: string) => page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: `Settle in the needs view ${id}` });
    await row('sn1').getByRole('button', { name: 'Go sn1' }).tap({ timeout: 10_000 });
    await expect.poll(async () => row('sn1').count(), { timeout: 5000 }).toBe(0);
    await row('sn2').getByRole('button', { name: 'Go sn2' }).tap();
    await page.waitForTimeout(150);
    expect(await row('sn2').locator('.answer-settle-zone.is-settling').count()).toBe(1);
    expect(await row('sn2').getByText('Sending', { exact: true }).count()).toBe(0);
    await ctx.close();
  }, 60_000);

  it('expands and shrinks posts on taps and opens them in place on Enter', async () => {
    const doc = { title: 'Grow from the row', blocks: [{ type: 'text', text: 'The card opens where it was.' }] };
    expect(s.cli(['post', '-', '--id', 'g1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Grow from the row' });
    await row.waitFor({ timeout: 10_000 });
    const screen = page.locator('[data-slot="push-screen"]').first();
    const mid = async (): Promise<{ growing: boolean; clip: string; src: boolean }> => page.evaluate(() => {
      const sc = document.querySelector('[data-slot="push-screen"]');
      const r = document.querySelector('[data-slot="post-card"][data-variant="row"].is-grow-src');
      return { growing: Boolean(sc?.classList.contains('is-growing')), clip: sc ? getComputedStyle(sc).clipPath : '', src: Boolean(r) };
    });
    // A tap: mid-way the screen is clipped to a box and the row's parts are in flight; then it rests full screen.
    await row.getByRole('heading', { name: 'Grow from the row' }).tap();
    await page.waitForTimeout(120);
    const opening = await mid();
    expect(opening.growing).toBe(true);
    expect(opening.clip).toMatch(/^inset\(/);
    expect(opening.src).toBe(true);
    await expect.poll(mid, { timeout: 2000 }).toEqual({ growing: false, clip: 'none', src: false });
    expect(await screen.getAttribute('aria-hidden')).toBe('false');
    // The back button: the card shrinks into the row, then the post closes through the history.
    await screen.locator('[data-slot="nav-bar"]').getByRole('button').first().tap();
    await page.waitForTimeout(120);
    expect((await mid()).growing).toBe(true);
    expect(new URL(page.url()).pathname).toMatch(/^\/i\//);
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 3000 }).toBe('/');
    await expect.poll(mid, { timeout: 2000 }).toEqual({ growing: false, clip: 'none', src: false });
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState !== 'finished').length)).toBe(0);
    // Enter on a focused row opens the post in place, with no motion, and it stays open: the key press does not go on
    // to press the back button that takes the focus.
    await row.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => screen.getAttribute('aria-hidden'), { timeout: 2000 }).toBe('false');
    expect((await mid()).growing).toBe(false);
    // Reply also expands the row and focuses the reply field.
    await page.keyboard.press('Escape');
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 3000 }).toBe('/');
    await row.getByRole('button', { name: /^Reply/ }).tap();
    await page.waitForTimeout(120);
    expect((await mid()).growing).toBe(true);
    await expect.poll(mid, { timeout: 2000 }).toEqual({ growing: false, clip: 'none', src: false });
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA');
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('refreshes with the dial after a full pull at the top, skipping short pulls and chart gestures', async () => {
    // Touching the chart at the top starts scrubbing and should never refresh the feed.
    expect(s.cli(['post', '-', '--id', 'pc1', '--workspace', 'e2e'], JSON.stringify({ title: 'A chart on top', blocks: [{ type: 'chart', unit: 'deploys', values: [3, 9, 4, 12], labels: ['Mon', 'Tue', 'Wed', 'Thu'] }] })).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    let reads = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/feed') reads += 1; });
    await page.goto(s.url);
    await page.locator('[data-slot="feed-shell"] [data-slot="pull-mark"]').waitFor({ state: 'attached', timeout: 10_000 });
    await page.locator('[data-slot="post-chart"]').first().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    const before = reads;
    const mark = page.locator('[data-slot="pull-mark"]');
    // Pulls start on the large title, which is always at the top, whatever post is newest.
    const title = await page.locator('#feed-title').boundingBox();
    if (!title) throw new Error('no large title');
    const from = { x: title.x + 24, y: title.y + title.height / 2 };
    // A short pull springs back and reloads nothing.
    await swipe(ctx, page, from, { x: from.x + 4, y: from.y + 80 });
    await page.waitForTimeout(800);
    expect(reads).toBe(before);
    // A long pull that starts on the chart is the chart's.
    const plot = await page.locator('[data-slot="post-chart"] .post-chart-plot').first().boundingBox();
    if (!plot) throw new Error('no chart plot');
    await swipe(ctx, page, { x: plot.x + plot.width / 2, y: plot.y + 10 }, { x: plot.x + plot.width / 2 + 4, y: plot.y + 270 });
    await page.waitForTimeout(800);
    expect(reads).toBe(before);
    expect(await mark.getAttribute('class')).toBe('pull-mark');
    // Past the line from the title: the mark lights and pulses, the feed is read again, and the mark lets go.
    await page.evaluate(() => window.scrollTo(0, 0));
    await swipe(ctx, page, from, { x: from.x + 4, y: from.y + 260 });
    await expect.poll(async () => mark.getAttribute('class'), { timeout: 2000 }).toMatch(/is-spin/);
    await page.getByRole('status').filter({ hasText: 'Refreshing' }).waitFor({ state: 'attached', timeout: 2000 });
    await expect.poll(() => reads, { timeout: 5000 }).toBeGreaterThan(before);
    await expect.poll(async () => mark.getAttribute('class'), { timeout: 3000 }).toBe('pull-mark');
    expect(await page.locator('.feed-main').getAttribute('class')).not.toMatch(/is-pull/);
    await ctx.close();
  }, 60_000);

  it('enables the light page in the head script after two quick stops', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    // Simulate a second visible page stopping four seconds after startup (hub:life:v1).
    await ctx.addInitScript(() => {
      // Once: the reload that Load the full page does must read the page's own record.
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const now = Date.now();
      sessionStorage.setItem('hub:life:v1', JSON.stringify({ id: 'x', t0: now - 5000, at: now - 1000, vis: 'visible', end: '', path: '/', surface: 'web', build: 'dev', deaths: 1, light: false, crumbs: [[0, 'boot', ''], [900, 'render', '40']] }));
    });
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByText('Light page').waitFor({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.dataset.light)).toBe('');
    // The life script runs first, right after <meta charset>, which stays in the page's first 1024 bytes.
    const life = await page.evaluate(() => ({ head: [...document.head.children].slice(0, 2).map((e) => e.tagName), charsetAt: document.documentElement.outerHTML.indexOf('charset'), deaths: window.__hubLife?.deaths, stored: localStorage.getItem('hub:light:v1') !== null }));
    expect(life).toMatchObject({ head: ['META', 'SCRIPT'], deaths: 2, stored: true });
    expect(life.charsetAt).toBeLessThan(1024);
    await page.getByRole('button', { name: 'Load the full page' }).tap();
    await page.waitForLoadState('load');
    await page.waitForFunction(() => document.documentElement.dataset.light === undefined, undefined, { timeout: 10_000 });
    expect(await page.evaluate(() => localStorage.getItem('hub:light:v1'))).toBeNull();
    await ctx.close();
  }, 60_000);

  it('shows cached rows on startup except newly hidden posts and uses placeholders without a cache', async () => {
    for (const [id, title] of [['k1', 'Kept from the last visit'], ['k2', 'Hidden since the last visit']] as const) {
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify({ title, blocks: [{ type: 'text', text: 'Cold open.' }] })).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // The feed read is held until let go, so what draws before it is what the page had.
    let hold = true;
    await page.route((u) => u.pathname === '/api/feed', async (r) => {
      while (hold) await new Promise((ok) => setTimeout(ok, 50));
      await r.continue();
    });
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url);
    await page.locator('[data-slot="feed-skeleton"]').waitFor({ timeout: 5000 });
    hold = false;
    await page.getByRole('heading', { name: 'Hidden since the last visit' }).waitFor({ timeout: 10_000 });
    expect(await page.locator('[data-slot="feed-skeleton"]').count()).toBe(0);
    const copied = async (): Promise<string[]> => page.evaluate(() => ((JSON.parse(localStorage.getItem('hub:feed:v2' + ':' + document.documentElement.dataset.humanctlProfile) ?? 'null') as { feed: Array<{ key: string }> } | null)?.feed ?? []).map((p) => p.key));
    expect(await copied()).toEqual(expect.arrayContaining(['post:agent-box/e2e/k1', 'post:agent-box/e2e/k2']));

    // Hidden from somewhere else while the page was away.
    const folder = openDataFolder(s.data);
    const owner = String((folder.db.prepare('SELECT owner_id FROM posts LIMIT 1').get() as { owner_id: string }).owner_id);
    commit(folder.db, [{ type: 'hide.set', ownerId: owner, actor: 'system', auth: 'system', source: 'cli', payload: { scope: 'item', key: 'post:agent-box/e2e/k2', hidden: true } }]);
    folder.db.close();

    hold = true;
    await page.reload();
    await page.getByRole('heading', { name: 'Kept from the last visit' }).waitFor({ timeout: 3000 });
    expect(await page.getByRole('heading', { name: 'Hidden since the last visit' }).count()).toBe(0);
    expect(await page.locator('[data-slot="feed-skeleton"]').count()).toBe(0);
    expect(await copied()).not.toContain('post:agent-box/e2e/k2');
    hold = false;
    await page.waitForTimeout(500);
    expect(await page.getByRole('heading', { name: 'Hidden since the last visit' }).count()).toBe(0);

    // Hidden posts can now appear on screen but must stay out of the cache.
    await moreItem(page, /^Show hidden/, 'tap');
    await page.getByRole('heading', { name: 'Hidden since the last visit' }).waitFor({ timeout: 5000 });
    expect(await copied()).not.toContain('post:agent-box/e2e/k2');
    // Hidden off: the copy goes, and the next plain read writes it again without the hidden post.
    await moreItem(page, 'Hide again', 'tap');
    await expect.poll(async () => page.getByRole('heading', { name: 'Hidden since the last visit' }).count(), { timeout: 5000 }).toBe(0);
    await page.reload();
    await page.getByRole('heading', { name: 'Kept from the last visit' }).waitFor({ timeout: 5000 });
    await expect.poll(copied, { timeout: 5000 }).toContain('post:agent-box/e2e/k1');
    expect(await copied()).not.toContain('post:agent-box/e2e/k2');
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('hides a post from the menu, closes the menu on scroll and offers Show after a snooze', async () => {
    for (const [id, title] of [['mg1', 'Hide me from the menu'], ['mg2', 'Wake me in a moment']] as const) {
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify({ title, blocks: [{ type: 'text', text: 'Menu gaps.' }] })).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = (t: string) => page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: t });
    const menu = page.locator('[data-slot="post-menu"]');
    // A scroll after the first 300 ms puts the menu away.
    await row('Wake me in a moment').getByRole('button', { name: 'More actions' }).click({ timeout: 10_000 });
    await expect.poll(async () => menu.getAttribute('aria-hidden'), { timeout: 2000 }).toBe('false');
    await page.waitForTimeout(400);
    // Room to scroll however few posts the feed holds.
    await page.evaluate(() => { document.body.style.minHeight = '4000px'; window.scrollBy(0, 120); });
    await expect.poll(async () => menu.getAttribute('aria-hidden'), { timeout: 2000 }).toBe('true');
    await page.evaluate(() => { document.body.style.minHeight = ''; window.scrollTo(0, 0); });
    // Hide post from the menu: the post leaves the feed and the server holds it hidden.
    await row('Hide me from the menu').getByRole('button', { name: 'More actions' }).click();
    await menu.getByRole('menuitem', { name: 'Hide post' }).click();
    await expect.poll(async () => row('Hide me from the menu').count(), { timeout: 5000 }).toBe(0);
    expect((await fetch(`${s.url}/api/posts/agent-box/e2e/mg1`, { headers: s.api })).status).toBe(403);
    // A snooze that ends while the page is open: a toast says so, with Show.
    const until = new Date(Date.now() + 2500).toISOString();
    const r = await page.evaluate(async (u) => (await fetch('/api/posts/agent-box/e2e/mg2/marks', { method: 'POST', headers: { 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify({ mark: 'snoozed', on: true, until: u }) })).status, until);
    expect(r).toBe(200);
    await page.reload();
    await page.locator('[data-snoozed]').filter({ hasText: 'Wake me in a moment' }).waitFor({ timeout: 5000 });
    await page.getByRole('status').filter({ hasText: 'Back from snooze: Wake me in a moment' }).waitFor({ timeout: 8000 });
    await page.locator('[data-slot="toast"]').getByRole('button', { name: 'Show' }).click();
    // Show focuses the returning post and brings its tag into view.
    await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-id')), { timeout: 3000 }).toBe('post:agent-box/e2e/mg2');
    await row('Wake me in a moment').getByText('Back from snooze').waitFor({ timeout: 3000 });
    await ctx.close();
  }, 60_000);

  it('waits for fresh server data before reporting page_ready', async () => {
    expect(s.cli(['post', '-', '--id', 'prd1', '--workspace', 'e2e'], JSON.stringify({ title: 'Ready after the read', blocks: [{ type: 'text', text: 'Timing.' }] })).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Ready after the read' }).waitFor({ timeout: 10_000 });
    // The next load draws the device's copy at once while the read is held: no render crumb yet.
    let hold = true;
    await page.route((u) => u.pathname === '/api/feed', async (r) => {
      while (hold) await new Promise((ok) => setTimeout(ok, 50));
      await r.continue();
    });
    await page.reload();
    await page.getByRole('heading', { name: 'Ready after the read' }).waitFor({ timeout: 3000 });
    const crumbs = async (): Promise<string[]> => page.evaluate(() => ((JSON.parse(sessionStorage.getItem('hub:life:v1') ?? 'null') as { crumbs?: Array<[number, string]> } | null)?.crumbs ?? []).map((c) => c[1]));
    await page.waitForTimeout(400);
    expect(await crumbs()).not.toContain('render');
    hold = false;
    await expect.poll(crumbs, { timeout: 5000 }).toContain('painted');
    const after = await crumbs();
    expect(after.indexOf('state')).toBeGreaterThan(-1);
    expect(after.indexOf('state')).toBeLessThan(after.indexOf('render'));
    await ctx.close();
  }, 60_000);

  it('remembers new posts received on Taste and shows a toast there when a snooze ends', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    expect(s.cli(['post', '-', '--id', 'wt1', '--workspace', 'e2e'], JSON.stringify({ title: 'Wake on Taste', blocks: [{ type: 'text', text: 'Snoozed briefly.' }] })).status).toBe(0);
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Wake on Taste' }).waitFor({ timeout: 10_000 });
    const until = new Date(Date.now() + 4000).toISOString();
    expect(await page.evaluate(async (u) => (await fetch('/api/posts/agent-box/e2e/wt1/marks', { method: 'POST', headers: { 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify({ mark: 'snoozed', on: true, until: u }) })).status, until)).toBe(200);
    await page.reload();
    await page.locator('[data-snoozed]').filter({ hasText: 'Wake on Taste' }).waitFor({ timeout: 5000 });
    // To Taste. An ask lands there live; it is not lost when the feed comes back.
    await page.getByRole('button', { name: /^Taste/ }).first().tap();
    await page.waitForURL(/\/taste/, { timeout: 5000 });
    const ask = { title: 'Arrived while Taste showed', blocks: [{ type: 'choices', question: 'Go?', options: [{ id: 'yes', label: 'Go on' }, { id: 'no', label: 'Wait' }] }] };
    expect(s.cli(['post', '-', '--id', 'wt2', '--workspace', 'e2e'], JSON.stringify(ask)).status).toBe(0);
    // The snooze ends while Taste shows: the toast says so there.
    await page.getByRole('status').filter({ hasText: 'Back from snooze: Wake on Taste' }).waitFor({ timeout: 8000 });
    expect(new URL(page.url()).pathname).toMatch(/^\/taste/);
    // Show goes to the feed and to the post.
    await page.locator('[data-slot="toast"]').getByRole('button', { name: 'Show' }).tap();
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 3000 }).toBe('/');
    await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-id')), { timeout: 3000 }).toBe('post:agent-box/e2e/wt1');
    // The ask that landed on Taste rings its dot on the feed.
    const arrived = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Arrived while Taste showed' });
    await arrived.waitFor({ timeout: 5000 });
    expect(await arrived.locator('.unread-dot').getAttribute('class')).toMatch(/animate-dot-ring/);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('holds a returning post behind the new-post pill when the feed is scrolled down', async () => {
    for (let i = 1; i <= 6; i += 1) {
      expect(s.cli(['post', '-', '--id', `wh${i}`, '--workspace', 'e2e'], JSON.stringify({ title: `Filler under the wake ${i}`, blocks: [{ type: 'text', text: 'A paragraph long enough to take a few lines on the phone, so the feed runs past the screen.' }] })).status).toBe(0);
    }
    expect(s.cli(['post', '-', '--id', 'wh0', '--workspace', 'e2e'], JSON.stringify({ title: 'Wake behind the pill', blocks: [{ type: 'text', text: 'Snoozed briefly.' }] })).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Wake behind the pill' }).waitFor({ timeout: 10_000 });
    const until = new Date(Date.now() + 4000).toISOString();
    expect(await page.evaluate(async (u) => (await fetch('/api/posts/agent-box/e2e/wh0/marks', { method: 'POST', headers: { 'content-type': 'application/json', 'x-humanctl-client': 'page' }, body: JSON.stringify({ mark: 'snoozed', on: true, until: u }) })).status, until)).toBe(200);
    await page.reload();
    await page.locator('[data-snoozed]').filter({ hasText: 'Wake behind the pill' }).waitFor({ timeout: 5000 });
    await page.evaluate(() => { document.body.style.minHeight = '4000px'; window.scrollTo(0, 800); });
    // The wake: the pill says one new post, and the post is not drawn until it is tapped.
    const pill = page.getByRole('button', { name: '1 new post' });
    await pill.waitFor({ timeout: 8000 });
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Wake behind the pill' });
    expect(await row.count()).toBe(0);
    await pill.tap();
    await row.getByText('Back from snooze').waitFor({ timeout: 5000 });
    await ctx.close();
  }, 60_000);

  it('animates rows moved by a tap and immediately moves rows changed by keyboard', async () => {
    for (const [id, title] of [['gl1', 'Glide me to the top'], ['gl2', 'Newer than the glide']] as const) {
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify({ title, blocks: [{ type: 'text', text: 'Rows that move.' }] })).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Glide me to the top' });
    await row.waitFor({ timeout: 10_000 });
    // Glides only: a focus or hover background is a CSS transition of its own.
    const moving = async (): Promise<number> => row.evaluate((n) => n.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.getKeyframes().some((k) => 'transform' in k)).length);
    // Pin to the top by tap: the row glides up from where it was.
    await row.getByRole('button', { name: 'More actions' }).click();
    await page.locator('[data-slot="post-menu"]').getByRole('menuitem', { name: 'Pin to the top' }).click();
    await page.waitForTimeout(60);
    expect(await moving()).toBeGreaterThan(0);
    await row.getByText('Pinned').waitFor({ timeout: 3000 });
    await page.waitForTimeout(600);
    // Unpin by key (P on the focused row): it moves back at once.
    await row.focus();
    await page.keyboard.press('p');
    await page.waitForTimeout(60);
    expect(await moving()).toBe(0);
    await expect.poll(async () => row.getByText('Pinned').count(), { timeout: 3000 }).toBe(0);
    await ctx.close();
  }, 60_000);

  it("shows a cached color preview while an image loads and sharpens it on completion", async () => {
    const pics = path.resolve(import.meta.dirname, '../../../packages/ui/catalog/fixtures/pictures');
    fs.copyFileSync(path.join(pics, 'radar.png'), path.join(s.home, 'radar-blur.png'));
    const put = s.cli(['post', '-', '--id', 'bl1', '--workspace', 'e2e'], JSON.stringify({ title: 'A picture that loads', blocks: [{ type: 'image', path: 'radar-blur.png' }] }));
    expect(put.status, put.err).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const img = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'A picture that loads' }).locator('img.media-shot');
    await img.waitFor({ timeout: 10_000 });
    // The first load learns a 16 px copy.
    await expect.poll(async () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('hub:lq:v1' + ':' + document.documentElement.dataset.humanctlProfile) ?? '{}') as object).length), { timeout: 5000 }).toBeGreaterThan(0);
    // The next load: the picture held back a moment shows the copy behind it, then sharpens and lets it go.
    await page.route('**/api/files/**', async (r) => { await new Promise((ok) => setTimeout(ok, 600)); await r.continue(); });
    await page.reload();
    await img.waitFor({ timeout: 10_000 });
    await expect.poll(async () => img.evaluate((n) => [n.classList.contains('is-blur'), getComputedStyle(n).backgroundImage.startsWith('url("data:image/jpeg')]), { timeout: 3000 }).toEqual([true, true]);
    await expect.poll(async () => img.evaluate((n) => n.classList.contains('is-blur')), { timeout: 5000 }).toBe(false);
    await ctx.close();
  }, 60_000);

  it("shows the Needs you count on the installed app icon and asks once for permission", async () => {
    const ask = { title: 'Count me on the icon', blocks: [{ type: 'choices', question: 'Go?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }] };
    expect(s.cli(['post', '-', '--id', 'bd1', '--workspace', 'e2e'], JSON.stringify(ask)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    // The installed app on a device with the Badging API, notifications not yet asked.
    await ctx.addInitScript(() => {
      const w = window as unknown as { __badges: number[]; Notification: unknown };
      w.__badges = [];
      Object.assign(navigator, {
        setAppBadge: (n: number) => { w.__badges.push(n); return Promise.resolve(); },
        clearAppBadge: () => { w.__badges.push(0); return Promise.resolve(); },
      });
      Object.defineProperty(navigator, 'standalone', { value: true });
      const N: { (): void; permission: string; requestPermission: () => Promise<string> } = Object.assign(function Notification(): void { /* a stand-in */ }, {
        permission: 'default',
        requestPermission: (): Promise<string> => { N.permission = 'granted'; return Promise.resolve('granted'); },
      });
      w.Notification = N;
    });
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Count me on the icon' }).waitFor({ timeout: 10_000 });
    const needs = await (await fetch(`${s.url}/api/feed?limit=200`, { headers: s.person })).json() as { needsYou: number };
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __badges: number[] }).__badges.at(-1)), { timeout: 3000 }).toBe(needs.needsYou);
    const toast = page.locator('[data-slot="toast"]');
    await toast.filter({ hasText: 'Show needs-you on the app icon?' }).waitFor({ timeout: 3000 });
    await toast.getByRole('button', { name: 'Turn on' }).tap();
    await toast.filter({ hasText: 'The app icon now shows the count' }).waitFor({ timeout: 3000 });
    expect(await page.evaluate(() => localStorage.getItem('hub:badge-asked'))).toBe('1');
    // Once per device: a reload does not ask again.
    await page.reload();
    await page.getByRole('heading', { name: 'Count me on the icon' }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);
    expect(await toast.filter({ hasText: 'Show needs-you on the app icon?' }).count()).toBe(0);
    await ctx.close();
  }, 60_000);

  it('a toast rises above the picture and page viewer, as above an open post (html.locked)', async () => {
    const pics = path.resolve(import.meta.dirname, '../../../packages/ui/catalog/fixtures/pictures');
    fs.copyFileSync(path.join(pics, 'radar.png'), path.join(s.home, 'radar-share.png'));
    const put = s.cli(['post', '-', '--id', 'tr1', '--workspace', 'e2e'], JSON.stringify({ title: 'A picture to share', blocks: [{ type: 'image', path: 'radar-share.png' }] }));
    expect(put.status, put.err).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: s.url });
    const page = await ctx.newPage();
    await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); });
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'A picture to share' });
    await row.getByRole('button', { name: /^Open / }).first().click({ timeout: 10_000 });
    const viewer = page.locator('[data-slot="media-viewer"][aria-hidden="false"]');
    await viewer.waitFor({ timeout: 5000 });
    await viewer.getByRole('button', { name: 'Share' }).click();
    const toast = page.locator('[data-slot="toast"]');
    await toast.filter({ hasText: 'Link copied' }).waitFor({ timeout: 3000 });
    expect(await toast.getAttribute('class')).toMatch(/is-raised/);
    await ctx.close();
  }, 60_000);

  it('shows the question beside a separate source summary on the row and the open ask', async () => {
    const title = '#17 Improve the signup form';
    const summary = 'From the factory, about example/garden#17.';
    const prompt = 'With one seat left, should a family of two wait together or split their booking?';
    const made = s.cli(['ask', 'create', '--id', 'field-trip', '--workspace', 'example', '--title', title,
      '--summary', summary, '--prompt', prompt, '--option', 'together|Wait together', '--option', 'split|Split booking']);
    expect(made.status, made.err).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-800');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: title });
    await row.waitFor({ timeout: 10_000 });
    expect(await row.getByText(summary, { exact: true }).isVisible()).toBe(true);
    expect(await row.getByText(prompt, { exact: true }).isVisible()).toBe(true);
    expect(await row.getByRole('group', { name: prompt }).getByRole('button').count()).toBe(2);
    await row.getByRole('heading', { name: title }).tap();
    const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    await open.getByText(summary, { exact: true }).waitFor({ timeout: 5000 });
    expect(await open.getByText(prompt, { exact: true }).isVisible()).toBe(true);
    expect(await open.getByRole('group', { name: prompt }).getByRole('button').count()).toBe(2);
    await ctx.close();
  });

  it("orders Details for an ask without a recommendation and shows Deleted after ask delete", async () => {
    const made = s.cli(['ask', 'create', '--workspace', '.', '--title', 'Pick the payments vendor',
      '--prompt', 'Which vendor?', '--option', 'ours|Ours|Build it here', '--option', 'theirs|Theirs|Buy it',
      '--reason', 'no new dependency', '--unblocks', 'the checkout page', '--why-now', 'launch is Friday', '--if-ignored', 'we ship ours']);
    expect(made.status, made.err).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Pick the payments vendor' });
    await row.waitFor({ timeout: 10_000 });
    expect(await row.getByText('Which vendor?', { exact: true }).count()).toBe(1);
    await row.getByRole('heading', { name: 'Pick the payments vendor' }).click();
    const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    await open.getByText('Details', { exact: true }).click();
    expect(await open.getByText('Which vendor?', { exact: true }).count()).toBe(1);
    const details = open.locator('[data-slot="post-details"]');
    await details.getByText('the checkout page', { exact: true }).waitFor({ timeout: 5000 });
    const rows = await details.locator('.post-details-row').evaluateAll((els) => els.map((e) => [e.querySelector('.post-details-k')?.textContent ?? '', e.querySelector('.post-details-v')?.textContent ?? '']));
    expect(rows.filter(([k]) => ['Unblocks', 'Why now', 'If ignored', 'Why the default'].includes(k ?? ''))).toEqual([
      ['Unblocks', 'the checkout page'], ['Why now', 'launch is Friday'], ['If ignored', 'we ship ours'], ['Why the default', 'no new dependency'],
    ]);
    // Show the reason only once. Omit the Unblocks fact while the ask is open.
    expect(await open.getByText(/^(Why the default|Unblocks|Why now|If ignored): /).count()).toBe(0);
    const unblocksRow = (where: Locator): Locator => where.locator('[data-slot="list-row"]').filter({ hasText: /^Unblocks/ });
    expect(await unblocksRow(open).count()).toBe(0);
    // ask delete keeps the post in the feed with the Deleted label and removes its answer buttons.
    const gone = s.cli(['ask', 'delete', 'pick-the-payments-vendor', '--workspace', '.', '--json']);
    expect(gone.status, gone.err).toBe(0);
    await page.goto(s.url);
    await row.locator('[data-slot="settled-answer"]').filter({ hasText: /^Deleted$/ }).waitFor({ timeout: 10_000 });
    expect(await row.locator('[data-slot="answer-buttons"]').count()).toBe(0);
    // After closing, show Unblocks in both the feed row and the open post.
    expect(await unblocksRow(row).allTextContents()).toEqual(['Unblocksthe checkout page']);
    await row.getByRole('heading', { name: 'Pick the payments vendor' }).click();
    await unblocksRow(open).waitFor({ timeout: 5000 });
    expect(await unblocksRow(open).count()).toBe(1);
    await ctx.close();
  }, 60_000);

  it('shows details.unblocks exactly once after an imported ask is answered', async () => {
    // An ask as an import writes it (apps/server/test/asks.test.ts), into this server's own data folder.
    const folder = openDataFolder(s.data);
    const owner = String((folder.db.prepare('SELECT user_id FROM users LIMIT 1').get() as { user_id: string }).user_id);
    commit(folder.db, [{
      type: 'ask.put', ownerId: owner, actor: 'system', auth: 'system', source: 'import:test',
      origin: { host: 'mac', workspace: 'w', harness: 'claude-code', repo: 'kiln', agent: 'Claude Code' },
      payload: {
        item: { type: 'ask', host: 'mac', workspace: 'w', id: 'deposit' }, title: 'Which deposit for wheel classes?', prompt: 'No-shows cost two seats last month.',
        status: 'open', recommendedBy: 'agent', reason: 'it covers the clay', unblocks: 'the booking flow', createdAt: new Date().toISOString(),
        options: [{ id: 'none', label: 'No deposit', description: 'As today' }, { id: 'small', label: '$25 deposit', description: 'Taken off the class price', recommended: true }],
      },
    }]);
    folder.db.close();
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Which deposit for wheel classes?' });
    await row.waitFor({ timeout: 10_000 });
    const unblocksRow = (where: Locator): Locator => where.locator('[data-slot="list-row"]').filter({ hasText: /^Unblocks/ });
    expect(await unblocksRow(row).count()).toBe(0);
    expect(await row.getByText('Which deposit for wheel classes?', { exact: true }).count()).toBe(1);
    expect(await row.getByText('No-shows cost two seats last month.', { exact: true }).count()).toBe(1);
    await row.getByRole('button', { name: /^\$25 deposit/ }).tap();
    await row.getByText('You chose $25 deposit').waitFor({ timeout: 5000 });
    await unblocksRow(row).waitFor({ timeout: 5000 });
    expect(await unblocksRow(row).allTextContents()).toEqual(['Unblocksthe booking flow']);
    await row.getByRole('heading', { name: 'Which deposit for wheel classes?' }).tap();
    const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    await unblocksRow(open).waitFor({ timeout: 5000 });
    expect(await unblocksRow(open).count()).toBe(1);
    await ctx.close();
  }, 60_000);

  it("opens another tray while the first closes and honors Undo immediately after a full swipe", async () => {
    // Include a pending ask. Tapping the title with a tray open must only close the tray,
    // without activating the Needs you filter.
    expect(s.cli(['post', '-', '--id', 'sw5', '--workspace', 'e2e'], JSON.stringify({ title: 'An ask while swiping', blocks: [{ type: 'choices', question: 'Go?', options: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] }] })).status).toBe(0);
    for (const [id, title] of [['sw2', 'First to swipe'], ['sw3', 'Second to swipe']] as const) {
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify({ title, blocks: [{ type: 'text', text: 'Two rows.' }] })).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = (t: string) => page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: t });
    await row('Second to swipe').waitFor({ timeout: 10_000 });
    const half = async (t: string): Promise<void> => {
      const b = await row(t).boundingBox();
      if (!b) throw new Error('no row');
      const y = b.y + Math.min(40, b.height / 2);
      await swipe(ctx, page, { x: b.x + b.width * 0.7, y }, { x: b.x + b.width * 0.7 - 120, y: y + 4 });
    };
    // Open A, then B: B keeps its tray once A is home; A has none.
    await half('First to swipe');
    // Swiped rows have Read on the left and Archive on the right.
    await row('First to swipe').locator('[data-slot="swipe-tray"]').first().waitFor({ timeout: 3000 });
    await half('Second to swipe');
    await page.waitForTimeout(700);
    expect(await row('Second to swipe').locator('[data-slot="swipe-tray"]').count()).toBe(2);
    expect(await row('Second to swipe').getAttribute('class')).toMatch(/is-swiped/);
    expect(await row('First to swipe').locator('[data-slot="swipe-tray"]').count()).toBe(0);
    expect(await row('First to swipe').getAttribute('class')).not.toMatch(/is-swiped/);
    await page.locator('[data-slot="feed-shell"] h1').first().tap();
    await page.waitForTimeout(600);
    expect(await page.locator('[data-slot="large-title"] button[aria-pressed="true"]').count()).toBe(0);
    expect(await row('Second to swipe').getAttribute('class')).not.toMatch(/is-swiped/);
    // Hold the archive request from a full swipe. Undo before the response must return the post to the feed.
    let first = true;
    const sent: unknown[] = [];
    let answered = 0;
    page.on('response', (res) => { if (res.url().includes('/api/posts/agent-box/e2e/sw3/archive')) answered += 1; });
    await page.route('**/api/posts/agent-box/e2e/sw3/archive**', async (r) => {
      sent.push((JSON.parse(r.request().postData() ?? '{}') as { on?: unknown }).on);
      if (first) { first = false; await new Promise((ok) => setTimeout(ok, 800)); }
      await r.continue();
    });
    const b = await row('Second to swipe').boundingBox();
    if (!b) throw new Error('no row');
    const y = b.y + Math.min(40, b.height / 2);
    // The finger rests before it lifts: lifted at speed, Chrome flings and eats the Undo tap that follows (no click
    // at all), which says nothing about the page.
    await swipe(ctx, page, { x: b.x + b.width - 30, y }, { x: b.x + 30, y: y + 4 }, 12, 160, 300);
    await expect.poll(async () => row('Second to swipe').count(), { timeout: 3000 }).toBe(0);
    await page.locator('[data-slot="toast"]').filter({ hasText: 'Archived' }).getByRole('button', { name: 'Undo' }).tap({ timeout: 3000 });
    const archived = async (): Promise<unknown> => ((await (await fetch(`${s.url}/api/posts/agent-box/e2e/sw3`, { headers: s.person })).json()) as { archivedAt: unknown }).archivedAt;
    // The Undo's write leaves only after the archive's answer, so on a loaded machine it lands well after the tap: wait
    // for both answers rather than a fixed time, then the post is unarchived and stays so.
    await expect.poll(() => answered, { timeout: 10_000, interval: 100 }).toBe(2);
    expect(sent).toEqual([true, false]);
    expect(await archived()).toBeNull();
    await page.waitForTimeout(1000);
    expect(await archived()).toBeNull();
    expect(answered).toBe(2);
    await expect.poll(async () => row('Second to swipe').count(), { timeout: 5000 }).toBe(1);
    await ctx.close();
  }, 60_000);

  it("Settings' swipe choice reaches the open feed at once: Swipe only archives with a swipe left (one writer of hub:swipe)", async () => {
    expect(s.cli(['post', '-', '--id', 'sw4', '--workspace', 'e2e'], JSON.stringify({ title: 'Swipe one a side', blocks: [{ type: 'text', text: 'Sides.' }] })).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Swipe one a side' });
    await row.waitFor({ timeout: 10_000 });
    // Settings, pushed over the feed: pick Swipe only.
    await page.evaluate(() => { window.history.pushState({ humanctl: 'route' }, '', '/settings'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await page.getByRole('button', { name: 'Swipe only' }).tap({ timeout: 5000 });
    expect(await page.evaluate(() => [localStorage.getItem('hub:swipe'), document.documentElement.dataset.swipe])).toEqual(['sides', 'sides']);
    await page.goBack();
    await row.waitFor({ timeout: 5000 });
    // With no button staying out, a swipe left past 96 px archives when let go.
    const b = await row.boundingBox();
    if (!b) throw new Error('no row');
    const y = b.y + Math.min(40, b.height / 2);
    await swipe(ctx, page, { x: b.x + b.width * 0.8, y }, { x: b.x + b.width * 0.8 - 160, y: y + 4 });
    await expect.poll(async () => ((await (await fetch(`${s.url}/api/posts/agent-box/e2e/sw4`, { headers: s.person })).json()) as { archivedAt: unknown }).archivedAt, { timeout: 5000 }).toEqual(expect.any(String));
    await ctx.close();
  }, 60_000);

  it('shows the signed-out state when the server refuses the initial request', async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const r = await page.goto(s.url);
    expect(r?.status()).toBe(401);
    await expect.poll(async () => page.locator('body').innerText(), { timeout: 10_000 }).toMatch(/reload the page to sign in/);
    await ctx.close();
  }, 30_000);
  it('holds a new post behind the pill while reading further down and reveals it on tap', async () => {
    for (let i = 1; i <= 8; i += 1) {
      const doc = { title: `Filler post ${i}`, blocks: [{ type: 'text', text: 'A paragraph long enough to take a few lines on the phone, so the feed is taller than the screen.' }] };
      expect(s.cli(['post', '-', '--id', `f${i}`, '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    await page.getByRole('heading', { name: 'Filler post 8' }).waitFor({ timeout: 10_000 });
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(300);
    const doc = { title: 'Arrived while reading', blocks: [{ type: 'text', text: 'New.' }] };
    expect(s.cli(['post', '-', '--id', 'a1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const pill = page.getByRole('button', { name: '1 new post' });
    await pill.waitFor({ timeout: 5000 });
    expect(await page.getByRole('heading', { name: 'Arrived while reading' }).count()).toBe(0);
    await pill.tap();
    await page.getByRole('heading', { name: 'Arrived while reading' }).waitFor({ timeout: 5000 });
    await page.waitForFunction(() => window.scrollY === 0, undefined, { timeout: 3000 });
    await ctx.close();
  }, 90_000);
  it('keeps a tap or a long press on the chart in the feed and in an open post', async () => {
    const doc = { title: 'Alert trials', blocks: [{ type: 'chart', unit: 'duplicates', values: [0, 1, 6], labels: ['Launch', 'Resume', 'Reconnect'] }] };
    expect(s.cli(['post', '-', '--id', 'trials', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-800');
    const page = await ctx.newPage();
    const finger = await ctx.newCDPSession(page);
    try {
      for (const variant of ['row', 'open']) {
        const url = s.url + (variant === 'row' ? '/' : '/i/agent-box/e2e/trials');
        await page.goto(url);
        const post = page.locator(`[data-slot="post-card"][data-variant="${variant}"]`, { hasText: doc.title });
        const plot = post.locator('.post-chart-plot');
        const call = plot.locator('.post-chart-call');
        const middle = plot.locator('.post-chart-bar').nth(1);
        const bar = await middle.boundingBox();
        if (!bar) throw new Error('no middle bar');
        const point = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 };
        // Stay still past the menu's long press, then drag to the zero bar.
        await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
        await page.waitForTimeout(600);
        expect(await call.textContent()).toBe('1Resume');
        expect(await page.locator('[data-slot="context-menu"]').count()).toBe(0);
        await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: bar.x - bar.width / 2 }] });
        await expect.poll(() => call.textContent()).toBe('0Launch');
        await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect.poll(() => call.textContent()).toBe('6Reconnect');
        // A short touch also releases over the chart, with a browser click.
        await page.touchscreen.tap(point.x, point.y);
        expect(page.url()).toBe(url);
        if (variant === 'row') {
          await moreItem(page, 'Select posts', 'tap');
          const selected = post.getByRole('checkbox', { name: 'Select post' });
          await selected.waitFor();
          await middle.tap();
          await expect.poll(() => selected.getAttribute('aria-checked')).toBe('true');
        }
      }
    } finally {
      await ctx.close();
    }
  });

  it('highlights the bar under the pointer while scrubbing and returns to the latest bar on release', async () => {
    const doc = { title: 'Deploys this week', blocks: [{ type: 'chart', unit: 'deploys', values: [3, 9, 4, 12], labels: ['Mon', 'Tue', 'Wed', 'Thu'] }] };
    expect(s.cli(['post', '-', '--id', 'c1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const chart = page.locator('[data-slot="post-chart"]').first();
    await chart.waitFor({ timeout: 10_000 });
    const call = chart.locator('.post-chart-call b');
    expect(await call.textContent()).toBe('12');
    const plot = await chart.locator('.post-chart-plot').boundingBox();
    if (!plot) throw new Error('no chart plot');
    await page.mouse.move(plot.x + plot.width * 0.3, plot.y + plot.height - 4);
    await page.mouse.down();
    expect(await call.textContent()).toBe('9');
    const bar = await chart.locator('.post-chart-bar.is-on').boundingBox();
    const rule = await chart.locator('.post-chart-rule').boundingBox();
    if (!bar || !rule) throw new Error('no chart guide');
    expect(Math.abs(rule.x - (bar.x + bar.width / 2))).toBeLessThan(1);
    await page.mouse.move(plot.x + plot.width * 0.05, plot.y + plot.height - 4);
    expect(await call.textContent()).toBe('3');
    await page.mouse.up();
    expect(await call.textContent()).toBe('12');
    expect(new URL(page.url()).pathname).toBe('/');
    await chart.click({ button: 'right' });
    await page.getByRole('menu', { name: 'Post actions' }).waitFor();
    await ctx.close();
  }, 60_000);

  it('saves, reacts, pins and snoozes from the feed and shows Details on the open post', async () => {
    const doc = { title: 'Actions on a post', blocks: [{ type: 'text', text: 'Save me, pin me, snooze me.' }] };
    expect(s.cli(['post', '-', '--id', 'x1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.route('**/api/stream', (r) => r.abort());
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Actions on a post' });
    await row.waitFor({ timeout: 10_000 });
    const item = async (): Promise<Record<string, unknown>> => (await (await fetch(`${s.url}/api/posts/agent-box/e2e/x1`, { headers: s.api })).json()) as Record<string, unknown>;

    // Save: the bookmark fills, the toast says so, the server holds it.
    await row.getByRole('button', { name: 'Save' }).click();
    await page.getByRole('status').filter({ hasText: 'Saved' }).waitFor({ timeout: 5000 });
    await expect.poll(async () => (await item()).savedAt, { timeout: 5000 }).toEqual(expect.any(String));

    // A reaction from the Tapback set.
    await row.getByRole('button', { name: 'React' }).click();
    await page.locator('[data-slot="tapback"]').getByRole('menuitemcheckbox', { name: '\u2764\uFE0F' }).click();
    await expect.poll(async () => (await item()).reactions, { timeout: 5000 }).toEqual([{ emoji: '\u2764\uFE0F', count: 1, mine: true }]);

    // Pin from the menu: the row says Pinned.
    await row.getByRole('button', { name: 'More actions' }).click();
    await page.locator('[data-slot="post-menu"]').getByRole('menuitem', { name: 'Pin to the top' }).click();
    await row.getByText('Pinned').waitFor({ timeout: 5000 });

    // Snooze for an hour: the row folds to one line with Unsnooze, and Unsnooze brings it back.
    await row.getByRole('button', { name: 'More actions' }).click();
    await page.locator('[data-slot="post-menu"]').getByRole('menuitem', { name: 'Snooze' }).click();
    await page.locator('[data-slot="post-menu"]').getByRole('menuitem', { name: /^In 1 hour/ }).click();
    const folded = page.locator('[data-snoozed]').filter({ hasText: 'Actions on a post' });
    await folded.waitFor({ timeout: 5000 });
    await expect.poll(async () => (await item()).snoozedUntil, { timeout: 5000 }).toEqual(expect.any(String));
    await folded.getByRole('button', { name: 'Unsnooze' }).click();
    await row.getByRole('button', { name: 'More actions' }).waitFor({ timeout: 5000 });

    // Z opens Snooze on the focused row. ArrowDown navigates choices. Typing a time keeps the field
    // focused and Escape closes the menu.
    await row.focus();
    await page.keyboard.press('z');
    const menu = page.locator('[data-slot="post-menu"]');
    await expect.poll(async () => page.evaluate(() => document.activeElement?.closest('[data-slot="post-menu"]') !== null), { timeout: 3000 }).toBe(true);
    const first = await page.evaluate(() => document.activeElement?.textContent ?? '');
    await page.keyboard.press('ArrowDown');
    expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).not.toBe(first);
    await menu.getByLabel('Another time').focus();
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Another time');
    await page.keyboard.press('Escape');
    await expect.poll(async () => menu.getAttribute('aria-hidden'), { timeout: 3000 }).toBe('true');

    // Details on the open post: the machine and where it came from.
    await row.getByRole('heading', { name: 'Actions on a post' }).click();
    const open = page.locator('[data-slot="push-screen"][aria-hidden="false"]');
    await open.getByText('Details', { exact: true }).click();
    await open.locator('[data-slot="post-details"]').getByText('agent-box', { exact: true }).waitFor({ timeout: 5000 });
    await ctx.close();
  }, 90_000);
  it('swipes left to archive with Undo and right to toggle read status', async () => {
    expect(s.cli(['post', '-', '--id', 'sw1', '--workspace', 'e2e'], JSON.stringify({ title: 'Swipe me aside', blocks: [{ type: 'text', text: 'A post to swipe.' }] })).status).toBe(0);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(s.url);
    const row = page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: 'Swipe me aside' });
    await row.waitFor({ timeout: 10_000 });
    const state = async (): Promise<{ archivedAt: unknown; readAt: unknown; unread: unknown }> => (await (await fetch(`${s.url}/api/posts/agent-box/e2e/sw1`, { headers: s.person })).json()) as { archivedAt: unknown; readAt: unknown; unread: unknown };
    const dot = async (): Promise<number> => row.locator('[data-slot="unread-dot"]').count();
    const at = async (): Promise<{ x: number; y: number; w: number }> => {
      const b = await row.boundingBox();
      if (!b) throw new Error('no row');
      return { x: b.x, y: b.y + Math.min(40, b.height / 2), w: b.width };
    };
    // A post that came after read state is unread: its dot shows.
    await expect.poll(dot, { timeout: 3000 }).toBe(1);
    // 120 px to the left: Archive shows; nothing is archived yet. Its tap archives: the post leaves, with Undo.
    let r = await at();
    await swipe(ctx, page, { x: r.x + r.w * 0.7, y: r.y }, { x: r.x + r.w * 0.7 - 120, y: r.y + 4 });
    await row.locator('[data-slot="swipe-tray"]').getByRole('button', { name: 'Archive' }).waitFor({ timeout: 3000 });
    expect((await state()).archivedAt).toBeNull();
    await row.locator('[data-slot="swipe-tray"]').getByRole('button', { name: 'Archive' }).tap();
    await expect.poll(async () => (await state()).archivedAt, { timeout: 5000 }).toEqual(expect.any(String));
    await expect.poll(async () => row.count(), { timeout: 3000 }).toBe(0);
    await page.locator('[data-slot="toast"]').filter({ hasText: 'Archived' }).getByRole('button', { name: 'Undo' }).tap({ timeout: 3000 });
    await expect.poll(async () => (await state()).archivedAt, { timeout: 5000 }).toBeNull();
    await row.waitFor({ timeout: 5000 });
    // 120 px to the right: Read shows on the post's left; its tap reads it and the dot goes.
    await page.waitForTimeout(400);
    r = await at();
    await swipe(ctx, page, { x: r.x + r.w * 0.3, y: r.y }, { x: r.x + r.w * 0.3 + 120, y: r.y + 4 });
    await row.locator('[data-slot="swipe-tray"]').getByRole('button', { name: 'Mark as read' }).tap({ timeout: 3000 });
    await expect.poll(async () => (await state()).readAt, { timeout: 5000 }).toEqual(expect.any(String));
    expect((await state()).unread).toBe(false);
    await expect.poll(dot, { timeout: 3000 }).toBe(0);
    // A full swipe to the right, past the mark, turns it back to unread.
    await page.waitForTimeout(400);
    r = await at();
    await swipe(ctx, page, { x: r.x + 40, y: r.y }, { x: r.x + r.w - 30, y: r.y + 4 }, 12, 160, 300);
    await expect.poll(async () => (await state()).readAt, { timeout: 5000 }).toBeNull();
    await expect.poll(dot, { timeout: 3000 }).toBe(1);
    // A full swipe to the left archives it at once.
    await page.waitForTimeout(400);
    r = await at();
    await swipe(ctx, page, { x: r.x + r.w - 30, y: r.y }, { x: r.x + 30, y: r.y + 4 }, 12, 160, 300);
    await expect.poll(async () => (await state()).archivedAt, { timeout: 5000 }).toEqual(expect.any(String));
    await expect.poll(async () => row.count(), { timeout: 3000 }).toBe(0);
    // The lift that ends a swipe is not a tap on the post: the feed stays.
    expect(new URL(page.url()).pathname).toBe('/');
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('undoes Not interested, lists archived posts and returns a post to the feed with Unarchive', async () => {
    for (const [id, title] of [['ni1', 'Not for me today'], ['ar1', 'Archive me, then back']] as const) {
      expect(s.cli(['post', '-', '--id', id, '--workspace', 'e2e'], JSON.stringify({ title, blocks: [{ type: 'text', text: 'Some words.' }] })).status).toBe(0);
    }
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = (t: string) => page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: t });
    const state = async (id: string): Promise<[unknown, unknown]> => {
      const v = (await (await fetch(`${s.url}/api/posts/agent-box/e2e/${id}`, { headers: s.person })).json()) as { archivedAt: unknown; notInterestedAt: unknown };
      return [v.archivedAt, v.notInterestedAt];
    };
    const menu = page.locator('[data-slot="post-menu"]');
    // Not interested: off the feed, kept as a signal, with Undo.
    await row('Not for me today').getByRole('button', { name: 'More actions' }).tap({ timeout: 10_000 });
    await menu.getByRole('menuitem', { name: 'Not interested' }).tap({ timeout: 3000 });
    await expect.poll(async () => row('Not for me today').count(), { timeout: 3000 }).toBe(0);
    await expect.poll(async () => (await state('ni1')).every((v) => typeof v === 'string'), { timeout: 5000 }).toBe(true);
    await page.locator('[data-slot="toast"]').filter({ hasText: 'Marked not interested' }).getByRole('button', { name: 'Undo' }).tap({ timeout: 3000 });
    await expect.poll(async () => state('ni1'), { timeout: 5000 }).toEqual([null, null]);
    await row('Not for me today').waitFor({ timeout: 5000 });
    // Archive from the menu; the Archived scope lists it; Unarchive from its menu brings it back to the feed.
    await row('Archive me, then back').getByRole('button', { name: 'More actions' }).tap();
    await menu.getByRole('menuitem', { name: 'Archive' }).tap({ timeout: 3000 });
    await expect.poll(async () => (await state('ar1'))[0], { timeout: 5000 }).toEqual(expect.any(String));
    await expect.poll(async () => row('Archive me, then back').count(), { timeout: 3000 }).toBe(0);
    // The way there is the row after the whole feed, as a mailbox in iOS Mail: scroll until it is drawn.
    const way = page.getByRole('button', { name: 'Archived', exact: true });
    for (let i = 0; i < 20 && !(await way.count()); i += 1) {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(250);
    }
    await way.tap({ timeout: 5000 });
    await row('Archive me, then back').waitFor({ timeout: 5000 });
    expect(await page.locator('[data-slot="large-title"] p').first().innerText()).toMatch(/archived post/);
    expect(await row('Not for me today').count()).toBe(0);
    await row('Archive me, then back').getByRole('button', { name: 'More actions' }).tap();
    await menu.getByRole('menuitem', { name: 'Unarchive' }).tap({ timeout: 3000 });
    await expect.poll(async () => (await state('ar1'))[0], { timeout: 5000 }).toBeNull();
    await expect.poll(async () => row('Archive me, then back').count(), { timeout: 3000 }).toBe(0);
    // Show all on the title's line leaves the Archived place.
    await page.locator('[data-slot="large-title"] button[aria-pressed="true"]').tap();
    await row('Archive me, then back').waitFor({ timeout: 5000 });
    await ctx.close();
  }, 60_000);

  it('marks a post read only after three seconds, keeps the dot for pending asks and handles U and E', async () => {
    expect(s.cli(['post', '-', '--id', 'rd1', '--workspace', 'e2e'], JSON.stringify({ title: 'Read me by opening', blocks: [{ type: 'text', text: 'An update.' }] })).status).toBe(0);
    expect(s.cli(['post', '-', '--id', 'rd2', '--workspace', 'e2e'], JSON.stringify({ title: 'Still waiting on you', blocks: [{ type: 'choices', question: 'Go?', options: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] }] })).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(s.url);
    const row = (t: string) => page.locator('[data-slot="post-card"][data-variant="row"]').filter({ hasText: t });
    const dot = async (t: string): Promise<number> => row(t).locator('[data-slot="unread-dot"]').count();
    const state = async (id: string): Promise<{ readAt: unknown; unread: unknown; archivedAt: unknown }> => (await (await fetch(`${s.url}/api/posts/agent-box/e2e/${id}`, { headers: s.person })).json()) as { readAt: unknown; unread: unknown; archivedAt: unknown };
    await row('Read me by opening').waitFor({ timeout: 10_000 });
    expect(await dot('Read me by opening')).toBe(1);
    expect(await dot('Still waiting on you')).toBe(1);
    // Closing the post before three seconds leaves it unread.
    await row('Read me by opening').getByRole('heading', { name: 'Read me by opening' }).click();
    await page.waitForURL(/\/i\//, { timeout: 5000 });
    await page.keyboard.press('Escape');
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 5000 }).toBe('/');
    await page.waitForTimeout(4000);
    expect((await state('rd1')).readAt).toBeFalsy();
    for (const t of ['Read me by opening', 'Still waiting on you']) {
      await row(t).getByRole('heading', { name: t }).click();
      await page.waitForURL(/\/i\//, { timeout: 5000 });
      await page.waitForTimeout(3500);
      await page.keyboard.press('Escape');
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 5000 }).toBe('/');
    }
    await expect.poll(async () => (await state('rd1')).readAt, { timeout: 5000 }).toEqual(expect.any(String));
    await expect.poll(async () => dot('Read me by opening'), { timeout: 3000 }).toBe(0);
    // The ask is read but keeps its dot until answered.
    await expect.poll(async () => (await state('rd2')).readAt, { timeout: 5000 }).toEqual(expect.any(String));
    expect((await state('rd2')).unread).toBe(true);
    expect(await dot('Still waiting on you')).toBe(1);
    // U on the focused post turns it unread again; E archives it.
    await row('Read me by opening').focus();
    await page.keyboard.press('u');
    await expect.poll(async () => (await state('rd1')).readAt, { timeout: 5000 }).toBeNull();
    await expect.poll(async () => dot('Read me by opening'), { timeout: 3000 }).toBe(1);
    await page.keyboard.press('e');
    await expect.poll(async () => (await state('rd1')).archivedAt, { timeout: 5000 }).toEqual(expect.any(String));
    await expect.poll(async () => row('Read me by opening').count(), { timeout: 3000 }).toBe(0);
    await ctx.close();
  }, 60_000);
});
