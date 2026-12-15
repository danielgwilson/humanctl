// Where the top card is in an answer: at rest, held by a finger, flying out, or putting the stack back. One value
// replaces a busy flag. A request (button or key) that comes in while the card flies is refused; see board-card.

import type { BoardDir } from '../lib/board-types';

export type CardPhase =
  | { kind: 'idle' }
  | { kind: 'dragging' }
  | { kind: 'flying'; dir: BoardDir }
  | { kind: 'settling' };

export type CardPhaseEvent =
  | { type: 'grab' }
  | { type: 'release' }
  | { type: 'fly'; dir: BoardDir }
  | { type: 'land' }
  | { type: 'settled' }
  | { type: 'reset' };

export const AT_REST: CardPhase = { kind: 'idle' };

export function cardPhase(p: CardPhase, e: CardPhaseEvent): CardPhase {
  switch (e.type) {
    case 'grab': return p.kind === 'idle' ? { kind: 'dragging' } : p;
    case 'release': return p.kind === 'dragging' ? AT_REST : p;
    case 'fly': return p.kind === 'idle' || p.kind === 'dragging' ? { kind: 'flying', dir: e.dir } : p;
    case 'land': return p.kind === 'flying' ? { kind: 'settling' } : p;
    case 'settled': return p.kind === 'settling' ? AT_REST : p;
    case 'reset': return AT_REST;
  }
}

/** A card that is flying or settling takes no new answer; a request then waits for the next card. */
export const answering = (p: CardPhase): boolean => p.kind === 'flying' || p.kind === 'settling';
