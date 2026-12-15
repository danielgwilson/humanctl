import type { KeyTest } from './lib.ts';

// The viewer puts focus on Done as it opens; Tab then reaches each pin in turn, a button named by its note.
const test: KeyTest = {
  item: 'board-zoom-pins',
  state: 'pins',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Pin 1: The top arc is too thin/);
    t.expectControl(await t.tab(), /^Pin 2: Keep this curve/);
  },
};
export default test;
