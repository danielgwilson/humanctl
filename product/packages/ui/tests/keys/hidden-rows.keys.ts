import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'hidden-rows',
  state: 'shown',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Hide post$/);
    t.expectControl(await t.tab(), /^Hide everything from orchard$/);
  },
};
export default test;
