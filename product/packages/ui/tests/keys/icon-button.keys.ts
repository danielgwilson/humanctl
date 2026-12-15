import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'icon-button',
  state: 'default',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Show hidden$/);
    const on = await t.tab();
    t.expectControl(on, /^Hide again$/);
    t.expect(on.attrs['aria-pressed'] === 'true', 'the eye says it is pressed while hidden things show');
    t.expectControl(await t.tab(), /^Settings$/);
  },
};
export default test;
