// A title in the lower half of Feed can be directly under the first answer
// in the open post. Pause the real grow animation before the answers appear.
import { webkit } from 'playwright-core';
import { expect, it } from 'vitest';
import { launch, signedIn, startSlice } from './harness.ts';

it('cannot send an invisible choice while a question opens or after Back', async () => {
  const executablePath = process.env.HUMANCTL_TEST_WEBKIT;
  const browser = executablePath ? await webkit.launch({ executablePath }) : await launch();
  try {
    const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
    try {
      const title = 'How should we teach voting?';
      const options = ['Guide', 'Video', 'Both'].map((label, i) => ({ id: 'option' + i, label }));
      const post = (id: string, doc: object): void => {
        expect(s.cli(['post', '-', '--id', id, '--workspace', 'lab', '--project', 'humanctl', '--agent', 'Lab'], JSON.stringify(doc)).status).toBe(0);
      };
      post('lesson', { title, blocks: [
        { type: 'text', text: 'The guide works offline. The video needs a connection.' },
        { type: 'choices', question: 'Which draft should I finish?', options },
      ] });
      for (let i = 1; i <= 4; i++) {
        post('run' + i, { title: 'Lesson ' + i, blocks: [{ type: 'text', text: 'I tried the guide on two phones with the network off.' }] });
      }
      const ctx = await signedIn(browser, s, 'phone-800');
      const page = await ctx.newPage();
      const sent: string[] = [];
      await page.route(/\/answer(?:\?|$)/, route => {
        sent.push(route.request().postDataJSON().choiceId);
        return route.abort();
      });
      await page.clock.install();
      await page.goto(s.url);
      const heading = page.getByRole('heading', { name: title, exact: true });
      await heading.waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const x = 124;
      const y = 594;
      await heading.evaluate((el, at) => {
        const box = el.getBoundingClientRect();
        window.scrollBy({ top: Math.round(box.top + box.height / 2 - at), behavior: 'instant' });
      }, y);
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500));
      expect(await heading.evaluate((el, at) => document.elementFromPoint(at.x, at.y) === el, { x, y })).toBe(true);
      await page.touchscreen.tap(x, y);
      const strip = page.locator('[data-slot="push-screen"][aria-hidden="false"] [data-slot="answer-strip"]');
      await strip.waitFor({ state: 'attached' });
      await page.clock.runFor(64);
      expect(await strip.evaluate(el => getComputedStyle(el).opacity)).toBe('0');
      const group = strip.getByRole('group', { name: 'Which draft should I finish?' });
      const atPoint = () => group.evaluate((el, at) => {
        const hit = document.elementFromPoint(at.x, at.y);
        return el.contains(hit) ? hit?.closest('button')?.textContent || 'group' : 'outside';
      }, { x, y });
      expect(await atPoint()).toBe('group');
      await page.touchscreen.tap(x, y);
      await page.clock.runFor(600);
      expect(await atPoint()).toBe('Guide');
      expect(sent).toEqual([]);
      // Go back. At this point in the animation, the answer is completely
      // transparent while the old question still takes up the same space.
      await page.touchscreen.tap(35, 22);
      await page.clock.runFor(208);
      expect(await strip.evaluate(el => getComputedStyle(el).opacity)).toBe('0');
      await page.touchscreen.tap(x, y);
      await page.keyboard.press('2');
      await page.clock.runFor(650);
      await strip.waitFor({ state: 'detached' });
      expect(sent).toEqual([]);
      // The same place on the settled question still works after reopening.
      await page.clock.resume();
      await heading.tap();
      await expect.poll(atPoint).toBe('Guide');
      await page.touchscreen.tap(x, y);
      await expect.poll(() => sent).toEqual(['option0']);
      await ctx.close();
    } finally {
      await s.close();
    }
  } finally {
    await browser.close();
  }
});
