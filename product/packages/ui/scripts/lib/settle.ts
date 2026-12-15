// Layout and keyboard tests need stable controls before measurement or the first key press.
// On a busy machine, a sheet may still be opening or a viewer may still be assigning focus after a fixed delay.
// Wait for pictures, finite animations and elements marked data-sharpening or data-entering. Then require
// stable layout boxes and focus for 150 ms. Ignore transforms and infinite animations such as spinners.

import type { Page } from 'playwright-core';

export async function settle(page: Page, capMs = 3000): Promise<void> {
  await page.evaluate(async (cap) => {
    const t0 = performance.now();
    const left = (): number => Math.max(0, cap - (performance.now() - t0));
    const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
    for (const i of document.querySelectorAll('img[loading="lazy"]')) (i as HTMLImageElement).loading = 'eager';
    const pending = [...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }));
    await Promise.race([Promise.all(pending), sleep(left())]);
    await document.fonts.ready;
    // Layout boxes without transforms (offset*), and what has focus.
    const snapshot = (): string => {
      const a = document.activeElement;
      const boxes = [...document.querySelectorAll<HTMLElement>('[data-shot] *')].slice(0, 600).map((e) => `${e.offsetLeft},${e.offsetTop},${e.offsetWidth},${e.offsetHeight}`).join(';');
      return `${a?.tagName ?? ''}:${a?.getAttribute('aria-label') ?? a?.textContent?.slice(0, 40) ?? ''}|${boxes}`;
    };
    let last = '';
    let still = 0;
    while (left() > 0) {
      const moving = document.getAnimations().filter((x) => x.playState === 'running' && x.effect?.getComputedTiming().iterations !== Infinity);
      if (moving.length) {
        await Promise.race([Promise.all(moving.map((x) => x.finished.catch(() => undefined))), sleep(Math.min(250, left()))]);
        still = 0;
        continue;
      }
      if (document.querySelector('[data-sharpening], [data-entering]')) {
        await sleep(30);
        still = 0;
        continue;
      }
      const s = snapshot();
      if (s === last) {
        still += 1;
        if (still >= 3) return;
      } else {
        still = 0;
        last = s;
      }
      await sleep(50);
    }
  }, capMs);
}
