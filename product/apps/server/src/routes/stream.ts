// Each live stream begins with `hello` and the latest sequence number. Send permitted changes with the event
// sequence as the id and the change details from reads/changes.ts. Only visible items reach the owner. Tokens see
// only their host's changes. Never deliver another owner's events.
// On reconnect, replay up to REPLAY_MAX changes after Last-Event-ID or ?since=. If more were missed, set resumed to
// false in `hello` so the client refreshes. A comment every 15 seconds keeps proxies from closing an idle
// connection.

import { routes } from '@humanctl/api';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { streamSSE } from 'hono/streaming';

import { can } from '../auth/policy.ts';
import { StreamCount, type AppEnv, type Deps } from '../context.ts';
import { changesAfter, topSeq } from '../reads/changes.ts';
import { PING_MS, streamAccess } from '../sse.ts';

/** Maximum changes to replay on reconnect. */
export const REPLAY_MAX = 256;

/** Each app (one per listener) counts its own streams. */
export function streamRoutes(app: OpenAPIHono<AppEnv>, deps: Deps, streams: StreamCount = new StreamCount(deps.cfg.maxStreams)): void {
  const db = deps.folder.db;
  app.openapi(routes.stream, (c) => {
    const a = c.get('actor');
    const d = can(a, 'feed.read');
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (streams.open >= streams.max) return c.json({ ok: false as const, error: `this listener holds at most ${streams.max} live streams` }, 503);
    streams.open += 1;
    const given = c.req.header('last-event-id') ?? c.req.valid('query').since;
    const from = given && /^\d+$/.test(given) ? Number(given) : null;
    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      const allowed = streamAccess(c, deps);
      let closed = false;
      let dirty = false;
      let wake: (() => void) | null = null;
      const off = deps.bus.onCommitted((_seq, ownerId) => {
        if (ownerId !== a.ownerId) return;
        dirty = true;
        wake?.();
      });
      stream.onAbort(() => { closed = true; wake?.(); });
      const ping = setInterval(() => {
        if (!allowed()) { closed = true; wake?.(); return; }
        void stream.write(': ping\n\n');
      }, PING_MS);
      try {
        let last = topSeq(db, a.ownerId);
        let replay: ReturnType<typeof changesAfter> = [];
        let resumed = false;
        if (from !== null && from <= last) {
          replay = changesAfter(db, a, from, REPLAY_MAX, { uptoSeq: last });
          resumed = replay.length <= REPLAY_MAX;
          if (!resumed) replay = [];
        }
        await stream.write('retry: 5000\n\n');
        if (closed || !allowed()) return;
        await stream.writeSSE({ event: 'hello', id: String(last), data: JSON.stringify({ cursor: String(last), resumed }) });
        const send = async (changes: typeof replay): Promise<boolean> => {
          for (const ch of changes) {
            if (closed || !allowed()) return false;
            await stream.writeSSE({ event: 'change', id: String(ch.seq), data: JSON.stringify(ch) });
          }
          return true;
        };
        if (!await send(replay)) return;
        while (!closed) {
          if (!dirty) await new Promise<void>((res) => { wake = res; });
          wake = null;
          if (closed || !allowed()) break;
          dirty = false;
          const top = topSeq(db, a.ownerId);
          if (top <= last) continue;
          if (!await send(changesAfter(db, a, last, Number.MAX_SAFE_INTEGER, { uptoSeq: top }))) break;
          last = top;
        }
      } finally {
        clearInterval(ping);
        off();
        streams.open -= 1;
      }
    });
  });
}
