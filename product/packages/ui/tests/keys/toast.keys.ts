import type { KeyTest } from './lib.ts';

// The toast's button takes a tab stop while the toast shows.
const test: KeyTest = {
  item: 'toast',
  state: 'action',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Undo$/);
  },
};
export default test;
