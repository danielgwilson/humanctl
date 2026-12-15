// Exercise humanctl login with the browser and a test server. Show the machine and code, then allow
// or deny the token request. Check the polling result, expired links, last use in Settings and
// two-tap revocation.

import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

let s: Slice;
let browser: Browser;
beforeAll(async () => { s = await startSlice(); browser = await launch(); }, 60_000);
afterAll(async () => { await browser?.close(); await s?.close(); });

const CLI = { 'x-humanctl-client': 'cli/0.1.0 wire/1', 'content-type': 'application/json', connection: 'close' };
const start = async (host: string, label?: string): Promise<{ code: string; poll: string }> =>
  (await (await fetch(`${s.url}/api/link/start`, { method: 'POST', headers: CLI, body: JSON.stringify({ host, harness: 'claude-code', ...(label ? { label } : {}) }) })).json()) as { code: string; poll: string };
const poll = async (p: string): Promise<{ status?: string; token?: string }> =>
  (await (await fetch(`${s.url}/api/link/poll`, { method: 'POST', headers: CLI, body: JSON.stringify({ poll: p }) })).json()) as { status?: string; token?: string };

describe('the link page', () => {
  it('shows the machine and the code; Allow lets it in, and Settings revokes it in two taps', async () => {
    // Show any existing token above Allow and identify the source of the request.
    const old = await fetch(`${s.url}/api/tokens`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ host: 'studio-mac', label: 'old studio' }) });
    expect(old.status).toBe(201);
    const l = await start('studio-mac', 'studio agents');
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/link/${l.code.toLowerCase()}`);
      await page.getByText(l.code, { exact: true }).waitFor({ timeout: 10_000 });
      for (const t of ['studio-mac', 'studio agents', 'claude-code']) {
        expect(await page.getByText(t, { exact: true }).count(), t).toBeGreaterThan(0);
      }
      // What its agents could do, as one sentence (one row keeps Allow in view at 1512x797).
      expect(await page.locator('.settings-row', { hasText: 'Its agents could' }).textContent()).toContain('Post to your feed and reply in its threads, put boards for you to answer, read your answers, votes and notes, and follow the feed as you act on it.');
      expect(await page.getByText('studio-mac already has 1 token', { exact: true }).count()).toBe(1);
      expect(await page.getByText('old studio, not used yet. Allowing adds another that writes as studio-mac.', { exact: true }).count()).toBe(1);
      expect(await page.locator('.settings-row', { hasText: 'the network address the request came from' }).textContent()).toMatch(/127\.0\.0\.1, the network address the request came from\.$/);
      // The same check sits under the decision, beside Allow.
      expect(await page.locator('.settings-row', { hasText: 'Let studio-mac in?' }).textContent()).toContain(`Asked from 127.0.0.1 · code ${l.code}`);
      expect((await poll(l.poll)).status).toBe('pending');
      await page.getByRole('button', { name: 'Allow', exact: true }).click();
      await page.getByText('Allowed: studio-mac is linked', { exact: true }).waitFor({ timeout: 5000 });
      const got = await poll(l.poll);
      expect(got.status).toBe('linked');
      expect(got.token).toMatch(/^hct_[0-9a-f]{48}$/);
      // It used the token once, so Settings has a last use for it.
      expect((await fetch(`${s.url}/api/me`, { headers: { authorization: `Bearer ${got.token!}`, 'x-humanctl-client': 'cli/0.1.0 wire/1', connection: 'close' } })).status).toBe(200);

      await page.goto(`${s.url}/settings`);
      const row = page.locator('.settings-row', { hasText: 'studio agents' });
      await row.waitFor({ timeout: 10_000 });
      expect(await row.textContent()).toMatch(/studio-mac · post, board\.put, answers\.read, feed\.read · last used /);
      await row.getByRole('button', { name: 'Revoke' }).click();
      await row.getByRole('button', { name: 'Tap again to revoke' }).click();
      await page.getByText('1 revoked', { exact: true }).waitFor({ timeout: 5000 });
      expect((await fetch(`${s.url}/api/me`, { headers: { authorization: `Bearer ${got.token!}`, 'x-humanctl-client': 'cli/0.1.0 wire/1', connection: 'close' } })).status).toBe(401);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('Deny issues nothing, and an ended link says to run login again', async () => {
    const l = await start('pc');
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/link/${l.code}`);
      await page.getByRole('button', { name: 'Deny', exact: true }).click();
      await page.getByText('Denied', { exact: true }).waitFor({ timeout: 5000 });
      expect(await poll(l.poll)).toEqual({ ok: true, status: 'denied' });
      await page.goto(`${s.url}/link/AAAA-BBBB`);
      await page.getByText('This link has ended', { exact: true }).waitFor({ timeout: 10_000 });
      expect(await page.getByRole('button', { name: 'Allow', exact: true }).count()).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it("wraps a long host and machine name below their labels at 440 px", async () => {
    const host = 'studio-laptop-with-a-long-machine-name';
    const l = await start(host, `claude-code on ${host}`);
    const ctx = await signedIn(browser, s, 'phone-956');
    const page = await ctx.newPage();
    try {
      await page.goto(`${s.url}/link/${l.code}`);
      await page.getByText(l.code, { exact: true }).waitFor({ timeout: 10_000 });
      for (const [title, value] of [['Host', host], ['Name', `claude-code on ${host}`]] as const) {
        const row = page.locator('.settings-row', { hasText: title }).filter({ hasText: value }).first();
        // Measured against the row, so the screen's slide-in (it moves the whole row) does not count.
        const r = await row.boundingBox();
        const t = await row.getByText(title, { exact: true }).boundingBox();
        const v = await row.getByText(value, { exact: true }).boundingBox();
        // The value sits wholly below its title, inside its row.
        expect(t && v && v.y >= t.y + t.height - 1, `${title} value under its title`).toBe(true);
        expect(v!.x + v!.width, `${title} value inside its row`).toBeLessThanOrEqual(r!.x + r!.width + 1);
      }
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('puts Allow in view without scrolling at laptop 797 and phone 956', async () => {
    const host = 'studio-laptop-with-a-long-machine-name';
    for (const size of ['laptop-797', 'phone-956'] as const) {
      const l = await start(host, `claude-code on ${host}`);
      const ctx = await signedIn(browser, s, size);
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/link/${l.code}`);
        const allow = page.getByRole('button', { name: 'Allow', exact: true });
        await allow.waitFor({ timeout: 10_000 });
        // After the slide-in: the button's box inside the window, with nothing scrolled.
        await page.waitForTimeout(800);
        const b = await allow.boundingBox();
        const h = size === 'laptop-797' ? 797 : 956;
        expect(b && b.y >= 0 && b.y + b.height <= h, `${size}: Allow at ${JSON.stringify(b)}`).toBe(true);
      } finally {
        await ctx.close();
      }
    }
  }, 60_000);

  it('keeps Allow in view at laptop and phone heights of 797 and 956 px when the host already has a token', async () => {
    const host = 'studio-laptop-with-a-long-machine-name';
    const had = await fetch(`${s.url}/api/tokens`, { method: 'POST', headers: { ...s.api, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ host, label: 'mac agents' }) });
    expect(had.status).toBe(201);
    for (const size of ['laptop-797', 'phone-956'] as const) {
      const l = await start(host, `claude-code on ${host}`);
      const ctx = await signedIn(browser, s, size);
      const page = await ctx.newPage();
      try {
        await page.goto(`${s.url}/link/${l.code}`);
        const allow = page.getByRole('button', { name: 'Allow', exact: true });
        await allow.waitFor({ timeout: 10_000 });
        await page.getByText(`${host} already has 1 token`, { exact: true }).waitFor({ timeout: 5000 });
        // After the slide-in: the button's box inside the window, with nothing scrolled.
        await page.waitForTimeout(800);
        const b = await allow.boundingBox();
        const h = size === 'laptop-797' ? 797 : 956;
        expect(b && b.y >= 0 && b.y + b.height <= h, `${size}: Allow at ${JSON.stringify(b)}`).toBe(true);
      } finally {
        await ctx.close();
      }
    }
  }, 60_000);
});
