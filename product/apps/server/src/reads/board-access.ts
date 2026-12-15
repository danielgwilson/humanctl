// Apply the same visibility rules to board lists, individual boards, scores, card documents, files and votes.
//
// A person must request ?hidden=1 to see a hidden board. A token can read individual hidden boards on its own host,
// as enforced by can(). Both callers need ?hidden=1 to include hidden boards in lists. Other item lists ignore that
// parameter for tokens (reads/hidden-list.ts).

import type { Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import type { Actor } from '../context.ts';
import { isHiddenBoard } from './boards.ts';

type Query = { hidden?: '0' | '1' | undefined };

/** Whether hidden boards reach this caller: on a read of one board, or in the list. */
export function seesHiddenBoards(a: Actor, q: Query, use: 'read' | 'list'): boolean {
  if (a.kind === 'user') return q.hidden === '1';
  return use === 'read' || q.hidden === '1';
}

export const HIDDEN_BOARD = { ok: false as const, error: 'this board is hidden', hidden: true as const };

/** The refusal of a read of a board hidden from this caller, else null. */
export function hiddenBoardRefusal(db: DatabaseSync, a: Actor, row: Row, q: Query): typeof HIDDEN_BOARD | null {
  return !seesHiddenBoards(a, q, 'read') && isHiddenBoard(db, a.ownerId, row) ? HIDDEN_BOARD : null;
}

/** ?hidden= as a route without a query schema reads it. */
export const hiddenQuery = (v: string | undefined): Query => (v === '1' ? { hidden: '1' } : {});
