import type { KeyTest } from './lib.ts';

// The buttons in order, then the next round's button after the hairline.
const test: KeyTest = {
  item: 'board-end',
  state: 'next-round',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Back to Taste$/);
    t.expectControl(await t.tab(), /^Start round 2$/);
  },
};
export default test;
