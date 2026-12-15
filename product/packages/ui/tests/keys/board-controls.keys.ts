import type { KeyTest } from './lib.ts';

const test: KeyTest = {
  item: 'board-controls',
  state: 'three',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Rewind$/);
    const no = await t.tab();
    t.expectControl(no, /^No$/);
    t.expect(no.attrs['aria-keyshortcuts'] === 'ArrowLeft', 'the left answer does not announce ArrowLeft');
  },
};
export default test;
