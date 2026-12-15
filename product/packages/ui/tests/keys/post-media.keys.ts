import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'post-media',
  state: 'set',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Open Picture 1 of 3$/);
  },
};
export default test;
