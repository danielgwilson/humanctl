import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'post-details',
  state: 'closed',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Details$/);
  },
};
export default test;
