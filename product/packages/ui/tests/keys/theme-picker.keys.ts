import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'theme-picker',
  state: 'automatic',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Light$/);
    t.expectControl(await t.tab(), /^Dark$/);
    await t.press('Enter');
    const checked = await t.page.evaluate(() => document.activeElement?.getAttribute('aria-checked'));
    t.expect(checked === 'true', `Enter on Dark left aria-checked ${String(checked)}`);
  },
};
export default test;
