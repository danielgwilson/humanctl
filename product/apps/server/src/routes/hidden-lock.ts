// Only a person can manage the Hidden lock through these routes.
//   GET  /api/hidden/lock          is it on, can this address use it, and a fresh challenge
//   POST /api/hidden/lock/setup    add a passkey (a create() answer); while the lock is on, only with a live token
//   POST /api/hidden/lock/unlock   a get() answer for an unlock token
//   POST /api/hidden/lock/off      a get() answer; the lock goes off and every passkey with it
//   POST /api/hidden/lock/release  the page is done showing hidden things; its token ends
// Board screens share the page's lock and use ?hidden=1 without a separate board pass.

import { routes, type LockInfo } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';

import type { AppEnv, Deps } from '../context.ts';
import { LOCKED } from '../lock/gate.ts';
import { lockOf, lockRpId, UNLOCK_HEADER } from '../lock/hidden-lock.ts';

const personOnly = { ok: false as const, error: 'only a person sets up and passes the Hidden lock' };

export function lockInfo(c: Context<AppEnv>, deps: Deps): LockInfo {
  const lock = lockOf(deps.folder.dir);
  const rpId = lockRpId(c.req.header('host'));
  const s = lock.status(rpId);
  const maySetup = Boolean(rpId) && (!s.on || lock.tokenOk(c.req.header(UNLOCK_HEADER)));
  return {
    on: s.on, here: s.here, total: s.total, can: Boolean(rpId), rpId, allow: s.ids, devices: s.devices,
    challenge: s.on && s.here ? lock.challenge('unlock', rpId) : '',
    setup: maySetup ? lock.challenge('setup', rpId) : '',
  };
}

export function hiddenLockRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const lock = (): ReturnType<typeof lockOf> => lockOf(deps.folder.dir);
  const rpOf = (c: Context<AppEnv>): string => lockRpId(c.req.header('host'));

  app.openapi(routes.hiddenLock, (c) => {
    if (c.get('actor').kind !== 'user') return c.json(personOnly, 403);
    return c.json({ ok: true as const, lock: lockInfo(c, deps) }, 200);
  });

  app.openapi(routes.hiddenLockSetup, (c) => {
    if (c.get('actor').kind !== 'user') return c.json(personOnly, 403);
    const l = lock();
    if (l.isOn() && !l.tokenOk(c.req.header(UNLOCK_HEADER))) return c.json(LOCKED, 401);
    const r = l.register(rpOf(c), c.req.valid('json'));
    if (!r.ok) return c.json({ ok: false as const, error: r.error }, r.status);
    l.release(c.req.header(UNLOCK_HEADER));
    return c.json({ ok: true as const, pass: r.token, label: r.label, lock: lockInfo(c, deps) }, 200);
  });

  app.openapi(routes.hiddenLockUnlock, (c) => {
    if (c.get('actor').kind !== 'user') return c.json(personOnly, 403);
    const r = lock().unlock(rpOf(c), c.req.valid('json'));
    if (!r.ok) return c.json({ ok: false as const, error: r.error }, r.status);
    return c.json({ ok: true as const, pass: r.token }, 200);
  });

  app.openapi(routes.hiddenLockOff, (c) => {
    if (c.get('actor').kind !== 'user') return c.json(personOnly, 403);
    const l = lock();
    const r = l.unlock(rpOf(c), c.req.valid('json'));
    if (!r.ok) return c.json({ ok: false as const, error: r.error }, r.status);
    l.off();
    return c.json({ ok: true as const, lock: lockInfo(c, deps) }, 200);
  });

  app.openapi(routes.hiddenLockRelease, (c) => {
    if (c.get('actor').kind !== 'user') return c.json(personOnly, 403);
    lock().release(c.req.header(UNLOCK_HEADER));
    return c.json({ ok: true as const }, 200);
  });
}
