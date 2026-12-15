// The prediction after each answer (engine prefs.each :2260, dSlip :3677-3694): the slip's words.

import { describe, expect, it } from 'vitest';

import { slipWords } from '../src/end.ts';

const three = { meta: { title: 'T' }, sections: [] };
const four = { meta: { title: 'F', answers: 4 }, sections: [] };

describe('the slip after an answer', () => {
  it('says the predicted answer and how it compares, as the engine words it', () => {
    expect(slipWords(three, 'agree', 'agree', { v: 'agree' })).toMatchObject({ label: 'Agree', word: 'Same as you' });
    // One step off on a three-answer card is a miss; on four answers it is "One answer away".
    expect(slipWords(three, 'agree', 'partly', { v: 'agree' }).word).toBe('Missed');
    expect(slipWords(four, 'look', 'like', { v: 'love', why: 'Plain headers won last time.' })).toEqual({ label: 'Love', tone: expect.any(String), word: 'One answer away', why: 'Plain headers won last time.' });
    expect(slipWords(four, 'look', 'dislike', { v: 'love' }).word).toBe('Missed');
  });
});
