import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'hidden-lock',
  state: 'on',
  async run(t) {
    const sw = await t.tabInto();
    t.expectControl(sw, /^Ask for Face ID before hidden things show$/);
    t.expect(sw.role === 'switch', 'the lock is a switch');
    t.expectControl(await t.tab(), /^Add this device$/);
  },
};
export default test;
