// Start a separate agent listener with serve --ingest-port. It serves the API and /healthz on its own address.
// Protected requests require an agent token and ignore proxy sign-in headers.

import crypto from 'node:crypto';
import path from 'node:path';

import { clientHeader } from '@humanctl/api';
import { install, openDataFolder } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { configFrom } from '../src/config.ts';
import { createLog } from '../src/log.ts';
import { startServer } from '../src/start.ts';
import { DOC, OWNER, tempDir, testApp } from './helpers.ts';

describe('the token listener', () => {
  it('takes agent tokens on the API and nothing else', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const app = createApp(t.deps, { listener: 'token' });
    const asToken = t.asToken(token);
    expect((await app.request('/healthz')).status).toBe(200);
    expect((await app.request('/api/feed', { headers: t.asUser() })).status).toBe(401);
    expect(await (await app.request('/api/feed', { headers: t.asUser() })).json()).toMatchObject({ error: 'an agent token is required on this listener' });
    for (const p of ['/', '/taste', '/openapi.json', '/ph/e/', '/assets/app.js']) expect((await app.request(p, { headers: asToken })).status, p).toBe(404);
    const put = await app.request('/api/posts/mac/w/p1', { method: 'PUT', headers: { ...asToken, 'content-type': 'application/json' }, body: JSON.stringify({ document: DOC }) });
    expect(put.status).toBe(200);
    expect((await app.request('/api/me', { headers: asToken })).status).toBe(200);
    // What a token may not do stays refused here: another host, a person's answer.
    expect((await app.request('/api/posts/other/w/p1', { method: 'PUT', headers: { ...asToken, 'content-type': 'application/json' }, body: JSON.stringify({ document: DOC }) })).status).toBe(403);
    expect((await app.request('/api/posts/mac/w/p1/answer', { method: 'POST', headers: { ...asToken, 'content-type': 'application/json' }, body: JSON.stringify({ choiceId: 'yes' }) })).status).toBe(403);
  });

  it('starts beside the main listener on its own port when serve gets --ingest-port', async () => {
    const dir = tempDir('two');
    const folder = openDataFolder(path.join(dir, 'data'));
    install(folder.db, OWNER);
    folder.db.close();
    const secret = crypto.randomBytes(32).toString('hex');
    const cfg = configFrom({ data: path.join(dir, 'data'), port: '0', 'ingest-port': '0' }, { HUMANCTL_PROXY_SECRET: secret });
    expect(cfg.ingest).toEqual({ host: '127.0.0.1', port: 0 });
    const running = await startServer(cfg, { log: createLog({ out: () => undefined }) });
    try {
      expect(running.ingest).not.toBeNull();
      expect(running.ingest!.port).not.toBe(running.port);
      const person = { 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': OWNER.email, 'x-humanctl-client': 'page', 'content-type': 'application/json' };
      const issued = await fetch(`${running.url}/api/tokens`, { method: 'POST', headers: person, body: JSON.stringify({ host: 'mac' }) });
      const { token } = (await issued.json()) as { token: string };
      const agent = { authorization: `Bearer ${token}`, 'x-humanctl-client': clientHeader() };
      expect((await fetch(`${running.ingest!.url}/api/me`, { headers: agent })).status).toBe(200);
      expect((await fetch(`${running.ingest!.url}/api/me`, { headers: person })).status).toBe(401);
      expect((await fetch(`${running.ingest!.url}/`, { headers: person })).status).toBe(404);
      expect((await fetch(`${running.url}/api/me`, { headers: person })).status).toBe(200);
    } finally {
      await running.close();
    }
  });

  it('reads its flags', () => {
    expect(configFrom({ port: '0' }, {}).ingest).toBeNull();
    expect(configFrom({ port: '0', 'ingest-port': '4748', 'ingest-bind': '100.64.0.1' }, {}).ingest).toEqual({ host: '100.64.0.1', port: 4748 });
    expect(() => configFrom({ port: '0', 'ingest-bind': '100.64.0.1' }, {})).toThrow(/--ingest-bind goes with --ingest-port/);
    expect(() => configFrom({ port: '0', 'ingest-port': 'x' }, {})).toThrow(/--ingest-port x is not a port number/);
  });
});
