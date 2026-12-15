import type { KeyTest } from './lib.ts';

// Cancel is the bar's one control and takes the first Tab.
const test: KeyTest = {
  item: 'board-placing-bar',
  state: 'default',
  async run(t) {
    t.expectControl(await t.tab(), /^Cancel$/);
  },
};
export default test;
