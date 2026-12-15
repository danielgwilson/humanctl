// When a passkey exists, the owner's browser needs a live unlock token for GET /api/hidden, requests with ?hidden=1
// under /api and actions that make content visible (routes/hidden.ts). Return 401 with the locked flag otherwise.
// New API routes are covered by default.
// OPEN lists exceptions. Board votes, notes, pins, talk recordings, opened marks and voice replies can be sent after
// the page releases the token. Allow these writes so delayed saves survive a switch out of Hidden.
// Images, audio and frames cannot attach the unlock header to their requests. Allow GET and HEAD for these resources
// while keeping each route's visibility check. The lock's own routes must remain reachable to unlock it. Live
// streams and actions that hide content do not request ?hidden=1.

import type { Context, MiddlewareHandler } from 'hono';

import type { AppEnv, Deps } from '../context.ts';
import { fromBrowser, lockOf, UNLOCK_HEADER } from './hidden-lock.ts';

export const LOCKED = { ok: false as const, locked: true as const, error: 'hidden things are locked on this server' };

/** The lock is on, this is a person's browser, and it holds no live unlock token. */
export function lockedFor(c: Context<AppEnv>, deps: Deps): boolean {
  if (c.get('actor').kind !== 'user') return false;
  const lock = lockOf(deps.folder.dir);
  return lock.isOn() && fromBrowser((h) => c.req.header(h)) && !lock.tokenOk(c.req.header(UNLOCK_HEADER));
}

const OPEN: Array<{ methods: string[]; path: RegExp }> = [
  { methods: ['PUT'], path: /^\/api\/boards\/[^/]+\/(votes|notes|pins)\/[^/]+$/ },
  { methods: ['POST'], path: /^\/api\/boards\/[^/]+\/(talk|opened)$/ },
  { methods: ['POST'], path: /^\/api\/posts\/[^/]+\/[^/]+\/[^/]+\/voice$/ },
  { methods: ['GET', 'HEAD'], path: /^\/api\/(files\/.+|boards\/[^/]+\/files\/.+|boards\/[^/]+\/cards\/[^/]+\/html|voice\/[^/]+)$/ },
  { methods: ['GET', 'POST'], path: /^\/api\/hidden\/lock(\/[a-z]+)?$/ },
];
const open = (method: string, path: string): boolean => OPEN.some((o) => o.methods.includes(method) && o.path.test(path));

export function hiddenLockGate(deps: Deps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const path = c.req.path;
    const asks = (c.req.query('hidden') === '1' && path.startsWith('/api/') && !open(c.req.method, path)) || (c.req.method === 'GET' && path === '/api/hidden');
    if (asks && lockedFor(c, deps)) return c.json(LOCKED, 401);
    await next();
  };
}
