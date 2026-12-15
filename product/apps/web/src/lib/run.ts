import { storageKey } from '@humanctl/board/storage';
// Remember a run across boards on this device under hub:run.
//   played   boards that had a turn, oldest first (the server rotates on it)
//   skip     cards passed over, by board: they wait until all else is dealt
//   cur      the stint in hand, so Up next on the Taste tab resumes it
//   answered cards answered in this run
//   hidden   include hidden boards only if Hidden was on at the start of the run
// It is dropped after six hours with no card answered: a run opened the next morning starts its turn order over.
// Votes never pass through it.

import type { RunPlan } from '@humanctl/board/run';

import { call, type Result } from './api';

const KEY = storageKey('hub:run');
const IDLE_MS = 6 * 3600e3;

export interface RunMem { t: number; played: string[]; skip: Record<string, string[]>; cur: { boardId: string; cards: string[] } | null; answered: number; hidden?: boolean }

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export function runLoad(now = Date.now()): RunMem {
  let m: Record<string, unknown> | null;
  try { m = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null; } catch { m = null; }
  if (!m || typeof m !== 'object' || !(typeof m.t === 'number' && now - m.t < IDLE_MS)) return { t: now, played: [], skip: {}, cur: null, answered: 0 };
  const skip: Record<string, string[]> = {};
  // Bound the plan request size even for a long session.
  if (m.skip && typeof m.skip === 'object') for (const [k, v] of Object.entries(m.skip as Record<string, unknown>).slice(0, 200)) { const l = ids(v).slice(-500); if (l.length) skip[k] = l; }
  // Accept both the legacy deck key and boardId.
  const cur = m.cur && typeof m.cur === 'object' ? m.cur as Record<string, unknown> : null;
  const curId = cur ? (typeof cur.boardId === 'string' ? cur.boardId : typeof cur.deck === 'string' ? cur.deck : null) : null;
  return {
    t: m.t, played: ids(m.played).slice(-200), skip,
    cur: cur && curId ? { boardId: curId, cards: ids(cur.cards).slice(-200) } : null,
    answered: typeof m.answered === 'number' && m.answered > 0 ? Math.floor(m.answered) : 0,
    ...(m.hidden === true ? { hidden: true } : {}),
  };
}

/** `touch` restarts the six hours: a card was answered. */
export function runSave(m: RunMem, touch = false): void {
  if (touch) m.t = Date.now();
  try { window.localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage off: the run still plays, it only forgets its turns */ }
}

export interface RunAsk { played?: string[]; skip?: Record<string, string[]>; resume?: { boardId: string; cards: string[] } | null; after?: string; limit?: number }
export interface RunReply { run: RunPlan; after: { boardId: string; title: string; waiting: number } | null }

/** POST /api/taste-run with what this device remembers. `hidden`: deal hidden boards too, asked with ?hidden=1 (so
 *  the Hidden lock's gate stands in front of it, as for every such ask). */
export const askRun = (body: RunAsk, hidden = false): Promise<Result<RunReply>> => call<RunReply>('POST', `/api/taste-run${hidden ? '?hidden=1' : ''}`, body);
