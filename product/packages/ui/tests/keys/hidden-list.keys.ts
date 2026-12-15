import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'hidden-list',
  state: 'closed',
  async run(t) {
    const row = await t.tabInto();
    t.expectControl(row, /^Hidden$/);
    t.expect(row.attrs['aria-expanded'] === 'false', 'the locked Hidden row says it is closed');
  },
};
export default test;
