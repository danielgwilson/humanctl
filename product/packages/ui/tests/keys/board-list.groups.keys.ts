import type { KeyTest } from './lib.ts';

// A project row is a button that opens in place: Enter shows its boards (aria-expanded), and Tab goes on into them.
const test: KeyTest = {
  item: 'board-list',
  state: 'groups',
  async run(t) {
    const row = await t.tabInto();
    t.expectControl(row, /^roadmap-taste/);
    t.expect(row.attrs['aria-expanded'] === 'false', `the project row starts closed, aria-expanded ${String(row.attrs['aria-expanded'])}`);
    const open = await t.press('Enter');
    t.expect(open.attrs['aria-expanded'] === 'true', `Enter opens the project, aria-expanded ${String(open.attrs['aria-expanded'])}`);
    t.expectControl(await t.tab(), /^Roadmap: Q1 bets/);
  },
};
export default test;
