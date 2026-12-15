import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'pressable',
  state: 'default',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Press$/);
  },
};
export default test;
