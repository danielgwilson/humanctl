import type { KeyTest } from './lib.ts';

// The light page's button takes a tab stop.
const test: KeyTest = {
  item: 'notice',
  state: 'light-page',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Load the full page$/);
  },
};
export default test;
