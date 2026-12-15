// Permissions depend on the actor and the resource's host. The server stores scopes on each token row.
// test/policy.test.ts covers every combination of actor kind and action.

import type { Actor } from '../context.ts';

export const ACTIONS = ['post.put', 'board.put', 'post.read', 'board.read', 'answers.read', 'feed.read', 'post.answer', 'post.seen', 'post.reply', 'reaction.set', 'mark.set', 'post.close', 'inbox.read', 'vote.set', 'note.set', 'token.manage', 'link.approve', 'item.state', 'board.cover', 'board.meta', 'analytics', 'digest.put', 'machine.set', 'machines.read', 'hide.set', 'hidden.read'] as const;
export type Action = typeof ACTIONS[number];

export type Decision = { ok: true } | { ok: false; status: 403; error: string };

/** The scope a token needs for an action; null when no token may do it. */
export const SCOPE_FOR: Record<Action, string | null> = {
  'post.put': 'post',
  'board.put': 'board.put',
  'post.read': 'answers.read',
  'board.read': 'answers.read',
  'answers.read': 'answers.read',
  'feed.read': 'feed.read',
  'post.answer': null,
  'post.seen': null,
  'post.reply': 'post', // an agent replies in its own items' threads
  'post.close': 'post', // an agent withdraws its own question
  'inbox.read': 'answers.read',
  'reaction.set': null,
  'mark.set': 'post', // agents can save, pin and snooze items from their own host
  'vote.set': null,
  'note.set': null,
  'token.manage': null,
  'link.approve': null, // the person alone lets a machine in (humanctl login)
  'item.state': null, // only the person can archive, mark as read or choose Not interested
  'board.meta': 'board.put', // agents can archive, tag and assign projects only on their own host's boards
  'board.cover': null, // only the person can choose a board cover
  'analytics': null,
  'digest.put': 'post', // a machine's agent pushes its own sessions list
  'machine.set': 'post', // names its own machine
  'machines.read': 'feed.read',
  // An agent can hide, show and list hidden content only for its own host.
  'hide.set': 'post',
  'hidden.read': 'post',
};

/** Actions only an agent does in this build: a person reads, answers and votes. */
const AGENT_ONLY = new Set<Action>(['post.put', 'board.put', 'digest.put', 'post.close']);

const deny = (error: string): Decision => ({ ok: false, status: 403, error });

/**
 * `host` is the host of the thing acted on (a post's or board's host, the
 * host in the path). A token reaches only its own host; a person reaches any.
 */
export function can(actor: Actor, action: Action, host?: string | null): Decision {
  if (actor.kind === 'user') {
    if (AGENT_ONLY.has(action)) return deny(`${action} is done with an agent token`);
    return { ok: true };
  }
  const scope = SCOPE_FOR[action];
  if (scope === null) return deny(`an agent token cannot ${action.replace('.', ' ')}; the person does that`);
  if (!actor.scopes.includes(scope) && !actor.scopes.includes('legacy:all')) return deny(`this token lacks the scope ${scope}`);
  if (host !== undefined && host !== actor.host) return deny(`this token writes and reads as host ${actor.host}, not ${host ?? 'a board with no host'}`);
  return { ok: true };
}
