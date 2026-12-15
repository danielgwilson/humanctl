import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'large-title',
  state: 'default',
  async run(t) {
    const f = await t.tabInto();
    t.expectControl(f, /^6 need you$/);
    t.expect(f.attrs['aria-pressed'] === 'false', 'the count does not say it is a toggle (aria-pressed)');
    t.expectControl(await t.tab(), /^More$/);
  },
};
export default test;
