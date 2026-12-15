// The projector and API route both call decideHidden so replay and live requests enforce the same visibility rules.

export type HiddenActor = 'agent' | 'person' | null;
/** A null mark means there is no row. A null `setBy` means the source is unknown, so treat it as a user choice. */
export type HiddenMark = { hidden: boolean; setBy: HiddenActor } | null;
export type HiddenDecision = {
  /** write: insert or update the row; delete: take off the agent's own row; none: leave the table as it is. */
  effect: 'write' | 'delete' | 'none';
  /** The user’s visibility choice that prevents this agent action. */
  refusal: 'his-hide' | 'his-show' | null;
};

/** True when the user set the mark or its source is unknown. */
export const hisMark = (m: HiddenMark): boolean => !!m && m.setBy !== 'agent';

export function decideHidden(mark: HiddenMark, by: HiddenActor, hidden: boolean): HiddenDecision {
  if (by !== 'agent') return { effect: 'write', refusal: null };
  if (!hidden) {
    // An agent can remove its own hide. Writing an explicit show would override the user’s rule.
    if (!mark) return { effect: 'none', refusal: null };
    if (!hisMark(mark)) return { effect: 'delete', refusal: null };
    return { effect: 'none', refusal: mark.hidden ? 'his-hide' : null };
  }
  // An agent cannot hide an item the user chose to show. Repeating a user’s hide preserves `set_by`.
  if (mark && hisMark(mark) && !mark.hidden) return { effect: 'none', refusal: 'his-show' };
  return { effect: 'write', refusal: null };
}
