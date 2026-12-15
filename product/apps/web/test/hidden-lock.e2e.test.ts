// Test passkey verification with a real server and a virtual platform authenticator in Chrome.
// Use localhost for WebAuthn over HTTP. Hide a post, enable the lock in Taste, reveal the post
// with a signature and disable the lock.

import type { Browser, CDPSession } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { moreItem, launch, signedIn, startSlice, type Slice } from './harness.ts';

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

describe('the Hidden lock', () => {
  it('turns on with a passkey, stands in front of showing, and turns off with a signature', async () => {
    const doc = { title: 'Dinner with the Kims', blocks: [{ type: 'text', text: 'Friday or Saturday.' }] };
    expect(s.cli(['post', '-', '--id', 'dinner', '--workspace', 'home'], JSON.stringify(doc)).status).toBe(0);
    const hid = await fetch(`${s.url}/api/hidden`, { method: 'POST', headers: { ...s.person, 'x-humanctl-client': 'page', 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'item', type: 'post', host: 'agent-box', workspace: 'home', id: 'dinner' }) });
    expect(hid.status).toBe(200);

    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp: CDPSession = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const url = s.url.replace('127.0.0.1', 'localhost');
    await page.goto(url);
    await page.locator('#feed-title').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);
    expect(await page.getByText('Dinner with the Kims').count()).toBe(0);

    // Lock off: the eye shows hidden things at once.
    await moreItem(page, /^Show hidden/);
    await page.getByText('Dinner with the Kims').first().waitFor({ timeout: 10_000 });

    // Taste: open, the lock is under the panel; on makes a passkey on this device.
    await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: /^Taste/ }).click();
    const lockSwitch = page.getByRole('switch', { name: /before hidden things show$/ });
    await lockSwitch.waitFor({ timeout: 10_000 });
    await lockSwitch.click();
    await page.getByText(/^Lock on\. Showing hidden things asks for/).waitFor({ timeout: 10_000 });
    expect(await lockSwitch.getAttribute('aria-checked')).toBe('true');

    // Off by the Hidden row; the server now refuses this browser's hidden reads without a token.
    await page.getByRole('button', { name: /^Hidden$/ }).click();
    await lockSwitch.waitFor({ state: 'detached', timeout: 10_000 });
    const refused = await page.evaluate(async () => { const r = await fetch('/api/feed?hidden=1', { headers: { 'x-humanctl-client': 'page' } }); return { status: r.status, body: (await r.json()) as { locked?: boolean } }; });
    expect(refused).toEqual({ status: 401, body: expect.objectContaining({ locked: true }) });

    // The passkey check has its own expiry. A refused challenge leaves the page signed in.
    await page.route('**/api/hidden/lock/unlock', (route) => route.fulfill({
      status: 401, json: { ok: false, error: 'that challenge is unknown, used or too old' },
    }), { times: 1 });
    await page.getByRole('button', { name: /^Hidden$/ }).click();
    await page.getByText('Not unlocked', { exact: true }).waitFor({ timeout: 5000 });
    expect(await page.getByText('Dinner with the Kims').count()).toBe(0);

    // The Hidden row again: one signature, a token, and hidden things show.
    await page.getByRole('button', { name: /^Hidden$/ }).click();
    await page.getByText('Hidden one by one').waitFor({ timeout: 10_000 });
    await page.getByText('Dinner with the Kims').first().waitFor({ timeout: 10_000 });

    // Off needs one more signature; then the lock is gone.
    await lockSwitch.click();
    await page.getByText('Lock off', { exact: true }).waitFor({ timeout: 10_000 });
    expect(await lockSwitch.getAttribute('aria-checked')).toBe('false');
    const after = await page.evaluate(async () => (await (await fetch('/api/hidden/lock')).json()) as { lock: { on: boolean } });
    expect(after.lock.on).toBe(false);
    expect(errors).toEqual([]);
    await ctx.close();
  });
});
