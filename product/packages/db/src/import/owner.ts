// Board documents identify voters by slug. The store does not identify the owner’s slug directly,
// so prefer the voter on the most boards, then the voter with the most document lines. Resolve ties
// with --owner-voter. A display name such as “Robin Lee” may use “robin” as its slug. Deriving a slug
// from the display name could assign every vote to the wrong voter.

import fs from 'node:fs';
import path from 'node:path';

import { obj, type J } from '../sql.ts';
import { boardDocVoter, boardIds, BOARDS_DIR } from './boards.ts';
import { numberedLines } from './feed.ts';

export interface VoterCount { voter: string; boards: number; lines: number }

/** Document lines and boards per voter, from the store's db.jsonl files. */
export function voterCounts(store: string): VoterCount[] {
  const by = new Map<string, { boards: Set<string>; lines: number }>();
  for (const id of boardIds(store)) {
    let text: string;
    try { text = fs.readFileSync(path.join(store, BOARDS_DIR, id, 'db.jsonl'), 'utf8'); } catch { continue; }
    for (const { raw } of numberedLines(text)) {
      let l: J | undefined;
      try { l = obj(JSON.parse(raw)); } catch { continue; }
      if (!l || typeof l.path !== 'string') continue;
      const voter = boardDocVoter(l.path.split('/'), obj(l.data) ?? {});
      if (!voter) continue;
      const v = by.get(voter) ?? { boards: new Set<string>(), lines: 0 };
      v.boards.add(id);
      v.lines += 1;
      by.set(voter, v);
    }
  }
  return [...by.entries()].map(([voter, v]) => ({ voter, boards: v.boards.size, lines: v.lines }))
    .sort((a, b) => b.boards - a.boards || b.lines - a.lines || a.voter.localeCompare(b.voter));
}

export class OwnerVoterError extends Error {}

/** The owner's voter slug: the one given, else the store's top voter. Null when the store has no board documents. */
export function ownerVoterOf(store: string, given?: string): { voterId: string | null; how: 'given' | 'store' | 'none'; counts: VoterCount[] } {
  const counts = voterCounts(store);
  if (given) {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(given)) throw new OwnerVoterError(`--owner-voter ${given} is not a voter slug (lowercase letters, digits, dashes)`);
    return { voterId: given, how: 'given', counts };
  }
  const [top, next] = counts;
  if (!top) return { voterId: null, how: 'none', counts };
  if (next && next.boards === top.boards && next.lines === top.lines) {
    throw new OwnerVoterError(`cannot tell the owner's voter from the store: ${top.voter} and ${next.voter} are on ${top.boards} boards with ${top.lines} lines each; pass --owner-voter`);
  }
  return { voterId: top.voter, how: 'store', counts };
}
