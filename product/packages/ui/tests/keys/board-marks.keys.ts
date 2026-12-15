import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'board-marks',
  state: 'filled',
  async run(t) {
    // The sheet takes focus on its Close button; Tab then walks the fields and the two buttons.
    t.expectControl(await t.tabInto(), /^Close$/);
    t.expectControl(await t.tab(), /^Tags$/);
    t.expectControl(await t.tab(), /^Project$/);
    t.expectControl(await t.tab(), /^Save$/);
    t.expectControl(await t.tab(), /^Archive board$/);
  },
};
export default test;
