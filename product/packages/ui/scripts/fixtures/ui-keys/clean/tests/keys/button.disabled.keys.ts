const test = {
  item: 'button',
  state: 'disabled',
  run: async (t: { press: (key: string) => Promise<unknown> }) => {
    await t.press('Tab');
  },
};
export default test;
