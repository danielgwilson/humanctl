// How a wait on a post or an ask ends. `humanctl wait --post` and `humanctl ask get --wait` print one of these as one
// JSON line, and exit with the code apps/cli/src/io.ts maps from `kind`. `ok` is true only for `answered`, and
// `status` is never set to a value that contradicts `ok`.

/** Every way a wait ends. A board wait also prints `kind: 'vote'` lines (VoteLine) before it ends. */
export const WAIT_KINDS = ['answered', 'closed', 'timeout', 'hidden'] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];

/** Keys the outcomes share. `post` is set by `wait`, `askId` by `ask get`; both name the same item. */
interface OutcomeBase {
  post?: string;
  askId?: string;
  waitedSeconds?: number;
}

export interface AnsweredOutcome extends OutcomeBase {
  kind: 'answered';
  ok: true;
  status: 'answered';
  /** The chosen option, null for a note alone. */
  choice: string | null;
  /** The chosen option, '__note__' for a note alone. Both keys are always present. */
  choiceId: string;
  note: string | null;
  voter: string;
  at: string;
  /** `ask get` only: the ask object (its status is 'answered') and the answer object, as before. */
  ask?: Record<string, unknown>;
  answer?: Record<string, unknown>;
}

export interface ClosedOutcome extends OutcomeBase {
  kind: 'closed';
  ok: false;
  /** `ask get` prints true and `wait` the close object, as each did before; both are truthy. */
  closed: true | { status: string; proceededWith: string | null; note: string | null; at: string };
  /** The close status: withdrawn, expired or deleted. */
  status: string;
}

export interface TimeoutOutcome extends OutcomeBase {
  kind: 'timeout';
  ok: false;
  timedOut: true;
  seconds: number;
}

export interface HiddenOutcome extends OutcomeBase {
  kind: 'hidden';
  ok: false;
  hidden: true;
  error: string;
}

export type WaitOutcome = AnsweredOutcome | ClosedOutcome | TimeoutOutcome | HiddenOutcome;

/** One vote heard by `humanctl wait --board`. Not an ending: the wait goes on or exits 0 when the board is done. */
export interface VoteLine {
  kind: 'vote';
  board: string;
  card: string;
  vote: string;
  n: number | null;
  voter: string;
  at: string;
}

export function assertNever(x: never): never {
  throw new Error(`unhandled wait outcome ${JSON.stringify(x)}`);
}
