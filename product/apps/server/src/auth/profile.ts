import { createHash } from 'node:crypto';
import { getUser } from '@humanctl/db';

import type { Deps } from '../context.ts';

// User IDs intentionally match across installations for the same email.
// Browser drafts and queued votes must belong to this installation too.
export function browserProfile(deps: Deps, owner: string): string {
  const created = getUser(deps.folder.db, owner)?.createdAt;
  if (!created) throw new Error('Missing browser profile');
  return createHash('sha256').update(JSON.stringify([owner, created])).digest('hex').slice(0, 32);
}
