import type { KeyTest } from './lib.ts';

// Hands-free, the bin is the strip's one control.
const test: KeyTest = {
  item: 'voice-recorder',
  state: 'lock',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Delete the recording$/);
  },
};
export default test;
