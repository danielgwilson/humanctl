// A server in-process on a temp data folder, signed in through the proxy
// headers, for route tests. Nothing here touches ~/.humanctl or a live server.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { clientHeader } from '@humanctl/api';
import { install, openDataFolder } from '@humanctl/db';

import { createApp } from '../src/app.ts';
import type { ServerConfig } from '../src/config.ts';
import { Bus, type Deps } from '../src/context.ts';

export const OWNER = { email: 'owner@example.test', name: 'Robin' };

export function tempDir(tag: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `humanctl-${tag}-`));
}

export function testApp(opts: { webDist?: string; maxStreams?: number; maxWaits?: number } = {}) {
  const dir = tempDir('srv');
  const folder = openDataFolder(path.join(dir, 'data'));
  const owner = install(folder.db, OWNER);
  const secret = crypto.randomBytes(32).toString('hex');
  const cfg: ServerConfig = { dataDir: folder.dir, host: '127.0.0.1', port: 0, proxySecret: secret, webDist: opts.webDist ?? path.join(dir, 'no-web'), maxStreams: opts.maxStreams ?? 32, ...(opts.maxWaits !== undefined ? { maxWaits: opts.maxWaits } : {}) };
  const deps: Deps = { folder, cfg, bus: new Bus() };
  const app = createApp(deps);
  const asUser = (extra: Record<string, string> = {}): Record<string, string> => ({ 'x-humanctl-proxy-secret': secret, 'x-humanctl-email': OWNER.email, 'x-humanctl-client': 'page', ...extra });
  const asToken = (token: string, extra: Record<string, string> = {}): Record<string, string> => ({ authorization: `Bearer ${token}`, ...extra, 'x-humanctl-client': clientHeader() });
  const req = (method: string, p: string, headers: Record<string, string>, body?: unknown) =>
    app.request(p, { method, headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const issue = async (host = 'mac', scopes?: string[]): Promise<string> => {
    const r = await req('POST', '/api/tokens', asUser(), { host, ...(scopes ? { scopes } : {}) });
    if (r.status !== 201) throw new Error(`token issue: ${r.status} ${await r.text()}`);
    return ((await r.json()) as { token: string }).token;
  };
  return { app, deps, folder, owner, secret, asUser, asToken, req, issue };
}

export const ONE_CARD_BOARD = { meta: { title: 'One card', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'Ship it' }] }] }] };
export const DOC = { title: 'Search opens in place', blocks: [{ type: 'text', text: 'Tapping a result opens it in the feed.' }, { type: 'choices', question: 'Merge it?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }] };
