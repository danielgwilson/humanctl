import type { KeyTest } from './lib.ts';

// The row is one button: Tab reaches it, and its name starts with the title.
const test: KeyTest = {
  item: 'taste-row',
  state: 'next',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Taste profile/);
  },
};
export default test;
