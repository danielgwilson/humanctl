import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'tab-bar',
  state: 'feed',
  async run(t) {
    const feed = await t.tabInto();
    t.expectControl(feed, /^Feed$/);
    t.expect(feed.attrs['aria-current'] === 'page', 'the selected tab does not carry aria-current');
    t.expectControl(await t.tab(), /^Taste/);
    const taste = await t.press('Enter');
    t.expect(taste.attrs['aria-current'] === 'page', 'Enter on Taste did not select it');
  },
};
export default test;
