import type { KeyTest } from './lib.ts';

// A text block's links are live: Tab reaches the link, its name is the host and path, and its focus shows.
const test: KeyTest = {
  item: 'post-text',
  state: 'default',
  async run(t) {
    const link = await t.tabInto();
    t.expect(link.tag === 'a', `focus is on <${link.tag}>, not the link`);
    t.expectControl(link, /^github\.com\/example\/tidepool\/pull\/412$/);
  },
};
export default test;
