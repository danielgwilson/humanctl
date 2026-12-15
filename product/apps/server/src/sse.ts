// Waits over server-sent events. A wait re-reads the database when the
// bus says something was committed, sends what is new, and ends when its
// condition holds. The first event is `ready`. No timer polls: an answer reaches the agent as soon as it
// is committed. A comment line every 15 s keeps proxies from closing the line.

import { parseJson, Statements } from '@humanctl/db';
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';

import { hasSession } from './auth/device.ts';
import type { AppEnv, Deps } from './context.ts';

export interface WaitItem { event: string; id: string; data: unknown }
export interface WaitState { items: WaitItem[]; done: boolean }

export const PING_MS = 15_000;

/** A connection can outlive the authority that opened it. Check the current
 * credential just before delivering data, including replay after a slow write.
 * Close on any scope change. A reconnect must pass the route's policy again.
 * The heartbeat also retires idle sockets after changes made out of process. */
export function streamAccess(c: Context<AppEnv>, deps: Deps): () => boolean {
  const actor = c.get('actor');
  const q = new Statements(deps.folder.db);
  if (actor.kind === 'user') {
    const local = deps.cfg.localSession;
    return () => !!q.get('SELECT 1 FROM users WHERE user_id = ? AND disabled_at IS NULL', actor.userId)
      && (!local || hasSession(local, (name) => c.req.header(name)));
  }
  return () => {
    const row = q.get(`SELECT t.scopes FROM agent_tokens t JOIN users u ON u.user_id = t.owner_id
      WHERE t.owner_id = ? AND t.token_id = ? AND t.host = ? AND t.revoked_at IS NULL AND u.disabled_at IS NULL`,
    actor.ownerId, actor.tokenId, actor.host);
    if (!row) return false;
    const scopes = parseJson<string[]>(row.scopes, []);
    return scopes.length === actor.scopes.length && actor.scopes.every((scope) => scopes.includes(scope));
  };
}

/**
 * Limit pending waits per listener to conserve file descriptors (config.ts maxWaits). Excess requests get 503, as
 * with live streams. There is no per-caller limit.
 */
export function waitStream(c: Context<AppEnv>, deps: Deps, collect: () => WaitState): Response {
  const waits = c.get('waits');
  if (waits && waits.open >= waits.max) return c.json({ ok: false as const, error: `this listener holds at most ${waits.max} open waits; try again shortly` }, 503);
  if (waits) waits.open += 1;
  c.header('Cache-Control', 'no-cache, no-transform');
  c.header('X-Accel-Buffering', 'no');
  return streamSSE(c, async (stream) => {
    const allowed = streamAccess(c, deps);
    const sent = new Set<string>();
    let dirty = true;
    let closed = false;
    let wake: (() => void) | null = null;
    const poke = (): void => { dirty = true; wake?.(); };
    const off = deps.bus.onCommitted(poke);
    stream.onAbort(() => { closed = true; wake?.(); });
    const ping = setInterval(() => {
      if (!allowed()) { closed = true; wake?.(); return; }
      void stream.write(': ping\n\n');
    }, PING_MS);
    try {
      // Says the line is open, so a client can tell "waiting" from "still connecting".
      await stream.writeSSE({ event: 'ready', data: '{}' });
      while (!closed) {
        if (!dirty) await new Promise<void>((res) => { wake = res; });
        wake = null;
        if (closed || !allowed()) break;
        dirty = false;
        const st = collect();
        for (const it of st.items) {
          if (sent.has(it.id)) continue;
          if (closed || !allowed()) return;
          sent.add(it.id);
          await stream.writeSSE({ event: it.event, id: it.id, data: JSON.stringify(it.data) });
        }
        if (st.done) { await stream.writeSSE({ event: 'done', data: '{}' }); break; }
      }
    } finally {
      clearInterval(ping);
      off();
      if (waits) waits.open -= 1;
    }
  });
}
