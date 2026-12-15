import type { KeyTest } from './lib.ts';

// ArrowRight sends the top card: its transform takes a translate. The card's first frame can land after the key
// returns when the run shares the machine with other tabs (main's full run read "none" once), so the test
// waits up to 500 ms for the translate rather than reading the transform once.
const TOP = '[data-shot] [data-depth="0"]';
const transformOf = (sel: string): string => (document.querySelector(sel) as HTMLElement | null)?.style.transform ?? '';

const test: KeyTest = {
  item: 'board-card',
  state: 'statement',
  async run(t) {
    const card = await t.tabInto();
    t.expectControl(card, /Gift cards as their own section/);
    await t.press('ArrowRight');
    const moved = await t.page
      .waitForFunction((sel) => {
        const v = (document.querySelector(sel) as HTMLElement | null)?.style.transform ?? '';
        return /translate/.test(v) ? v : false;
      }, TOP, { timeout: 500, polling: 'raf' })
      .then(async (h) => String(await h.jsonValue()))
      .catch(() => t.page.evaluate(transformOf, TOP));
    t.expect(/translate/.test(moved), `ArrowRight did not send the card within 500 ms (transform "${moved}")`);
  },
};
export default test;
