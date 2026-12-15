import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'segmented-control',
  state: 'all',
  async run(t) {
    const f = await t.tabInto();
    t.expectControl(f, /^All$/);
    const next = await t.press('ArrowRight');
    t.expect(/^Needs you/.test(next.name), `ArrowRight moved focus to "${next.name}", not Needs you`);
    const on = await t.press('Enter');
    t.expect(on.attrs['aria-pressed'] === 'true' || on.attrs['data-pressed'] !== null, 'Enter did not select the focused segment');
  },
};
export default test;
