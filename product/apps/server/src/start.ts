// Starting and stopping the server process.

import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { serve } from '@hono/node-server';
import { DB_FILE, openDataFolder, refuseLiveStore } from '@humanctl/db';

import { SERVER_NAME } from '@humanctl/api';

import { createApp } from './app.ts';
import type { ServerConfig } from './config.ts';
import { Bus, type Deps } from './context.ts';
import { createLog, type Log } from './log.ts';
import { isLoopbackAddress } from './middleware.ts';

export interface Running { url: string; port: number; deps: Deps; log: Log; close: () => Promise<void>; ingest: { url: string; port: number } | null }

const urlOf = (host: string, port: number): string => `http://${host.includes(':') ? `[${host}]` : host}:${port}`;

async function listen(fetchFn: (req: Request) => Response | Promise<Response>, host: string, port: number): Promise<ReturnType<typeof serve>> {
  return new Promise<ReturnType<typeof serve>>((resolve, reject) => {
    const s = serve({ fetch: fetchFn, port, hostname: host }, () => resolve(s));
    s.once('error', reject);
  });
}

function closeOne(server: ReturnType<typeof serve>): Promise<void> {
  return new Promise<void>((resolve) => {
    server.close(() => resolve());
    (server as unknown as { closeAllConnections?: () => void }).closeAllConnections?.();
  });
}

export class NoOwnerError extends Error {}
export class TrustNetworkError extends Error {}

export async function startServer(cfg: ServerConfig, opts: { log?: Log } = {}): Promise<Running> {
  // The main listener serves the page and trusts the configured sign-in proxy. Binding beyond loopback requires
  // explicit consent. The agent listener has its own token check.
  if (!isLoopbackAddress(cfg.host) && !cfg.trustNetwork) {
    throw new TrustNetworkError(`listening on ${cfg.host} lets every device on that network reach the page; pass --trust-network to acknowledge, or keep 127.0.0.1`);
  }
  refuseLiveStore(cfg.dataDir, 'data folder');
  // serve never makes a data folder: a typo in --data must not start an empty server.
  if (!fs.existsSync(path.join(cfg.dataDir, DB_FILE))) throw new NoOwnerError(`no data folder at ${cfg.dataDir} yet: run ${SERVER_NAME} init --owner-email <email> --owner-name <name>`);
  const folder = openDataFolder(cfg.dataDir);
  const owners = Number(folder.db.prepare('SELECT COUNT(*) AS n FROM users').get()?.n);
  if (!owners) { folder.db.close(); throw new NoOwnerError(`no owner in ${cfg.dataDir} yet: run ${SERVER_NAME} init --owner-email <email> --owner-name <name>`); }
  const log = opts.log ?? createLog();
  const deps: Deps = { folder, cfg, bus: new Bus(), log };
  const app = createApp(deps);
  const server = await listen(app.fetch, cfg.host, cfg.port);
  const port = (server.address() as AddressInfo).port;
  let second: ReturnType<typeof serve> | null = null;
  if (cfg.ingest) {
    try {
      second = await listen(createApp(deps, { listener: 'token' }).fetch, cfg.ingest.host, cfg.ingest.port);
    } catch (e) {
      await closeOne(server);
      folder.db.close();
      throw e;
    }
  }
  const ingestPort = second ? (second.address() as AddressInfo).port : null;
  return {
    url: urlOf(cfg.host, port),
    port,
    deps,
    log,
    ingest: second && cfg.ingest && ingestPort !== null ? { url: urlOf(cfg.ingest.host, ingestPort), port: ingestPort } : null,
    close: async () => {
      await Promise.all([closeOne(server), ...(second ? [closeOne(second)] : [])]);
      folder.db.close();
    },
  };
}
