import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'palette',
  state: 'empty',
  async run(t) {
    // The field has the cursor as the palette opens; the rows are options it points at.
    const field = await t.focused();
    t.expect(field.tag === 'input' && field.role === 'combobox', `focus is on <${field.tag}>, not the palette's field`);
    t.expect(field.name === 'Jump to', `the field is named "${field.name}"`);
    const active = async (): Promise<string | null> => t.page.evaluate(() => document.querySelector('[data-slot="palette"] input')?.getAttribute('aria-activedescendant') ?? null);
    t.expect((await active()) === 'palette-row-0', 'the first row is not highlighted');
    await t.press('ArrowDown');
    t.expect((await active()) === 'palette-row-1', 'Down did not move to the second row');
    await t.press('ArrowUp');
    await t.press('ArrowUp');
    t.expect((await active()) === 'palette-row-8', 'Up from the first row did not wrap to the last');
    const stay = await t.press('Tab');
    t.expect(stay.tag === 'input' && stay.role === 'combobox', 'Tab took the focus out of the palette');
  },
};
export default test;
