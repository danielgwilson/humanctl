import type { KeyTest } from './lib.ts';

// Cards (the way back), the two segments, then each card's row in order.
const test: KeyTest = {
  item: 'board-results',
  state: 'answers',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Cards$/);
    const seg = await t.tab();
    t.expect(/Your answers/.test(seg.name), `the segments come next, got "${seg.name}"`);
  },
};
export default test;
