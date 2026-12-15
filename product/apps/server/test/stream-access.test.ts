// Re-check access to live data after permissions change while a socket is open.
import { readSse } from '@humanctl/api';
import { describe, expect, it } from 'vitest';

import { DOC, ONE_CARD_BOARD, testApp } from './helpers.ts';

describe('access changes on active streams', () => {
  for (const change of ['revoke', 'reduce', 'disable'] as const) {
    it(`stops the feed and all response waits on ${change} before the next private event`, async () => {
      const t = testApp();
      const token = await t.issue('mac');
      const agent = t.asToken(token);
      const { tokenId } = await (await t.req('GET', '/api/me', agent)).json() as { tokenId: string };
      const base = '/api/posts/mac/w/test';
      await t.req('PUT', base, agent, { document: DOC });
      await t.req('PUT', '/api/boards/b1', agent, { spec: ONE_CARD_BOARD });
      const ac = new AbortController();
      const paths = ['/api/stream', base + '/answer/stream', base + '/replies/stream', '/api/boards/b1/votes/stream?card=c1'];
      const streams = [];
      try {
        for (const path of paths) {
          const res = await t.app.request(path, { headers: agent, signal: ac.signal });
          expect(res.status, path).toBe(200);
          const events = readSse(res.body!);
          expect((await events.next()).value?.event).toBe(path === '/api/stream' ? 'hello' : 'ready');
          streams.push(events);
        }
        if (change === 'disable') {
          t.folder.db.prepare('UPDATE users SET disabled_at = ? WHERE user_id = ?').run(new Date().toISOString(), t.owner.userId);
          t.deps.bus.committed(1, t.owner.userId);
          expect((await t.req('GET', '/api/me', agent)).status).toBe(403);
        } else {
          const path = `/api/tokens/${tokenId}`;
          const r = change === 'revoke' ? await t.req('DELETE', path, t.asUser()) : await t.req('PATCH', path, t.asUser(), { scopes: ['post'] });
          expect(r.status).toBe(200);
          await t.req('POST', base + '/answer', t.asUser(), { choiceId: 'yes', note: 'Use the afternoon' });
          await t.req('POST', base + '/replies', t.asUser(), { text: 'In room B' });
          await t.req('PUT', '/api/boards/b1/votes/c1', t.asUser(), { v: 'agree' });
        }
        for (const [i, events] of streams.entries()) {
          expect((await events.next()).done, paths[i]).toBe(true);
        }
        for (const path of paths) {
          const res = await t.app.request(path, { headers: agent, signal: ac.signal });
          expect(res.status, path).toBe(change === 'revoke' ? 401 : 403);
        }
      } finally { ac.abort(); }
    });
  }
});
