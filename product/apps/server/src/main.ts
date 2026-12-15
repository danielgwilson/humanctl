#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// Run humanctl-server and manage its data folder.
//
//   serve    [--data DIR] [--host 127.0.0.1] [--port 4747] [--ingest-port PORT [--ingest-bind ADDR]]
//            [--trust-network] [--allow-host NAME]... [--canonical-host NAME] [--throwaway]
//   init     --owner-email EMAIL --owner-name NAME [--owner-voter SLUG] [--data DIR]
//   token    issue --host HOST [--scopes post,board.put,answers.read,feed.read] [--label TEXT] [--data DIR]
//            list | scopes <TOKEN_ID|PREFIX> --scopes a,b | revoke <TOKEN_ID|PREFIX|HOST>  [--data DIR]
//   backup   [--out DIR] [--data DIR]
//   restore  --from SNAPSHOT --data EMPTY_DIR
//   import   --from COPY_OF_LEGACY_STORE --owner-email EMAIL --owner-name NAME [--owner-voter SLUG]
//            [--allow-raw CODE,CODE] [--allow-skipped] [--data DIR]   also copies the store's hidden-lock.json
//   lock     [status|list|off|remove N] [--data DIR]   the Hidden lock's passkeys
//
// Plain serve requires an existing database. For the CLI's `serve --dir DIR`, serve --throwaway creates a store with
// a placeholder owner in a new or empty folder and prints a machine token in the first JSON line. It reuses existing
// stores and refuses folders containing unrelated files. Without --port it chooses a free port.
// Each server holds a kernel lock on serve.lock in its data folder. The lock prevents a second server from opening
// the same folder and expires when the process ends.
//
// The default data folder comes from defaultDataDir in config.ts. The legacy store (~/.humanctl/hub) cannot be a
// data folder, backup target or import source.
// Secrets come from env only: HUMANCTL_PROXY_SECRET.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { DEFAULT_SCOPES, Scope, SERVER_NAME } from '@humanctl/api';
import { backupDataFolder, checkImport, commit, DB_FILE, importStore, install, LiveStoreError, openDataFolder, OwnerVoterError, refuseLiveStore, refuseServerFolder, restoreDataFolder, ServerFolderError, type DataFolder, type J } from '@humanctl/db';

import { configFrom, loopbackBind } from './config.ts';
import { openLocal, startLocal, unpair } from './local.ts';
import { importLock, lockOf } from './lock/hidden-lock.ts';
import { takeServeLock, ServeLockError } from './serve-lock.ts';
import { NoOwnerError, startServer, TrustNetworkError } from './start.ts';

const out = (o: unknown): void => { process.stdout.write(`${JSON.stringify(o)}\n`); };
const die = (line: string, code = 2): never => { process.stderr.write(`${SERVER_NAME}: ${line}\n`); process.exit(code); };

function flags<T extends Record<string, { type: 'string' | 'boolean' }>>(argv: string[], options: T) {
  try {
    return parseArgs({ args: argv, options, strict: true, allowPositionals: false }).values;
  } catch (e) {
    return die(`${(e as Error).message}; see the usage at the top of apps/server/src/main.ts`);
  }
}

/** Opens a data folder that already has a database; never makes one. */
function existing(dir: string): DataFolder {
  refuseLiveStore(dir, 'data folder');
  if (!fs.existsSync(path.join(dir, DB_FILE))) return die(`no data folder at ${dir}: run init first`);
  return openDataFolder(dir);
}

/** Issues a token for one host and keeps only its sha256 (token issue, and serve --throwaway). */
function issueToken(folder: DataFolder, host: string, scopes: string[], label?: string): { token: string; tokenId: string } {
  const owner = folder.db.prepare('SELECT user_id FROM users ORDER BY created_at LIMIT 1').get();
  if (!owner) return die('no owner yet: run init first');
  const token = `hct_${crypto.randomBytes(24).toString('hex')}`;
  const sha = crypto.createHash('sha256').update(token).digest('hex');
  const tokenId = `tok_${crypto.createHash('sha256').update(`token\n${sha}`).digest('hex').slice(0, 20)}`;
  const payload: J = { tokenId, sha256: sha, prefix: token.slice(0, 10), host, scopes, ...(label ? { label } : {}) };
  commit(folder.db, [{ type: 'token.issue', ownerId: String(owner.user_id), actor: 'system', auth: 'system', source: 'cli', payload }]);
  return { token, tokenId };
}

/** The owner a throwaway store is made with: an address that can never be anyone's (.invalid, RFC 2606). */
const THROWAWAY_OWNER = 'owner@throwaway.invalid';

/** Whether the store's owner is the throwaway's placeholder, so the store was made by serve --throwaway. */
function throwawayOwned(dir: string): boolean {
  const folder = openDataFolder(dir);
  try {
    const r = folder.db.prepare('SELECT email FROM users ORDER BY created_at LIMIT 1').get();
    return String(r?.email ?? '').toLowerCase() === THROWAWAY_OWNER;
  } finally { folder.db.close(); }
}

/** Every scope an agent uses, so a throwaway server takes the whole skill. */
const AGENT_SCOPES = ['post', 'board.put', 'answers.read', 'feed.read'];

/**
 * Set up a new or empty throwaway folder and return a machine token for the first JSON line. Return null for an
 * existing store and reject other nonempty folders.
 */
function throwawayStore(dir: string): { token: string; host: string } | null {
  refuseLiveStore(dir, 'data folder');
  // Protect the server's own data folder even before it exists. Check both the path and the identity of existing
  // ancestors.
  refuseServerFolder(dir, 'throwaway data folder');
  if (fs.existsSync(path.join(dir, DB_FILE))) return null;
  if (fs.existsSync(dir)) {
    if (!fs.statSync(dir).isDirectory()) return die(`${dir} is not a folder`);
    if (fs.readdirSync(dir).length) return die(`${dir} holds files and no store; serve --throwaway sets one up only in a new or empty folder, never over other data`);
  }
  const folder = openDataFolder(dir);
  try {
    install(folder.db, { email: THROWAWAY_OWNER, name: 'Throwaway' });
    const host = os.hostname().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 64) || 'local';
    return { token: issueToken(folder, host, AGENT_SCOPES, 'throwaway').token, host };
  } finally { folder.db.close(); }
}

const parseScopes = (raw: string): string[] => {
  const scopes = raw.split(',').map((x) => x.trim()).filter(Boolean);
  if (!scopes.length) return die('--scopes needs one or more scopes');
  for (const x of scopes) if (!Scope.safeParse(x).success) return die(`unknown scope ${x}; scopes are ${Scope.options.join(', ')}`);
  return scopes;
};

/**
 * Manage tokens locally on the server. Identify a token by id or its 10-character prefix, or by host for revocation.
 * Changing scopes leaves the token itself intact.
 */
function tokenAdmin(sub: 'list' | 'scopes' | 'revoke', argv: string[]): void {
  let f: { data?: string | undefined; scopes?: string | undefined };
  let positionals: string[];
  try {
    ({ values: f, positionals } = parseArgs({ args: argv, options: { data: { type: 'string' }, scopes: { type: 'string' } }, strict: true, allowPositionals: true }));
  } catch (e) {
    return die(`${(e as Error).message}; see the usage at the top of apps/server/src/main.ts`);
  }
  if (positionals.length > 1) return die(`unexpected argument ${positionals[1]}`);
  const name = positionals[0];
  const folder = existing(configFrom(f).dataDir);
  const rows = folder.db.prepare('SELECT owner_id, token_id, prefix, host, label, scopes, created_at, revoked_at FROM agent_tokens ORDER BY created_at, token_id').all();
  const view = (r: Record<string, unknown>) => ({ tokenId: r.token_id, prefix: r.prefix, host: r.host, label: r.label ?? null, scopes: JSON.parse(String(r.scopes)) as string[], createdAt: r.created_at, revokedAt: r.revoked_at ?? null });
  if (sub === 'list') { out({ ok: true, tokens: rows.map(view) }); return; }
  if (!name) return die(`token ${sub} needs a token id or prefix${sub === 'revoke' ? ', or a host' : ''}`);
  const live = rows.filter((r) => !r.revoked_at);
  const picked = live.filter((r) => r.token_id === name || r.prefix === name || (sub === 'revoke' && r.host === name));
  if (!picked.length) return die(`no live token matches ${name}; see token list`);
  if (sub === 'scopes') {
    if (!f.scopes) return die('token scopes needs --scopes a,b');
    if (picked.length > 1) return die(`${name} matches ${picked.length} tokens; name one by its id`);
    const scopes = parseScopes(f.scopes);
    const r = picked[0]!;
    commit(folder.db, [{ type: 'token.scopes', ownerId: String(r.owner_id), actor: 'system', auth: 'system', source: 'cli', payload: { tokenId: String(r.token_id), scopes } }]);
  } else {
    commit(folder.db, picked.map((r) => ({ type: 'token.revoke', ownerId: String(r.owner_id), actor: 'system' as const, auth: 'system' as const, source: 'cli' as const, payload: { tokenId: String(r.token_id) } })));
  }
  const ids = new Set(picked.map((r) => r.token_id));
  out({ ok: true, tokens: folder.db.prepare('SELECT owner_id, token_id, prefix, host, label, scopes, created_at, revoked_at FROM agent_tokens ORDER BY created_at, token_id').all().filter((r) => ids.has(r.token_id)).map(view) });
}

async function main(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;
  const data = { data: { type: 'string' } } as const;
  switch (cmd) {
    case 'unpair':
      flags(rest, {});
      unpair();
      return;
    case 'open': {
      const f = flags(rest, { json: { type: 'boolean' }, phone: { type: 'boolean' } });
      openLocal(Boolean(f.json), Boolean(f.phone));
      return;
    }
    case 'start': {
      const f = flags(rest, { name: { type: 'string' }, machine: { type: 'string' }, site: { type: 'string' }, port: { type: 'string' }, json: { type: 'boolean' } });
      await startLocal(f, (folder, host) => issueToken(folder, host, AGENT_SCOPES, 'Local agent').token);
      return;
    }
    case 'serve': {
      const f = flags(rest, {
        ...data, host: { type: 'string' }, port: { type: 'string' }, 'ingest-port': { type: 'string' }, 'ingest-bind': { type: 'string' },
        'trust-network': { type: 'boolean' }, 'allow-host': { type: 'string', multiple: true }, 'canonical-host': { type: 'string' },
        throwaway: { type: 'boolean' },
      });
      const cfg = configFrom(f);
      const made = f.throwaway ? throwawayStore(cfg.dataDir) : null;
      // Skip browser sign-in only when the throwaway server binds to loopback and uses its placeholder owner.
      const port = f.throwaway && f.port === undefined ? 0 : cfg.port;
      const localOwner = Boolean(f.throwaway) && loopbackBind(cfg.host) && fs.existsSync(path.join(cfg.dataDir, DB_FILE)) && throwawayOwned(cfg.dataDir);
      const run = { ...cfg, port, ...(localOwner ? { localOwner } : {}) };
      // Lock the folder only when a store exists. Equivalent paths reach the same lock (serve-lock.ts). Let
      // startServer reject missing stores.
      refuseLiveStore(cfg.dataDir, 'data folder');
      const release = fs.existsSync(path.join(cfg.dataDir, DB_FILE)) ? takeServeLock(cfg.dataDir) : null;
      let running: Awaited<ReturnType<typeof startServer>>;
      try { running = await startServer(run); } catch (e) { release?.(); throw e; }
      out({
        listening: running.url, ...(running.ingest ? { tokenOnly: running.ingest.url } : {}), data: cfg.dataDir, proxySignIn: !!cfg.proxySecret, analytics: false,
        // The throwaway's token, for HUMANCTL_TOKEN beside HUMANCTL_SERVER; shown once, as token issue shows it.
        ...(made ? { token: made.token, host: made.host } : {}),
      });
      const log = running.log;
      const events = Number(running.deps.folder.db.prepare('SELECT COUNT(*) AS n FROM events').get()?.n ?? 0);
      log.info('started', { events, analytics: false, port: running.port, ingestPort: running.ingest?.port });
      // Report uncaught faults and stop so a service manager can restart the server.
      let failing = false;
      const fatal = (kind: string) => (err: unknown): void => {
        if (failing) return;
        failing = true;
        log.exception(err, { fatal: kind });
        void Promise.race([log.flush(), new Promise((r) => setTimeout(r, 3000))]).then(() => process.exit(1));
      };
      process.on('uncaughtException', fatal('uncaughtException'));
      process.on('unhandledRejection', fatal('unhandledRejection'));
      const stop = (): void => {
        log.info('stopping');
        void running.close().then(() => Promise.race([log.flush(), new Promise((r) => setTimeout(r, 2000))])).then(() => process.exit(0));
      };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      return;
    }
    case 'init': {
      const f = flags(rest, { ...data, 'owner-email': { type: 'string' }, 'owner-name': { type: 'string' }, 'owner-voter': { type: 'string' } });
      if (!f['owner-email'] || !f['owner-name']) return die('init needs --owner-email and --owner-name');
      const cfg = configFrom(f);
      const folder = openDataFolder(cfg.dataDir);
      const owner = install(folder.db, { email: f['owner-email'], name: f['owner-name'], voterId: f['owner-voter'] });
      out({ ok: true, data: cfg.dataDir, userId: owner.userId, voterId: owner.voterId });
      return;
    }
    case 'token': {
      const [sub, ...more] = rest;
      if (sub === 'list' || sub === 'scopes' || sub === 'revoke') { tokenAdmin(sub, more); return; }
      if (sub !== 'issue') return die('token takes issue, list, scopes or revoke');
      const f = flags(more, { ...data, host: { type: 'string' }, scopes: { type: 'string' }, label: { type: 'string' } });
      if (!f.host || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(f.host)) return die('token issue needs --host with a lowercase host name');
      const scopes = f.scopes ? parseScopes(f.scopes) : DEFAULT_SCOPES;
      const folder = existing(configFrom(f).dataDir);
      const { token, tokenId } = issueToken(folder, f.host, scopes, f.label);
      out({ token, tokenId, prefix: token.slice(0, 10), host: f.host, scopes, note: 'shown once; the server keeps only its sha256' });
      return;
    }
    case 'backup': {
      const f = flags(rest, { ...data, out: { type: 'string' } });
      const cfg = configFrom(f);
      refuseLiveStore(cfg.dataDir, 'data folder');
      const target = f.out ? path.resolve(f.out) : path.join(path.dirname(cfg.dataDir), 'server-backups', new Date().toISOString().replace(/[:.]/g, '-'));
      refuseLiveStore(target, 'backup folder');
      const folder = existing(cfg.dataDir);
      const m = backupDataFolder(folder, target);
      out({ ok: true, snapshot: target, events: m.counts.events, blobs: m.blobs, blobBytes: m.blobBytes });
      return;
    }
    case 'restore': {
      const f = flags(rest, { ...data, from: { type: 'string' } });
      if (!f.from || !f.data) return die('restore needs --from SNAPSHOT and --data EMPTY_DIR');
      const counts = restoreDataFolder(path.resolve(f.from), path.resolve(f.data));
      out({ ok: true, data: path.resolve(f.data), events: counts.events });
      return;
    }
    case 'import': {
      const f = flags(rest, {
        ...data, from: { type: 'string' }, 'owner-email': { type: 'string' }, 'owner-name': { type: 'string' }, 'owner-voter': { type: 'string' },
        'allow-raw': { type: 'string' }, 'allow-skipped': { type: 'boolean' },
      });
      if (!f.from || !f['owner-email'] || !f['owner-name']) return die('import needs --from (a copy of the legacy store), --owner-email and --owner-name');
      refuseLiveStore(path.resolve(f.from), 'store to import');
      const cfg = configFrom(f);
      refuseLiveStore(cfg.dataDir, 'data folder');
      const folder = openDataFolder(cfg.dataDir);
      const r = importStore(folder.db, folder.blobs, { store: f.from, owner: { email: f['owner-email'], name: f['owner-name'], voterId: f['owner-voter'] } });
      const allowRaw = (f['allow-raw'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      const c = checkImport(folder.db, folder.blobs, path.resolve(f.from), r.ownerId, r.ownerVoter, { allowRaw, allowSkipped: !!f['allow-skipped'] });
      // Import the Hidden lock so passkeys keep working at the same address (lock/hidden-lock.ts).
      const lock = importLock(folder.dir, path.resolve(f.from));
      if (lock.problem) c.problems.push(lock.problem);
      const ok = c.ok && !lock.problem;
      out({
        lock: { found: lock.found, credentials: lock.credentials, added: lock.added, already: lock.already },
        ok, importId: r.importId, ownerVoter: r.ownerVoter, ownerVoterFrom: r.ownerVoterFrom, voters: c.voters, added: r.tally.added, records: r.tally.records,
        files: c.files, skipped: c.skipped, kinds: c.kinds, rawCodes: c.rawCodes, rawReasons: c.rawReasons, clipped: c.clipped, feed: c.feed, predictions: c.predictions, inApp: c.inApp, problems: c.problems,
      });
      if (!ok) process.exit(1);
      return;
    }
    case 'lock': {
      // Manage the lock file locally to recover from a lost passkey. A running server reads the file again on its
      // next request.
      const verb = rest[0] && !rest[0].startsWith('--') ? rest.shift()! : 'status';
      const which = verb === 'remove' && rest[0] && !rest[0].startsWith('--') ? rest.shift()! : '';
      const f = flags(rest, data);
      const lock = lockOf(existing(configFrom(f).dataDir).dir);
      const list = lock.list().map((c, i) => ({ n: i + 1, label: c.label, rpId: c.rpId, id: `${c.id.slice(0, 10)}...`, createdAt: c.createdAt, lastUsedAt: c.lastUsedAt ?? null }));
      if (verb === 'status' || verb === 'list') { out({ ok: true, on: lock.isOn(), passkeys: list }); return; }
      if (verb === 'off') { out({ ok: true, removed: lock.off(), on: false }); return; }
      if (verb === 'remove') {
        if (!which) return die('lock remove needs a number, an id prefix or a label from lock list');
        const n = lock.remove(which);
        if (!n) return die(`no passkey matched ${which}`, 1);
        out({ ok: true, removed: n, on: lock.isOn() });
        return;
      }
      return die(`lock takes status, list, off or remove N; not ${verb}`);
    }
    default:
      return die(`unknown command ${cmd ?? '(none)'}; commands: serve, init, token issue|list|scopes|revoke, backup, restore, import, lock`);
  }
}

main(process.argv.slice(2)).catch((e: unknown) => {
  if (e instanceof LiveStoreError || e instanceof NoOwnerError || e instanceof OwnerVoterError || e instanceof TrustNetworkError || e instanceof ServeLockError || e instanceof ServerFolderError) die(e.message);
  die((e as Error).message, 1);
});
