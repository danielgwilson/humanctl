import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'button',
  state: 'default',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Ship tonight$/);
    t.expectControl(await t.tab(), /^Wait for Monday$/);
  },
};
export default test;
