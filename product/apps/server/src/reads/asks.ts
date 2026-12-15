// Render imported asks as posts with a title, prompt, pictures, choices, any recorded answer and the closing status.
// These fields come from ask.upsert, ask.answer and ask.close events.

import type { PostView, StoredBlock } from '@humanctl/api';
import { parseJson, waitsOnHim, type Row } from '@humanctl/db';
import type { DatabaseSync } from 'node:sqlite';

import { heldAnswer, machineOf, marksOf, mediaOf, originView, reactionsOf, repliesOf } from './posts.ts';

const s = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

interface AskOption { id: string; label: string; description?: string; recommended?: boolean }

export const askOptions = (r: Row): AskOption[] => parseJson<unknown[]>(r.options, [])
  .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
  .map((o) => ({ id: String(o.id), label: String(o.label ?? o.id), ...(s(o.description) ? { description: String(o.description) } : {}), ...(o.recommended === true ? { recommended: true } : {}) }));

/** An open or blocked ask still needs a response. */
export const askOpen = (r: Row): boolean => waitsOnHim(r);

/**
 * True when a post has replaced an imported ask at the same host, workspace and id. Count just the post in the feed,
 * Needs you and the Hidden summary and list. The post inherits the owner's marks through @humanctl/db askCarry.
 */
export const ASK_SUPERSEDED = `EXISTS (SELECT 1 FROM posts p WHERE p.owner_id = asks.owner_id AND p.item_key = 'post:' || asks.host || '/' || asks.workspace || '/' || asks.ask_id)`;

import { questionVersion } from './question.ts';

export function askView(db: DatabaseSync, r: Row): PostView {
  const owner = String(r.owner_id);
  const key = String(r.item_key);
  const origin = parseJson<Record<string, unknown>>(r.origin, {});
  const ids = parseJson<unknown[]>(r.artifact_ids, []).filter((x): x is string => typeof x === 'string');
  const options = askOptions(r);
  const open = askOpen(r);
  const blocks: StoredBlock[] = [];
  if (ids.length) blocks.push({ type: 'media', artifacts: ids, layout: 'row' });
  // The page shows details.unblocks under Details and below the pictures once the ask is settled. Use the same field
  // as a new ask's choices block.
  if (options.length) {
    // Honor a recommendation only when recommendedBy names the agent. Legacy clients could flag placeholder options
    // as recommended.
    const rec = r.recommended_explicit ? s(r.recommended_id) : null;
    const why = s(r.reason);
    blocks.push({
      type: 'choices', question: String(r.title), options: options.map((o) => ({ id: o.id, label: o.label, ...(o.description ? { description: o.description } : {}) })),
      ...(rec ? { recommended: rec } : {}),
      ...(rec && why?.trim() ? { why } : {}),
    } as StoredBlock);
  }
  return {
    key, kind: 'ask', host: String(r.host), workspace: String(r.workspace), id: String(r.ask_id),
    title: String(r.title), summary: s(r.prompt) ?? s(r.summary), body: null, agent: s(origin.agent), blocks, status: String(r.status),
    questionVersion: questionVersion(r),
    needsYou: open, seenAt: null, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    answer: heldAnswer(db, owner, key),
    closed: r.closed_at ? { status: String(r.close_status ?? 'closed'), proceededWith: s(r.close_proceeded_with), note: s(r.close_note), at: String(r.closed_at) } : null,
    origin: originView(origin),
    ...marksOf(db, r),
    replies: repliesOf(db, owner, key),
    reactions: reactionsOf(db, owner, key),
    supersededAt: null,
    // The page shows what an answer unblocks, why it matters now, what happens if ignored and the reason for the
    // default. Keep escalation separate from status for `ask get`.
    details: { unblocks: s(r.unblocks), whyNow: s(r.why_now), ifIgnored: s(r.if_ignored), reason: s(r.reason), escalation: s(r.escalation) },
    media: mediaOf(db, r, ids),
    machine: machineOf(db, r),
  };
}
