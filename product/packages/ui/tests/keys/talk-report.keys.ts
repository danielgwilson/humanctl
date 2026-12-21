import type { KeyTest } from './lib.ts';

// A keyboard user can open the first affected card or dismiss the recording status.
const test: KeyTest = {
  item: 'talk-report',
  state: 'words',
  async run(t) {
    t.expectControl(await t.tabInto(), /^See the comment on #2$/);
    t.expectControl(await t.tab(), /^Close$/);
  },
};
export default test;
