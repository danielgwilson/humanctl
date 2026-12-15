import type { KeyTest } from './lib.ts';

// Continue first, then the ways out, in order.
const test: KeyTest = {
  item: 'run-handoff',
  state: 'next',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Continue/);
    t.expectControl(await t.tab(), /^See how this board went/);
    t.expectControl(await t.tab(), /^Back to Taste/);
  },
};
export default test;
