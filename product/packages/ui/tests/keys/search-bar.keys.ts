import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'search-bar',
  state: 'typed',
  async run(t) {
    // A laptop: the rail's two tabs, then the field under the rail, then its clear button.
    t.expectControl(await t.tabInto(), /^Feed$/);
    await t.tab();
    const field = await t.tab();
    t.expectControl(field, /^Search the feed$/);
    t.expect(field.value === 'radar', `the field holds "${field.value ?? ''}"`);
    const clear = await t.tab();
    t.expectControl(clear, /^Clear search$/);
    const after = await t.press('Enter');
    t.expect(after.tag === 'input' && after.value === '', 'Enter on Clear search did not empty the field and return the cursor to it');
  },
};
export default test;
