// Point HUMANCTL_TEST_WEBKIT at Playwright's WebKit executable to exercise touch
// correction. Chrome is the normal suite and does not reproduce WebKit's misdirected tap.
import { webkit } from 'playwright-core';
import { expect, it } from 'vitest';

import { launch, moreItem, signedIn, startSlice } from './harness.ts';

it('opens or selects the title directly below each filter and still filters on the names', async () => {
  const executablePath = process.env.HUMANCTL_TEST_WEBKIT;
  const browser = executablePath ? await webkit.launch({ executablePath }) : await launch();
  try {
    const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
    try {
      const title = 'How should we teach voting?';
      const doc = { title, blocks: [{ type: 'text', text: 'The draft guide and video are ready.' }] };
      expect(s.cli(['post', '-', '--id', 'lesson', '--workspace', 'lab', '--project', 'humanctl', '--agent', 'Lab'], JSON.stringify(doc)).status).toBe(0);
      const ctx = await signedIn(browser, s, 'phone-800');
      const page = await ctx.newPage();
      page.setDefaultTimeout(6000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(s.url);
      const row = page.locator('[data-slot="post-card"][data-variant="row"]');
      const post = page.locator('[data-slot="push-screen"][aria-hidden="false"] [data-slot="post-card"][data-variant="open"]');
      const heading = row.getByRole('heading', { name: title, exact: true });
      await heading.waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const narrow = () => new URL(page.url()).searchParams;
      for (const by of ['project', 'machine']) {
        const name = row.locator('.post-' + by);
        const tapTitle = async (): Promise<void> => {
          const box = await name.boundingBox();
          const line = await heading.boundingBox();
          if (!box || !line) throw Error('Row is not visible');
          const x = Math.floor(box.x + box.width / 2);
          const height = await heading.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
          const y = Math.floor(line.y + height / 2);
          expect(await heading.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, { x, y })).toBe(true);
          await page.touchscreen.tap(x, y);
        };
        await tapTitle();
        await post.getByRole('heading', { name: title, exact: true }).waitFor();
        await page.goBack();
        await post.waitFor({ state: 'detached' });
        expect(narrow().has(by)).toBe(false);
        await name.tap();
        await expect.poll(() => narrow().has(by)).toBe(true);
        await name.tap();
        await expect.poll(() => narrow().has(by)).toBe(false);
        await moreItem(page, 'Select posts', 'tap');
        const box = row.getByRole('checkbox', { name: 'Select post' });
        await box.waitFor();
        await tapTitle();
        await expect.poll(() => box.getAttribute('aria-checked')).toBe('true');
        expect(await post.count()).toBe(0);
        expect(narrow().has(by)).toBe(false);
        await page.keyboard.press('Escape');
        await box.waitFor({ state: 'detached' });
      }
      await ctx.close();
    } finally {
      await s.close();
    }
  } finally {
    await browser.close();
  }
});
