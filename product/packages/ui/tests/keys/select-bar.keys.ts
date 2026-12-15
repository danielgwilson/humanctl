import type { KeyTest } from './lib.ts';

// Tab walks Select all, then Read, Unread, Archive and Cancel.
const test: KeyTest = {
  item: 'select-bar',
  state: 'default',
  async run(t) {
    t.expectControl(await t.tab(), /^Select all$/);
    t.expectControl(await t.tab(), /^Read$/);
    t.expectControl(await t.tab(), /^Unread$/);
    t.expectControl(await t.tab(), /^Archive$/);
    t.expectControl(await t.tab(), /^Cancel$/);
  },
};
export default test;
