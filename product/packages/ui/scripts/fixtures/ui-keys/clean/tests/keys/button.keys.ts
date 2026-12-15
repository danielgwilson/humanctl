const test = {
  item: 'button',
  state: 'default',
  async run(t: { tabInto: () => Promise<{ name: string }>; expect: (ok: boolean, why: string) => void }) {
    const f = await t.tabInto();
    t.expect(f.name === 'Ship tonight', 'focus lands on the first answer');
  },
};
export default test;
