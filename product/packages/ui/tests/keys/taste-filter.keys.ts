import type { KeyTest } from './lib.ts';

// In the sheet each value is a button: Tab goes from value to value in list order, status first.
const test: KeyTest = {
  item: 'taste-filter',
  state: 'sheet',
  async run(t) {
    const first = await t.tabInto();
    t.expect(first.attrs['aria-pressed'] !== undefined || /Close/.test(first.name ?? ''), 'the first stop is a value or the close button');
    for (let i = 0; i < 12; i++) {
      const c = await t.tab();
      if (/^To vote/.test(c.name ?? '')) { t.expectControl(await t.tab(), /^In progress/); return; }
    }
    t.expect(false, 'To vote was not reached by Tab');
  },
};
export default test;
