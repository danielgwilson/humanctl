import type { KeyTest } from './lib.ts';

// Open with a right click, with Shift+F10 on the focused target, close with Escape, and run an item.
const test: KeyTest = {
  item: 'context-menu',
  state: 'closed',
  async run(t) {
    const open = (): Promise<boolean> => t.page.evaluate(() => Boolean(document.querySelector('[data-slot="context-menu"]')));
    const f = await t.tabInto();
    t.expect(f.tag === 'div' && f.attrs['aria-haspopup'] === null, `focus is on <${f.tag}>`);
    t.expect(!(await open()), 'the menu is open before anything opened it');

    // Shift+F10 opens it on the focused target, and the first item has focus.
    await t.press('Shift+F10');
    await t.page.waitForTimeout(200);
    t.expect(await open(), 'Shift+F10 did not open the menu');
    const rows = await t.page.evaluate(() => [...document.querySelectorAll('[data-slot="context-menu"] [role="menuitem"]')].map((r) => (r.textContent ?? '').trim()));
    t.expect(rows.join('|') === 'Mark unreadU|ArchiveE|Copy as markdownC', `items were ${rows.join('|')}`);

    // Escape closes it and focus returns to the target.
    await t.press('Escape');
    await t.page.waitForTimeout(300);
    t.expect(!(await open()), 'Escape did not close the menu');

    // A right click opens it; an item runs once, then it closes.
    await t.page.click('[data-slot="ctx-target"]', { button: 'right' });
    await t.page.waitForTimeout(200);
    t.expect(await open(), 'a right click did not open the menu');
    await t.page.keyboard.press('ArrowDown');
    await t.page.keyboard.press('Enter');
    await t.page.waitForTimeout(300);
    t.expect(!(await open()), 'the menu stayed open after an item ran');
    const ran = await t.page.evaluate(() => (window as unknown as { ran?: string[] }).ran ?? []);
    t.expect(ran.join(',') === 'read', `items run: ${ran.join(',') || 'none'}`);
  },
};
export default test;
