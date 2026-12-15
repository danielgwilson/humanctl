import type { KeyTest } from './lib.ts';

// On laptops, tab through Close, the expandable sections and the comment bar in the side panel.
// Verify that the comment bar shows focus.
const test: KeyTest = {
  item: 'board-details',
  state: 'chosen',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Close$/);
    const fold = await t.tab();
    t.expect(fold.tag === 'summary', `after close, focus is on <${fold.tag}> "${fold.name}", not a fold`);
    t.expectControl(fold, /^More/);
    const bar = await t.tab();
    t.expect(bar.tag === 'textarea', `after close, focus is on <${bar.tag}> "${bar.name}", not the comment bar`);
    t.expectControl(bar, /^Comment on this card$/);
  },
};
export default test;
