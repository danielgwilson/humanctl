import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'hidden-bar',
  state: 'showing',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Hide$/);
  },
};
export default test;
