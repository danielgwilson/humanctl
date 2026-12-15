// Check every actor kind against every action in the permission table.

import { describe, expect, it } from 'vitest';

import { ACTIONS, can, type Action } from '../src/auth/policy.ts';
import type { Actor } from '../src/context.ts';

const user: Actor = { kind: 'user', userId: 'u', ownerId: 'u', email: 'o@example.test', name: null, voterId: 'robin', auth: 'proxy' };
const token = (scopes: string[]): Actor => ({ kind: 'token', tokenId: 't', ownerId: 'u', host: 'mac', scopes, auth: 'token' });

// [action, user, token with every scope on its own host, legacy:all on its own host, every scope on another host, no scopes]
const TABLE: [Action, boolean, boolean, boolean, boolean, boolean][] = [
  ['post.put', false, true, true, false, false],
  ['board.put', false, true, true, false, false],
  ['post.read', true, true, true, false, false],
  ['board.read', true, true, true, false, false],
  ['answers.read', true, true, true, false, false],
  ['feed.read', true, true, true, false, false],
  ['post.answer', true, false, false, false, false],
  ['post.seen', true, false, false, false, false],
  ['post.reply', true, true, true, false, false],
  ['post.close', false, true, true, false, false],
  ['inbox.read', true, true, true, false, false],
  ['reaction.set', true, false, false, false, false],
  ['mark.set', true, true, true, false, false],
  ['vote.set', true, false, false, false, false],
  ['note.set', true, false, false, false, false],
  ['token.manage', true, false, false, false, false],
  ['link.approve', true, false, false, false, false],
  ['item.state', true, false, false, false, false],
  ['board.meta', true, true, true, false, false],
  ['board.cover', true, false, false, false, false],
  ['analytics', true, false, false, false, false],
  ['digest.put', false, true, true, false, false],
  ['machine.set', true, true, true, false, false],
  ['machines.read', true, true, true, false, false],
  ['hide.set', true, true, true, false, false],
  ['hidden.read', true, true, true, false, false],
];

describe('the permission table', () => {
  it('covers every action', () => {
    expect(TABLE.map((r) => r[0]).sort()).toEqual([...ACTIONS].sort());
  });

  const all = token(['post', 'board.put', 'answers.read', 'feed.read']);
  it.each(TABLE)('%s', (action, u, full, legacy, other, none) => {
    expect(can(user, action, 'mac').ok).toBe(u);
    expect(can(all, action, 'mac').ok).toBe(full);
    expect(can(token(['legacy:all']), action, 'mac').ok).toBe(legacy);
    expect(can(all, action, 'other-host').ok).toBe(other);
    expect(can(token([]), action, 'mac').ok).toBe(none);
  });

  it('needs the one scope an action names', () => {
    expect(can(token(['post']), 'post.put', 'mac').ok).toBe(true);
    expect(can(token(['post']), 'board.put', 'mac').ok).toBe(false);
    expect(can(token(['answers.read']), 'feed.read').ok).toBe(false);
  });
});
