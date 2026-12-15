// One card's vote lifecycle as a single state, moved by a pure function. The page asks voteStatus(key) in
// vote-writes.ts instead of reading a busy set, an acked map and a newest map.
//
//   queued    a write is waiting behind another, or has not started.
//   inFlight  a write is on the wire (a newer one may wait behind it).
//   acked     the card's newest write was taken; the run is about to settle.
//   kept      the newest write failed in a way that may still save (no answer, 5xx, signed out): the answer stays
//             drawn and in the outbox until a later write, a read or Retry settles it.
//   reverted  the newest write was refused: the page puts back the last answer the server took.
//   null      no vote activity for the card.
//
// Transitions (rows: state, columns: event). A dash is an illegal move: the state stays as it is.
//
//              write     start     ack       keep      revert    settle    clear
//   null       queued    -         -         -         -         -         -
//   queued     queued    inFlight  -         -         -         -         -
//   inFlight   inFlight  inFlight  acked     kept      reverted  -         -
//   acked      queued    -         -         -         -         null      -
//   kept       queued    -         -         -         -         kept      null
//   reverted   queued    -         -         -         -         null      -
//
// Events: write (a write is queued), start (a write is sent), ack / keep / revert (the card's newest write was
// taken, failed and may save, or was refused; an older write's end is not an event, a newer one decides), settle (the
// run's last write is done and nothing newer is queued), clear (a read or a landed outbox entry says the server has
// the answer). A write on a card in `kept` starts a new run; `acked` and `reverted` leave on settle.

export type VoteState = 'queued' | 'inFlight' | 'acked' | 'kept' | 'reverted';
export type VoteEvent = 'write' | 'start' | 'ack' | 'keep' | 'revert' | 'settle' | 'clear';

export const VOTE_STATES: readonly VoteState[] = ['queued', 'inFlight', 'acked', 'kept', 'reverted'];
export const VOTE_EVENTS: readonly VoteEvent[] = ['write', 'start', 'ack', 'keep', 'revert', 'settle', 'clear'];

/** The state after an event; null is no activity. An illegal move returns `prev`. */
export function voteState(prev: VoteState | null, event: VoteEvent): VoteState | null {
  if (event === 'write') return prev === 'inFlight' ? 'inFlight' : 'queued';
  switch (prev) {
    case null: return null;
    case 'queued': return event === 'start' ? 'inFlight' : prev;
    case 'inFlight':
      if (event === 'start') return 'inFlight';
      if (event === 'ack') return 'acked';
      if (event === 'keep') return 'kept';
      if (event === 'revert') return 'reverted';
      return prev;
    case 'acked':
    case 'reverted': return event === 'settle' ? null : prev;
    case 'kept': return event === 'clear' ? null : prev;
  }
}

/** A write is queued or on its way, or its run has not settled: a read keeps the page's answer for the card. */
export const holdsAnswer = (s: VoteState | null): boolean => s !== null && s !== 'kept';
