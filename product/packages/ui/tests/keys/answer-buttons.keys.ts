import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'answer-buttons',
  state: 'two',
  async run(t) {
    const f = await t.tabInto();
    t.expectControl(f, /^Ship tonight$/);
    t.expect(f.attrs['aria-keyshortcuts'] === '1', 'the first answer does not announce its key, 1');
  },
};
export default test;
