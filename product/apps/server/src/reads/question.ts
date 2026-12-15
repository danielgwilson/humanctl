import { createHash } from 'node:crypto';
import type { Row } from '@humanctl/db';

// The sequence distinguishes two identical puts even at the same time. It
// also advances on settlement. Replies, read marks and reactions live apart.
export function questionVersion(r: Row): string {
  return createHash('sha256').update(JSON.stringify([
    r.item_key, r.last_seq, r.updated_at, r.title, r.summary, r.body, r.blocks,
    r.prompt, r.options, r.reason, r.artifact_ids, r.agent,
  ])).digest('hex');
}
