import type { KeyTest } from './lib.ts';

// With the picture button focused, Enter opens the picture. Arrow keys must leave the vote unchanged.
const test: KeyTest = {
  item: 'board-card',
  state: 'picture-live',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Cloud 3/);
    const zoom = await t.tab();
    t.expectControl(zoom, /^Show the whole picture$/);
    await t.press('Enter');
    await t.press(' ');
    await t.press('ArrowRight');
    await t.page.waitForTimeout(600);
    const log = await t.page.evaluate(() => {
      const b = document.querySelector('[data-answered]');
      return { answered: b?.getAttribute('data-answered'), opened: b?.getAttribute('data-opened'), pictures: b?.getAttribute('data-pictures') };
    });
    t.expect(log.pictures === '2', `Enter and Space on the picture button showed the picture ${log.pictures ?? '0'} times, not 2`);
    t.expect(log.opened === '0', `keys on the picture button opened the details ${log.opened ?? '?'} times`);
    t.expect(log.answered === '0', `ArrowRight on the picture button answered the card`);
  },
};
export default test;
