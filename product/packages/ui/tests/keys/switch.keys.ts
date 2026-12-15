import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'switch',
  state: 'off',
  async run(t) {
    const f = await t.tabInto();
    t.expectControl(f, /^Kind badge on tiles$/);
    t.expect(f.role === 'switch', `the switch has role ${String(f.role)}`);
    await t.press(' ');
    const on = await t.page.evaluate(() => document.activeElement?.getAttribute('aria-checked'));
    t.expect(on === 'true', `Space left aria-checked ${String(on)}`);
  },
};
export default test;
