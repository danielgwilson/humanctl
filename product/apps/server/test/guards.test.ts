// The main listener requires --trust-network beyond loopback, rejects unknown hosts with 421 and redirects page
// loads under another allowed name to --canonical-host with 308. The token listener has separate rules.

import path from 'node:path';

import { install, openDataFolder } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { configFrom } from '../src/config.ts';
import { hostAllowed, hostnameOf } from '../src/middleware.ts';
import { startServer } from '../src/start.ts';
import { OWNER, tempDir, testApp } from './helpers.ts';

describe('the Host guard', () => {
  it('applies the host allowlist', () => {
    expect(hostnameOf('feed.example.test:443')).toBe('feed.example.test');
    expect(hostnameOf('[::1]:4747')).toBe('::1');
    for (const h of ['127.0.0.1:4747', 'localhost', '[::1]:80', '100.64.0.42:4748']) expect(hostAllowed(h, []), h).toBe(true);
    expect(hostAllowed('studio.example.t' + 's.net', [])).toBe(false);
    expect(hostAllowed('evil.example', [])).toBe(false);
    expect(hostAllowed('feed.example.test', ['feed.example.test'])).toBe(true);
    expect(hostAllowed(undefined, [])).toBe(false);
  });

  it('answers 421 to a name it does not know, and sends the old name\'s page loads to the canonical one', async () => {
    const t = testApp();
    t.deps.cfg.allowHosts = ['old.example.test', 'feed.example.test'];
    t.deps.cfg.canonicalHost = 'feed.example.test';
    const app = createApp(t.deps);
    const at = (host: string, p: string, headers: Record<string, string> = {}) => app.request(`http://${host}${p}`, { headers: { host, ...headers } });
    expect((await at('evil.example', '/healthz')).status).toBe(421);
    const moved = await at('old.example.test', '/taste/b1?x=1', t.asUser());
    expect(moved.status).toBe(308);
    expect(moved.headers.get('location')).toBe('https://feed.example.test/taste/b1?x=1');
    expect((await at('old.example.test', '/api/feed', t.asUser())).status).toBe(200);
    expect((await at('feed.example.test', '/api/feed', t.asUser())).status).toBe(200);
    expect((await at('127.0.0.1:4747', '/api/feed', t.asUser())).status).toBe(200);
    // The token listener has no Host guard.
    const token = await t.issue('mac');
    expect((await createApp(t.deps, { listener: 'token' }).request('http://evil.example/api/me', { headers: { host: 'evil.example', ...t.asToken(token) } })).status).toBe(200);
  });

  it('reads --allow-host, --canonical-host and --trust-network', () => {
    const cfg = configFrom({ port: '0', 'allow-host': ['Old.example.test'], 'canonical-host': 'feed.example.test', 'trust-network': true }, {});
    expect(cfg).toMatchObject({ allowHosts: ['old.example.test', 'feed.example.test'], canonicalHost: 'feed.example.test', trustNetwork: true });
    expect(() => configFrom({ port: '0', 'allow-host': 'a b' }, {})).toThrow(/is not a host name/);
  });
});

describe('binding beyond loopback', () => {
  it('needs --trust-network for the main listener', async () => {
    const dir = tempDir('bind');
    const folder = openDataFolder(path.join(dir, 'data'));
    install(folder.db, OWNER);
    folder.db.close();
    await expect(startServer(configFrom({ data: path.join(dir, 'data'), host: '0.0.0.0', port: '0' }, {}))).rejects.toThrow(/pass --trust-network/);
  });
});
