import type { KeyTest } from './lib.ts';

// Each section's and each board's row is one button; Tab moves through them in order.
const test: KeyTest = {
  item: 'taste-profile',
  state: 'full',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Wordmarks/);
    t.expectControl(await t.tab(), /^Overhead shots/);
    t.expectControl(await t.tab(), /^Flow arrows/);
  },
};
export default test;
