import type { KeyTest } from './lib.ts';

// The only control in a thread is a link in an agent's reply; it takes focus and shows it.
const test: KeyTest = {
  item: 'reply-thread',
  state: 'thread',
  async run(t) {
    let f = await t.tabInto();
    // The reactions row comes first in this state; tab past it to the reply's link.
    for (let i = 0; i < 6 && f.tag !== 'a'; i += 1) f = await t.tab();
    t.expectControl(f, /^kiln\.example\.test\/booking$/);
  },
};
export default test;
