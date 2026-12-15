import type { KeyTest } from './lib.ts';

// The field takes focus when the bar opens; Tab goes to the trash, then Done.
const test: KeyTest = {
  item: 'board-pin-note',
  state: 'saved',
  async run(t) {
    const f = await t.focused();
    t.expect(f.tag === 'textarea' && /Comment on pin 2 of card 23/.test(f.name), `the field has focus first, got ${f.tag} "${f.name}"`);
    t.expectControl(await t.tab(), /^Remove this pin$/);
    t.expectControl(await t.tab(), /^Done$/);
  },
};
export default test;
