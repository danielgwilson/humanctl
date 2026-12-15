import type { KeyTest } from './lib.ts';

// Opening puts focus on Done; Tab moves to Share and back; the chevrons of a set take no tab stop
// (lib/hub-viewer-page.ts:79, lib/hub-shots-page.ts:109).
const test: KeyTest = {
  item: 'media-viewer',
  state: 'set',
  async run(t) {
    const first = await t.focused();
    t.expect(first.name === 'Done', `focus starts on Done, found "${first.name}"`);
    t.expectControl(await t.tab(), /^Share$/);
    t.expectControl(await t.press('Shift+Tab'), /^Done$/);
  },
};
export default test;
