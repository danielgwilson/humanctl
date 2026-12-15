import type { KeyTest } from './lib.ts';

// Tab reaches the first row; ArrowDown and ArrowUp move between rows, round the end; a letter is held and moves
// nothing (lib/hub-tools-page.ts:561-569).
const test: KeyTest = {
  item: 'post-menu',
  state: 'main',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Save$/);
    t.expectControl(await t.press('ArrowDown'), /^Pin to the top$/);
    t.expectControl(await t.press('ArrowUp'), /^Save$/);
    const last = await t.press('ArrowUp');
    t.expect(last.name === 'Copy post id', `ArrowUp from the first row goes round to the last, found "${last.name}"`);
    t.expectControl(await t.press('j'), /^Copy post id$/);
  },
};
export default test;
