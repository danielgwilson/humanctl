import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'hidden-locked',
  state: 'post',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Show$/);
  },
};
export default test;
