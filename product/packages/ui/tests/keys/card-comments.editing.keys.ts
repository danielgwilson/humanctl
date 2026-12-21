import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'card-comments',
  state: 'editing-blank',
  async run(t) {
    const field = await t.focused();
    t.expectControl(field, /^Edit comment 2$/);
    t.expect(field.attrs['aria-keyshortcuts'] === 'Control+Enter Meta+Enter', 'The field must announce the save shortcuts.');
    const save = t.page.getByRole('button', { name: 'Save', exact: true });
    t.expect(await save.isDisabled(), 'Save must be disabled while the edit is empty.');
    await t.type('Keep the curve.');
    const next = await t.press('Enter');
    t.expect(next.value === 'Keep the curve.\n', 'Plain Enter must add a line.');
    t.expectControl(await t.tab(), /^Delete$/);
    t.expectControl(await t.tab(), /^Cancel$/);
    t.expectControl(await t.tab(), /^Save$/);
  },
};
export default test;
