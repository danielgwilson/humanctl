// Send each recording piece from a visible hidden board with ?hidden=1. Omitting the flag would cause
// a 403. Chrome uses a fake microphone and the server returns 202 before transcription begins.

import { chromium, type Browser, type Page } from 'playwright-core';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;

const BOARD = { meta: { title: 'Gift ideas', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', name: 'Gifts', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A record player' }, { id: 'c2', n: 2, title: 'A pasta maker' }] }] }] };

beforeAll(async () => {
  s = await startSlice();
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  browser = await chromium.launch({
    ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  for (const id of ['gift', 'open']) {
    const put = s.cli(['boards', 'put', '-', '--id', id], JSON.stringify(BOARD));
    if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
  }
  const hide = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'board', boardId: 'gift', hidden: true }) });
  if (hide.status !== 200) throw new Error(`hide: ${hide.status} ${await hide.text()}`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await s?.close();
});

/** Records about 1.5 s on the open board and returns each talk piece the page sent, as path and status. */
async function record(page: Page, instance: Slice = s): Promise<string[]> {
  const sent: string[] = [];
  page.on('response', (r) => { if (r.request().method() === 'POST' && r.url().includes('/talk')) sent.push(`${r.url().replace(instance.url, '')} ${r.status()}`); });
  await page.getByRole('button', { name: 'Record a talk track' }).click();
  await page.getByRole('button', { name: 'Stop the talk track' }).waitFor({ timeout: 5000 });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Stop the talk track' }).click();
  const end = Date.now() + 5000;
  while (!sent.length && Date.now() < end) await page.waitForTimeout(100);
  return sent;
}

describe('the talk track on a board', () => {
  it('sends each recording piece with ?hidden=1 while a hidden board is visible and receives acceptance', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${s.url}/taste/gift`);
    await page.getByText('This board is hidden').waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: /^Show$/ }).first().click();
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    expect(await record(page)).toEqual(['/api/boards/gift/talk?hidden=1 202']);
    expect(errors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('sends a piece without the flag on a board that is not hidden', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/open`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    await page.getByText('Audio only', { exact: true }).waitFor({ timeout: 5000 });
    expect(await record(page)).toEqual(['/api/boards/open/talk 202']);
    await page.getByText('Audio saved without a comment', { exact: true }).waitFor({ timeout: 8000 });
    await ctx.close();
  }, 60_000);

  it('shows the transcribed comment on its card after Stop and remembers a dismissal in this profile', async () => {
    const instance = await startSlice({ env: { HUMANCTL_TRANSCRIBE: "node -e console.log('Synthetic')" } });
    const ctx = await signedIn(browser, instance, 'phone-956');
    try {
      const put = instance.cli(['boards', 'put', '-', '--id', 'audio'], JSON.stringify(BOARD));
      if (put.status !== 0) throw new Error(`boards put: ${put.err}`);
      await ctx.grantPermissions(['microphone'], { origin: instance.url });
      const page = await ctx.newPage();
      const calls: Array<{ method: string; profile?: string; take?: string }> = [];
      page.on('request', r => {
        if (r.url() !== instance.url + '/api/boards/audio/talk') return;
        const headers = r.headers();
        calls.push({ method: r.method(), ...(headers['x-humanctl-profile'] ? { profile: headers['x-humanctl-profile'] } : {}), ...(headers['x-talk-take'] ? { take: headers['x-talk-take'] } : {}) });
      });
      await page.goto(instance.url + '/taste/audio');
      const profile = await page.evaluate(() => document.documentElement.dataset.humanctlProfile);
      expect(profile).toBeTruthy();
      await record(page, instance);
      const report = page.locator('[data-slot="talk-report"]');
      await report.getByText('Transcript saved on 1 card', { exact: true }).waitFor({ timeout: 10_000 });
      expect(calls.some(c => c.method === 'GET')).toBe(true);
      expect(calls.find(c => c.method === 'POST')?.take).toBeTruthy();
      expect(calls.every(c => c.profile === profile)).toBe(true);
      await report.getByRole('button', { name: 'See the comment on #1' }).tap();
      await page.locator('[data-slot="card-comments"]').getByText('Synthetic', { exact: true }).waitFor({ timeout: 5000 });
      await page.reload();
      await report.getByRole('button', { name: 'Close', exact: true }).tap({ timeout: 5000 });
      expect(await page.evaluate(() => localStorage.getItem('humanctl.talk.dismissed:' + document.documentElement.dataset.humanctlProfile))).toContain('audio');
      expect(await page.evaluate(() => localStorage.getItem('humanctl.talk.dismissed'))).toBeNull();
    } finally {
      await ctx.close();
      await instance.close();
    }
  }, 60_000);

  it('sits before Results in the bar, stops while Results is open and starts again when it closes', async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    await page.goto(`${s.url}/taste/open`);
    await page.locator('[data-slot="board-card"]').first().waitFor({ timeout: 10_000 });
    const talk = page.getByRole('button', { name: 'Record a talk track' });
    const results = page.getByRole('button', { name: 'Results', exact: true });
    const [t, r] = [await talk.boundingBox(), await results.boundingBox()];
    expect(t && r && t.x + t.width <= r.x).toBe(true);
    await talk.click();
    const stop = page.getByRole('button', { name: 'Stop the talk track' });
    await stop.waitFor({ timeout: 5000 });
    await page.waitForTimeout(800);
    await results.click();
    await page.waitForFunction(() => !document.querySelector('[data-slot="talk-button"]'), undefined, { timeout: 5000 });
    await page.goBack();
    await stop.waitFor({ timeout: 5000 });
    await stop.click();
    await talk.waitFor({ timeout: 5000 });
    await ctx.close();
  }, 60_000);
});
