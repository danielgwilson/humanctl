import type { KeyTest } from './lib.ts';

// Opening puts focus on the first reaction; Tab moves along the set.
const test: KeyTest = {
  item: 'tapback',
  state: 'open',
  async run(t) {
    const first = await t.focused();
    t.expect(first.name === '\u2764\uFE0F', `focus starts on the heart, found "${first.name}"`);
    t.expectControl(await t.tab(), /^\uD83D\uDC4D$/);
  },
};
export default test;
