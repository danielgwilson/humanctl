import type { KeyTest } from './lib.ts';

// The pill takes a tab stop while it holds posts.
const test: KeyTest = {
  item: 'new-pill',
  state: 'one',
  async run(t) {
    t.expectControl(await t.tabInto(), /^1 new post$/);
  },
};
export default test;
