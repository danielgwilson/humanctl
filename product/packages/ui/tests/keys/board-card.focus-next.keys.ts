import type { KeyTest } from './lib.ts';

// After a keyboard answer the next card takes focus so arrow keys keep working.
const test: KeyTest = {
  item: 'board-card',
  state: 'advances',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Gift cards as their own section/);
    await t.press('ArrowRight');
    await t.page.waitForFunction(() => document.querySelector('[data-answered]')?.getAttribute('data-answered') === '1');
    await t.page.waitForTimeout(100);
    const next = await t.focused();
    t.expect(next.inFrame, `after the answer focus is on <${next.tag}> "${next.name}", outside the board`);
    t.expectControl(next, /^A class calendar on the home page/);
    await t.press('ArrowLeft');
    await t.page.waitForFunction(() => document.querySelector('[data-answered]')?.getAttribute('data-answered') === '2');
    await t.page.waitForTimeout(100);
    t.expectControl(await t.focused(), /^Teacher bios under each class/);
  },
};
export default test;
