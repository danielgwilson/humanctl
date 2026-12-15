import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'talk-button',
  state: 'on',
  async run(t) {
    const b = await t.tabInto();
    t.expectControl(b, /^Stop the talk track$/);
    t.expect(b.attrs['aria-pressed'] === 'true', 'the button says it is on');
  },
};
export default test;
