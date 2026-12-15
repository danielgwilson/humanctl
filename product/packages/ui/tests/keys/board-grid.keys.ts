import type { KeyTest } from './lib.ts';

// The row first (sections, filters, Results), then each tile: its picture, then its answer buttons.
const test: KeyTest = {
  item: 'board-grid',
  state: 'grid',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Icons/);
    await t.tab();
    await t.tab();
    t.expectControl(await t.tab(), /^Unrated only/);
    await t.tab();
    await t.tab();
    t.expectControl(await t.tab(), /^Results/);
    t.expectControl(await t.tab(), /^Open card 1 in the cards/);
    t.expectControl(await t.tab(), /^Love/);
  },
};
export default test;
