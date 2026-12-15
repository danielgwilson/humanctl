import type { KeyTest } from './lib.ts';

// Each board is one button; Tab moves row to row in list order.
const test: KeyTest = {
  item: 'board-list',
  state: 'list',
  async run(t) {
    t.expectControl(await t.tabInto(), /^App icon directions/);
    t.expectControl(await t.tab(), /^Recipe photo styles/);
  },
};
export default test;
