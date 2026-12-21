// One mode for pins on the board: placing a pin, writing its note and a picked comment cannot be on together.
// A pure transition table; board.tsx holds the value and dispatches the events.

// Keep the original timestamp for a saved comment, even if another screen edits it.
export type PinDraft = { cardId: string; n: number; text: string; x?: number; y?: number }
  & ({ saved: true; t: string; inline?: true } | { saved: false; inline?: never });

export type PinMode =
  | { kind: 'idle' }
  | { kind: 'placing' }
  | { kind: 'writing'; pin: PinDraft }
  | { kind: 'viewing'; n: number };

export type PinEvent =
  | { type: 'place'; on?: boolean } // C, or the drawer's Pin a comment / Cancel; no `on` toggles
  | { type: 'escape' }
  | { type: 'drop'; draft: PinDraft } // a tap on the picture while placing
  | { type: 'open'; pin: PinDraft } // a saved pin opened for editing
  | { type: 'select'; n: number | null } // a marker or a row picked
  | { type: 'done' } // Done on the note
  | { type: 'remove' } // Remove on the note
  | { type: 'lock' }
  | { type: 'results' }
  | { type: 'viewer-close' }
  | { type: 'card' }; // the top card changed

export const IDLE: PinMode = { kind: 'idle' };

export function pinMode(mode: PinMode, e: PinEvent): PinMode {
  switch (e.type) {
    case 'place': {
      // An open note keeps its words: C and the drawer button do nothing until Done.
      if (mode.kind === 'writing') return mode;
      const on = e.on ?? mode.kind !== 'placing';
      return on ? { kind: 'placing' } : mode.kind === 'placing' ? IDLE : mode;
    }
    case 'escape':
      return mode.kind === 'placing' || mode.kind === 'viewing' ? IDLE : mode;
    case 'drop':
      return mode.kind === 'placing' ? { kind: 'writing', pin: e.draft } : mode;
    case 'open':
      // Another pin's note does not replace words being written.
      return mode.kind === 'writing' ? mode : { kind: 'writing', pin: e.pin };
    case 'select':
      if (mode.kind === 'placing' || mode.kind === 'writing') return mode;
      return e.n === null ? IDLE : { kind: 'viewing', n: e.n };
    case 'done':
      return mode.kind === 'writing' && mode.pin.saved ? { kind: 'viewing', n: mode.pin.n } : mode.kind === 'writing' ? IDLE : mode;
    case 'remove':
      return mode.kind === 'writing' ? IDLE : mode;
    case 'lock':
    case 'results':
    case 'card':
      return IDLE;
    case 'viewer-close':
      // Keep the draft on the board when the viewer closes. End placement and clear the selected comment.
      return mode.kind === 'writing' ? mode : IDLE;
  }
}

export const placingOf = (m: PinMode): boolean => m.kind === 'placing';
export const noteOf = (m: PinMode): PinDraft | null => (m.kind === 'writing' ? m.pin : null);
export const selectedOf = (m: PinMode): number | null => (m.kind === 'viewing' ? m.n : m.kind === 'writing' && m.pin.saved ? m.pin.n : null);
