// The transition table in src/vote-state.ts, every state against every event.

import { describe, expect, it } from 'vitest';

import { VOTE_EVENTS, VOTE_STATES, voteState, type VoteEvent, type VoteState } from '../src/vote-state.ts';

const TABLE: Record<string, Record<VoteEvent, VoteState | null>> = {
  none: { write: 'queued', start: null, ack: null, keep: null, revert: null, settle: null, clear: null },
  queued: { write: 'queued', start: 'inFlight', ack: 'queued', keep: 'queued', revert: 'queued', settle: 'queued', clear: 'queued' },
  inFlight: { write: 'inFlight', start: 'inFlight', ack: 'acked', keep: 'kept', revert: 'reverted', settle: 'inFlight', clear: 'inFlight' },
  acked: { write: 'queued', start: 'acked', ack: 'acked', keep: 'acked', revert: 'acked', settle: null, clear: 'acked' },
  kept: { write: 'queued', start: 'kept', ack: 'kept', keep: 'kept', revert: 'kept', settle: 'kept', clear: null },
  reverted: { write: 'queued', start: 'reverted', ack: 'reverted', keep: 'reverted', revert: 'reverted', settle: null, clear: 'reverted' },
};

describe('voteState', () => {
  it('covers every state', () => {
    expect(Object.keys(TABLE).sort()).toEqual(['none', ...VOTE_STATES].sort());
  });
  for (const [name, row] of Object.entries(TABLE)) {
    for (const e of VOTE_EVENTS) {
      it(`${name} + ${e} -> ${String(row[e])}`, () => {
        expect(voteState(name === 'none' ? null : (name as VoteState), e)).toBe(row[e]);
      });
    }
  }
});
