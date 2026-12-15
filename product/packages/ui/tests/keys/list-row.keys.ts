import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'list-row',
  state: 'page',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Field notes style guide$/);
  },
};
export default test;
