import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'search-scopes',
  state: 'term',
  async run(t) {
    const all = await t.tabInto();
    t.expectControl(all, /^All$/);
    const next = await t.press('ArrowRight');
    t.expect(/^Needs you/.test(next.name), `ArrowRight moved focus to "${next.name}", not Needs you`);
    const show = await t.tab();
    t.expectControl(show, /^Show all 195$/);
  },
};
export default test;
