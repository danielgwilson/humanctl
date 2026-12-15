import type { KeyTest } from './lib.ts';

// At the laptop size the sheet is a panel beside the content; its close button comes first.
const test: KeyTest = {
  item: 'sheet',
  state: 'open',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Close$/);
  },
};
export default test;
