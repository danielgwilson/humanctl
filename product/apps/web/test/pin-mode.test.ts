// The pin mode and the card phase as tables: every (state, event) pair.

import { describe, expect, it } from 'vitest';

import { AT_REST, answering, cardPhase, type CardPhase, type CardPhaseEvent } from '@humanctl/ui/blocks/card-phase';
import { IDLE, noteOf, pinMode, placingOf, selectedOf, type PinDraft, type PinEvent, type PinMode } from '../src/screens/pin-mode.ts';

const fresh: PinDraft = { cardId: 'c1', n: 2, text: '', saved: false, x: 0.2, y: 0.3 };
const saved: PinDraft = { cardId: 'c1', n: 1, text: 'old', saved: true, t: '2026-01-01T00:00:00.000Z', x: 0.5, y: 0.5 };
const typed: PinDraft = { ...fresh, text: 'half a thought' };

const modes: Record<string, PinMode> = {
  idle: IDLE,
  placing: { kind: 'placing' },
  'writing new': { kind: 'writing', pin: typed },
  'writing saved': { kind: 'writing', pin: saved },
  viewing: { kind: 'viewing', n: 3 },
};
const events: Record<string, PinEvent> = {
  place: { type: 'place' },
  'place on': { type: 'place', on: true },
  'place off': { type: 'place', on: false },
  escape: { type: 'escape' },
  drop: { type: 'drop', draft: fresh },
  open: { type: 'open', pin: saved },
  select: { type: 'select', n: 4 },
  'select none': { type: 'select', n: null },
  done: { type: 'done' },
  remove: { type: 'remove' },
  lock: { type: 'lock' },
  results: { type: 'results' },
  'viewer-close': { type: 'viewer-close' },
  card: { type: 'card' },
};
const W = (pin: PinDraft): PinMode => ({ kind: 'writing', pin });
const P: PinMode = { kind: 'placing' };
const V = (n: number): PinMode => ({ kind: 'viewing', n });

// expected[mode][event]
const expected: Record<string, Record<string, PinMode>> = {
  idle: { place: P, 'place on': P, 'place off': IDLE, escape: IDLE, drop: IDLE, open: W(saved), select: V(4), 'select none': IDLE, done: IDLE, remove: IDLE, lock: IDLE, results: IDLE, 'viewer-close': IDLE, card: IDLE },
  placing: { place: IDLE, 'place on': P, 'place off': IDLE, escape: IDLE, drop: W(fresh), open: W(saved), select: P, 'select none': P, done: P, remove: P, lock: IDLE, results: IDLE, 'viewer-close': IDLE, card: IDLE },
  'writing new': { place: W(typed), 'place on': W(typed), 'place off': W(typed), escape: W(typed), drop: W(typed), open: W(typed), select: W(typed), 'select none': W(typed), done: IDLE, remove: IDLE, lock: IDLE, results: IDLE, 'viewer-close': W(typed), card: IDLE },
  'writing saved': { place: W(saved), 'place on': W(saved), 'place off': W(saved), escape: W(saved), drop: W(saved), open: W(saved), select: W(saved), 'select none': W(saved), done: V(1), remove: IDLE, lock: IDLE, results: IDLE, 'viewer-close': W(saved), card: IDLE },
  viewing: { place: P, 'place on': P, 'place off': V(3), escape: IDLE, drop: V(3), open: W(saved), select: V(4), 'select none': IDLE, done: V(3), remove: V(3), lock: IDLE, results: IDLE, 'viewer-close': IDLE, card: IDLE },
};

describe('pinMode', () => {
  for (const [m, mode] of Object.entries(modes)) {
    for (const [e, event] of Object.entries(events)) {
      it(`${m} + ${e}`, () => {
        expect(pinMode(mode, event)).toEqual(expected[m]![e]);
      });
    }
  }
  it('the table covers every event type', () => {
    const all = ['place', 'escape', 'drop', 'open', 'select', 'done', 'remove', 'lock', 'results', 'viewer-close', 'card'];
    expect(new Set(Object.values(events).map((e) => e.type))).toEqual(new Set(all));
  });
  it('C while a note is open keeps the typed words', () => {
    const m = pinMode(modes['writing new']!, { type: 'place' });
    expect(noteOf(m)?.text).toBe('half a thought');
    expect(placingOf(m)).toBe(false);
  });
  it('reads placing, the note and the picked comment from the mode', () => {
    expect([placingOf(P), noteOf(W(saved)), selectedOf(V(3)), selectedOf(W(saved)), selectedOf(W(typed)), selectedOf(P)]).toEqual([true, saved, 3, 1, null, null]);
  });
});

describe('cardPhase', () => {
  const flying: CardPhase = { kind: 'flying', dir: 'right' };
  const phases: Record<string, CardPhase> = { idle: AT_REST, dragging: { kind: 'dragging' }, flying, settling: { kind: 'settling' } };
  const evs: Record<string, CardPhaseEvent> = { grab: { type: 'grab' }, release: { type: 'release' }, fly: { type: 'fly', dir: 'left' }, land: { type: 'land' }, settled: { type: 'settled' }, reset: { type: 'reset' } };
  const want: Record<string, Record<string, CardPhase>> = {
    idle: { grab: phases.dragging!, release: AT_REST, fly: { kind: 'flying', dir: 'left' }, land: AT_REST, settled: AT_REST, reset: AT_REST },
    dragging: { grab: phases.dragging!, release: AT_REST, fly: { kind: 'flying', dir: 'left' }, land: phases.dragging!, settled: phases.dragging!, reset: AT_REST },
    flying: { grab: flying, release: flying, fly: flying, land: phases.settling!, settled: flying, reset: AT_REST },
    settling: { grab: phases.settling!, release: phases.settling!, fly: phases.settling!, land: phases.settling!, settled: AT_REST, reset: AT_REST },
  };
  for (const [p, phase] of Object.entries(phases)) {
    for (const [e, ev] of Object.entries(evs)) it(`${p} + ${e}`, () => expect(cardPhase(phase, ev)).toEqual(want[p]![e]));
  }
  it('flying and settling are answering; the rest take a new answer', () => {
    expect(Object.values(phases).map(answering)).toEqual([false, false, true, true]);
  });
});
