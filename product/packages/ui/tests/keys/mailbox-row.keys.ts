import type { KeyTest } from './lib.ts';

// The row is one button: Tab reaches it, and its name is the place.
const test: KeyTest = {
  item: 'mailbox-row',
  state: 'archived',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Archived$/);
  },
};
export default test;
