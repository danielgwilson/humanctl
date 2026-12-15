import type { KeyTest } from './lib.ts';

// In the drawer the pins are in the tab order, each named by its number and note.
const test: KeyTest = {
  item: 'board-pins',
  state: 'pins',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Pin 1: The top arc is too thin/);
    t.expectControl(await t.tab(), /^Pin 2: Keep this curve$/);
  },
};
export default test;
