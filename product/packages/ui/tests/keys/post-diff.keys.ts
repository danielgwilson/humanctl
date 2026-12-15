import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'post-diff',
  state: 'closed',
  async run(t) {
    const row = await t.tabInto();
    t.expectControl(row, /servings\.ts/);
    t.expect(row.attrs['aria-expanded'] === 'false', 'a closed file row does not say aria-expanded="false"');
    const open = await t.press('Enter');
    t.expect(open.attrs['aria-expanded'] === 'true', 'Enter did not open the file');
  },
};
export default test;
