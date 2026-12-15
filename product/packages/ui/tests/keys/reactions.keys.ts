import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'reactions',
  state: 'some',
  async run(t) {
    t.expectControl(await t.tabInto(), /4 replies/);
    const chip = await t.tab();
    t.expectControl(chip, /yours/);
    t.expect(chip.attrs['aria-pressed'] === 'true', 'the selected reaction is missing aria-pressed="true"');
  },
};
export default test;
