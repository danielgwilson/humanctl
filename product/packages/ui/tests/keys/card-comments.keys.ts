import type { KeyTest } from './lib.ts';

// Tab goes to Pin a comment, then Edit and Delete under each comment in order, then the reply field.
const test: KeyTest = {
  item: 'card-comments',
  state: 'thread',
  async run(t) {
    t.expectControl(await t.tab(), /^Pin a comment$/);
    t.expectControl(await t.tab(), /^Edit$/);
    t.expectControl(await t.tab(), /^Delete$/);
  },
};
export default test;
