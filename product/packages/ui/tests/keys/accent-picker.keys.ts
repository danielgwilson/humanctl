import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'accent-picker',
  state: 'indigo',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Red$/);
    t.expectControl(await t.tab(), /^Orange$/);
    await t.press('Enter');
    const checked = await t.page.evaluate(() => document.activeElement?.getAttribute('aria-checked'));
    t.expect(checked === 'true', `Enter on Orange left aria-checked ${String(checked)}`);
    for (let i = 0; i < 10; i += 1) await t.tab();
    const well = await t.focused();
    t.expect(well.tag === 'input' && /Pick a color/.test(well.name), `after the eleven swatches focus is on "${well.name}" (${well.tag})`);
  },
};
export default test;
