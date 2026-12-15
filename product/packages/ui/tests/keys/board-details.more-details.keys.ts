import type { KeyTest } from './lib.ts';

// More stays closed when the sheet also contains Details.
const test: KeyTest = {
  item: 'board-details',
  state: 'more-details',
  async run(t) {
    const more = await t.page.evaluate(() => {
      const f = [...document.querySelectorAll('details.board-details-fold')].find((d) => d.querySelector('.board-details-fold-name')?.textContent === 'More');
      return f ? { open: (f as HTMLDetailsElement).open } : null;
    });
    t.expect(more !== null, 'the sheet has no More fold');
    t.expect(more?.open === false, `More is ${more?.open ? 'open' : 'closed'}, expected closed`);
  },
};
export default test;
