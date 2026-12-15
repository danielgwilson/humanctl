import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'text-field',
  state: 'long',
  async run(t) {
    const f = await t.tabInto();
    t.expectControl(f, /^Reply to Claude Code$/);
    t.expect(f.tag === 'textarea', `focus is on a <${f.tag}>, not the field`);
    await t.press('Control+End');
    const after = await t.type('!');
    t.expect((after.value ?? '').endsWith('!'), 'typing did not reach the field');
  },
};
export default test;
