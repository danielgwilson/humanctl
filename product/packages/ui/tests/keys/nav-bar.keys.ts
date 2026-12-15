import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'nav-bar',
  state: 'post',
  async run(t) {
    t.expectControl(await t.tabInto(), /Feed/);
    t.expectControl(await t.tab(), /^Save$/);
    t.expectControl(await t.tab(), /^More actions$/);
  },
};
export default test;
