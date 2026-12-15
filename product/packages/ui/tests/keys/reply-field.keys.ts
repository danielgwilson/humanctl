import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'reply-field',
  state: 'typed',
  async run(t) {
    const field = await t.tabInto();
    t.expectControl(field, /^Reply to Claude Code$/);
    const sent = (): Promise<string> => t.page.evaluate(() => document.body.dataset.sent ?? '0');
    await t.press('Control+End');
    const enter = await t.press('Enter');
    t.expect((enter.value ?? '').endsWith('\n'), 'Enter did not add a line');
    t.expect((await sent()) === '0', 'Enter sent the reply');
    await t.press('Shift+Enter');
    t.expect((await sent()) === '0', 'Shift+Enter sent the reply');
    await t.press('Control+Enter');
    t.expect((await sent()) === '1', 'Ctrl+Enter did not send');
    await t.press('Meta+Enter');
    t.expect((await sent()) === '2', 'Cmd+Enter did not send');
    const send = await t.tab();
    t.expectControl(send, /^Send reply$/);
    t.expect(send.attrs.disabled === null, 'send is disabled with text in the field');
  },
};
export default test;
