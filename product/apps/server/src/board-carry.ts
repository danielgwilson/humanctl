// The board engine's build.py --carry stores each voter's earlier votes and notes in meta.carry, keyed by voter and
// card. Seed all voters at upload time so group totals are correct before anyone opens the board.
// Keep the original timestamp when available and mark the answer as carried without adding a voter log entry. Skip
// any answer that already exists or has a history on this board, including deletions and imports. This prevents a
// later upload from restoring a deleted answer.

import type { DatabaseSync } from 'node:sqlite';

import { votableCards } from '@humanctl/api';
import { Statements, type J } from '@humanctl/db';

import type { Write } from './write.ts';

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** The writes that seed a board's carried answers, for the cards it has and the answers its voters do not hold. */
export function carriedWrites(db: DatabaseSync, ownerId: string, boardId: string, spec: J, now: string): Write[] {
  const carry = obj(obj(spec.meta)?.carry);
  if (!carry) return [];
  const cards = new Map(votableCards(spec).map((c) => [c.id, c]));
  const q = new Statements(db);
  const held = (table: 'votes' | 'board_notes', voter: string, card: string): boolean =>
    q.get(`SELECT 1 FROM ${table} WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?`, ownerId, boardId, voter, card) !== undefined;
  // Scan answer events once. Track votes and notes separately so a previous vote blocks only a carried vote, and a
  // previous note blocks only a carried note.
  const touched = new Set<string>();
  for (const r of q.all(`SELECT type, json_extract(payload, '$.voterId') AS voter, json_extract(payload, '$.cardId') AS card FROM events
      WHERE owner_id = ? AND type IN ('vote.set', 'board_note.set') AND json_extract(payload, '$.boardId') = ?`, ownerId, boardId)) {
    touched.add(`${String(r.type)}\n${String(r.voter)}\n${String(r.card)}`);
  }
  const fresh = (type: 'vote.set' | 'board_note.set', voter: string, card: string): boolean => !touched.has(`${type}\n${voter}\n${card}`);
  const out: Write[] = [];
  for (const [voter, c] of Object.entries(carry)) {
    const body = obj(c);
    if (!voter || !body) continue;
    for (const [cardId, r] of Object.entries(obj(body.votes) ?? {})) {
      const card = cards.get(cardId);
      const d = obj(r);
      const v = text(d?.v);
      if (!card || !d || !v || held('votes', voter, cardId) || !fresh('vote.set', voter, cardId)) continue;
      out.push({
        type: 'vote.set',
        idempotencyKey: `carry:vote:${boardId}:${voter}:${cardId}`,
        payload: {
          boardId, voterId: voter, cardId, op: 'set',
          data: { v, prev: '', t: text(d.t) ?? now, ...(card.n !== null ? { n: card.n } : {}), sitting: typeof d.sitting === 'number' && Number.isInteger(d.sitting) ? d.sitting : card.sitting, src: 'carried' },
        },
      });
    }
    for (const [cardId, r] of Object.entries(obj(body.notes) ?? {})) {
      const d = obj(r);
      const note = text(d?.text);
      if (!cards.has(cardId) || !d || !note?.trim() || held('board_notes', voter, cardId) || !fresh('board_note.set', voter, cardId)) continue;
      out.push({
        type: 'board_note.set',
        idempotencyKey: `carry:note:${boardId}:${voter}:${cardId}`,
        payload: { boardId, voterId: voter, cardId, op: 'set', data: { text: note, t: text(d.t) ?? now, src: 'carried' } },
      });
    }
  }
  return out;
}
