import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'post-card',
  state: 'pinned',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Claude Code: Release checklist for the docs site$/);
    t.expectControl(await t.tab(), /^Posts from Claude Code$/);
    t.expectControl(await t.tab(), /^Posts in fieldnotes$/);
  },
};
export default test;
