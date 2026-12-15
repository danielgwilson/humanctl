// Answer buttons can change during a press. The recorder on the same strip
// still belongs to the same post, and its stop controls must keep working.
import fs from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { signedIn, startSlice } from './harness.ts';

let browser: Browser;

beforeAll(async () => {
  const chrome = process.env.HUMANCTL_CHROME ?? '/usr/bin/google-chrome';
  browser = await chromium.launch({
    ...(fs.existsSync(chrome) ? { executablePath: chrome } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
}, 60_000);

afterAll(async () => { await browser?.close(); });

it.each(['Delete the recording', 'Send voice note'])('still stops the microphone on %s across a question update', async (button) => {
  const s = await startSlice({ owner: { name: 'Robin', voter: 'robin' } });
  const ctx = await signedIn(browser, s, 'phone-800');
  try {
    const put = (distance: string): void => {
      const post = { title: 'Maple trail', blocks: [
        { type: 'check', what: 'Distance', result: distance },
        { type: 'choices', question: 'Which route?', options: [{ id: 'ridge', label: 'Ridge' }, { id: 'valley', label: 'Valley' }] },
      ] };
      expect(s.cli(['post', '-', '--id', 'ridge', '--workspace', 'kiln'], JSON.stringify(post)).status).toBe(0);
    };
    put('2 km');
    await ctx.grantPermissions(['microphone'], { origin: s.url });
    const page = await ctx.newPage();
    await page.route('**/api/stream', (route) => route.abort());
    let uploads = 0;
    await page.route('**/voice*', (route) => {
      uploads++;
      return route.fulfill({ status: 400, json: { error: 'No transcription in this fixture' } });
    });
    await page.goto(s.url + '/i/agent-box/kiln/ridge');
    const mic = page.getByRole('button', { name: 'Record a voice note', exact: true });
    await mic.waitFor();
    const tracks = await page.evaluateHandle(() => {
      const observed: MediaStreamTrack[] = [];
      const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (options) => {
        const stream = await get(options);
        observed.push(...stream.getAudioTracks());
        return stream;
      };
      return observed;
    });
    await mic.press('Enter');
    const stop = page.getByRole('button', { name: button, exact: true });
    await stop.focus();
    // Collect audio from the fake input so Send has a nonempty clip.
    await page.waitForTimeout(600);
    const states = () => tracks.evaluate((audio) => audio.map((track) => track.readyState));
    expect(await states()).toEqual(['live']);
    await page.keyboard.down('Space');
    put('20 km');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.locator('[data-variant="open"]').getByText('20 km', { exact: true }).waitFor();
    expect(await stop.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.keyboard.up('Space');
    await expect.poll(states).toEqual(['ended']);
    if (button === 'Send voice note') await expect.poll(() => uploads).toBe(1);
    else expect(uploads).toBe(0);
    await tracks.dispose();
  } finally {
    await ctx.close();
    await s.close();
  }
});
