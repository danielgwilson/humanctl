import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'settings-screen',
  state: 'top',
  async run(t) {
    t.expectControl(await t.tabInto(), /Feed/);
    t.expectControl(await t.tab(), /^Light$/);
  },
};
export default test;
