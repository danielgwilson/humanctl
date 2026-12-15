import type { KeyTest } from './lib.ts';

// Each tile is a button named by its title and caption. Tab follows reading order.
const test: KeyTest = {
  item: 'board-tiles',
  state: 'grid',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Book cover directions/);
    t.expectControl(await t.tab(), /^App icon directions/);
    t.expectControl(await t.tab(), /^Diagram styles/);
  },
};
export default test;
