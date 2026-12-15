import { afterAll, describe, expect, it } from 'vitest';

import { launch, signedIn, startSlice, type Slice } from './harness.ts';

const slices: Slice[] = [];
const browser = await launch();
afterAll(async () => {
  await browser.close();
  for (const s of slices) await s.close();
});

describe('local only', () => {
  it.each([false, true])('loads no tracker, including with a stale analytics setting (%s)', async (stale) => {
    const s = await startSlice(stale ? { env: { HUMANCTL_POSTHOG_KEY: `phc_${'a1'.repeat(16)}` } } : {});
    slices.push(s);
    const ctx = await signedIn(browser, s, 'laptop-797');
    const page = await ctx.newPage();
    const asked: string[] = [];
    page.on('request', (r) => { if (new URL(r.url()).origin !== new URL(s.url).origin || new URL(r.url()).pathname.startsWith('/ph/')) asked.push(r.url()); });
    await page.goto(s.url);
    await page.getByText('Nothing here yet').waitFor({ timeout: 10_000 });
    await page.getByRole('navigation', { name: 'Tabs' }).getByRole('button', { name: /^Taste/ }).click();
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    expect(await page.evaluate(() => 'posthog' in window)).toBe(false);
    await ctx.close();
  }, 60_000);
});
