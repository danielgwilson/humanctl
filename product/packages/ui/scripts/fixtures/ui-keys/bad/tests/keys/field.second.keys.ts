// A second test for field that checks nothing.
const test = {
  item: 'field',
  state: 'default',
  async run(t: { tab: () => Promise<unknown> }) {
    await t.tab();
  },
};
export default test;
