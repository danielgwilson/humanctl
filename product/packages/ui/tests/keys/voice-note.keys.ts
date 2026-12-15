import type { KeyTest } from './lib.ts';

// Play is the one stop in Tab order; the bars are for a pointer (today's seek is a tap on them).
const test: KeyTest = {
  item: 'voice-note',
  state: 'transcribed',
  async run(t) {
    t.expectControl(await t.tabInto(), /^Play voice note, 0:11$/);
  },
};
export default test;
