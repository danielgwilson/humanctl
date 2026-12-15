// Open Settings above a post with Ctrl plus comma, then close with Escape. The unsent reply
// must survive and stored preferences must keep their keys, including hub:theme.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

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

describe('Settings', () => {
  it('opens over an open post, keeps its unsent reply, and stores the theme under hub:theme', async () => {
    const doc = { title: 'Ship the search bar tonight?', blocks: [{ type: 'text', text: 'It stays above the keyboard now.' }, { type: 'review', text: 'Look it over.' }] };
    expect(s.cli(['post', '-', '--id', 'r1', '--workspace', 'e2e'], JSON.stringify(doc)).status).toBe(0);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/i/agent-box/e2e/r1`);
    const field = page.getByRole('textbox', { name: /^Reply to/ });
    await field.waitFor({ timeout: 10_000 });
    await field.fill('Half a thought');
    await page.locator('body').click({ position: { x: 5, y: 400 } });
    await page.keyboard.press('Control+Comma');
    await page.waitForURL(/\/settings$/);
    // The post is still drawn under Settings.
    expect(await page.getByRole('textbox', { name: /^Reply to/ }).count()).toBe(1);
    await page.getByRole('radio', { name: 'Dark' }).click();
    expect(await page.evaluate(() => localStorage.getItem('hub:theme'))).toBe('dark');
    await page.keyboard.press('Escape');
    await page.waitForURL(/\/i\/agent-box\/e2e\/r1$/);
    expect(await page.getByRole('textbox', { name: /^Reply to/ }).inputValue()).toBe('Half a thought');
    await ctx.close();
  });

  it("ends with the page's Version: the build's commit and its date", async () => {
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    await page.goto(`${s.url}/settings`);
    const row = page.locator('[data-slot="settings-screen"]').getByText('Version', { exact: true });
    await row.waitFor({ timeout: 10_000 });
    // The harness builds this checkout, so the build is its commit (vite.config.ts), with the commit's date.
    const line = await row.locator('xpath=following-sibling::*[1]').textContent();
    expect(line).toMatch(/^[0-9a-f]{7} · \w{3} \d{1,2}, \d{4}$/);
    await ctx.close();
  });
});
