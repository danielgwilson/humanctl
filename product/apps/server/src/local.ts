// A private first server. A shell has a scoped agent token. A browser needs
// a single-use link from that shell. Loopback on its own grants no access.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { DB_FILE, install, openDataFolder, refuseLiveStore, type DataFolder } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import encodeQR from 'qr';

import { digest, isPhone, localCookie, PAIR_SECONDS, parseSite, PHONE_COOKIE } from './auth/device.ts';
import { sameSecret } from './auth/resolve.ts';
import { configFrom, defaultDataDir } from './config.ts';
import type { AppEnv } from './context.ts';
import { createLog } from './log.ts';
import { takeServeLock } from './serve-lock.ts';
import { startServer } from './start.ts';

export interface LocalSession { file: string; phoneFile: string; secret: string; proof: string; port: number; localInstall: boolean; site?: string; pair: string; profile: string }
interface BrowserFile { pid: number; url: string; hash: string; expires: number; site?: string; phone?: boolean }
interface Installation { id: string; name: string; machine: string }
interface Saved { server?: string; token?: string; localId?: string }

const random = (): string => crypto.randomBytes(32).toString('hex');
const hash = (key: string): string => crypto.createHash('sha256').update(key).digest('hex');
const read = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

function write(file: string, data: unknown): void {
  const tmp = `${file}.${random()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

function locations() {
  const dir = defaultDataDir();
  const root = path.dirname(dir);
  for (const part of [path.dirname(root), root, dir]) {
    if (fs.lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`local setup refuses symlinks at ${part}`);
  }
  return { dir, root, settings: path.join(root, 'cli.json'), marker: path.join(root, 'local.json'), file: path.join(root, 'browser.json'), phoneFile: path.join(root, 'phone-link.json'), pair: path.join(root, 'paired.json') };
}

const loopback = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/;
const browserLink = (file: string, url: string, pid: number, site?: string, phone = false): string => {
  const key = random();
  write(file, { pid, url, site, phone, hash: hash(key), expires: Date.now() + 600_000 });
  return `${phone ? site : url}/open#${key}`;
};

export function unpair(): void {
  const { pair, phoneFile } = locations();
  fs.rmSync(phoneFile, { force: true });
  fs.rmSync(pair, { force: true });
  console.log('Phone access and pending phone links revoked. Locally cached pages may remain on the device.');
}

export function openLocal(json: boolean, phone: boolean): void {
  const { file, phoneFile } = locations();
  let current: BrowserFile;
  try {
    current = read<BrowserFile>(file);
    const { pid, url } = current;
    if (!Number.isSafeInteger(pid) || pid <= 0 || !loopback.test(url)) throw new Error();
    process.kill(pid, 0);
  } catch { throw new Error('No local feed running. Run humanctl start and leave that terminal open.'); }
  const { url, pid, site } = current;
  if (phone && !site) throw new Error('Use ngrok or your own HTTPS proxy. Restart with humanctl start --site https://your-host and follow https://humanctl.com/docs/self-hosting before pairing.');
  const link = browserLink(phone ? phoneFile : file, url, pid, site ? parseSite(site) : undefined, phone);
  if (phone && !json) {
    console.log(`First visit ${site} in your phone browser. Check the address and continue past any ngrok prompt.\nScan this private code in the same browser within 10 minutes. Pairing replaces the previous phone.\n`);
    if (process.stdout.isTTY) {
      // QR's half-block glyphs use foreground for the white modules. Make
      // that explicit on light as well as dark terminals. Keep it compact.
      const code = encodeQR(link, 'ascii', { border: 4 }).trimEnd();
      const rows = code.split('\n');
      const columns = process.stdout.columns;
      if (columns && columns < rows[0]!.length) console.log(`Widen your terminal to ${rows[0]!.length} columns and run the command again for a scannable code.`);
      else console.log(process.env.NO_COLOR || process.env.TERM === 'dumb' ? code : rows.map(row => `\x1b[97;40m${row}\x1b[0m`).join('\n'));
    }
    console.log(`\n${link}\n\nAccess lasts 30 days. Run humanctl unpair to revoke it.`);
    return;
  }
  console.log(json ? JSON.stringify({ open: link }) : `Open this private link once on this computer within 10 minutes\n\n  ${link}\n`);
}

type Issue = (folder: DataFolder, host: string) => string;
interface Options { site?: string; port?: string; name?: string; machine?: string; json?: boolean }

export async function startLocal(opts: Options, issue: Issue): Promise<void> {
  const conflict = ['HUMANCTL_SERVER', 'HUMANCTL_TOKEN', 'HUMANCTL_CONFIG', 'HUMANCTL_DATA_DIR'].find((key) => process.env[key]);
  if (conflict) throw new Error(`${conflict} is set. Unset it for local setup, or use humanctl-server serve for a custom server.`);
  const { dir, root, settings, marker, file, phoneFile, pair } = locations();
  const site = opts.site ? parseSite(opts.site) : undefined;
  const cfg = configFrom({ data: dir, port: opts.port, 'allow-host': site ? new URL(site).hostname : undefined }, {});
  if (!fs.existsSync(path.join(cfg.webDist, 'index.html'))) throw new Error('The web app is missing. Reinstall humanctl or run npm run build:lib in the checkout.');
  refuseLiveStore(dir, 'data folder');
  const saved = fs.existsSync(settings) ? read<Saved>(settings) : null;
  const existing = fs.existsSync(marker) ? read<Installation>(marker) : null;
  if (saved && (!existing || saved.localId !== existing.id || !loopback.test(saved.server ?? ''))) {
    throw new Error(`Another configuration is already at ${settings}. Move that file aside to use local setup. Your settings were left alone.`);
  }
  const profile = existing ?? { id: random().slice(0, 24), name: opts.name?.trim() ?? 'You', machine: opts.machine ?? 'local' };
  if (!/^[a-f0-9]{24}$/.test(profile.id) || !/^[^\p{Cc}\p{Cf}]{1,64}$/u.test(profile.name) || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(profile.machine)) {
    throw new Error('Use a name of 1 to 64 characters and a short lowercase machine name with letters, digits, dots, underscores or dashes.');
  }
  if ((opts.name !== undefined && opts.name.trim() !== profile.name) || (opts.machine !== undefined && opts.machine !== profile.machine)) {
    throw new Error('This feed has a name and machine already. Restart with humanctl start, without --name or --machine.');
  }
  if (!existing && fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${dir} already holds data. Use humanctl-server serve for an existing server.`);
  if (existing && !fs.existsSync(path.join(dir, DB_FILE))) throw new Error(`No database at ${dir}. Restore the local backup before restarting.`);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const release = takeServeLock(dir);
  const email = `local-${profile.id}@local.invalid`;
  const folder = openDataFolder(dir);
  try {
    if (!existing) {
      if (folder.db.prepare('SELECT 1 FROM users').get()) throw new Error('There is already an owner. Local setup stopped.');
      install(folder.db, { email, name: profile.name });
      write(marker, profile);
    }
    const owners = folder.db.prepare('SELECT email, disabled_at FROM users').all();
    if (owners.length !== 1 || owners[0]?.email !== email || owners[0].disabled_at) throw new Error('This database does not belong to this local profile.');
  } finally { folder.db.close(); }
  const localInstall = process.env.npm_command === 'exec';
  const cmd = localInstall ? 'npx --no-install humanctl' : 'humanctl';
  const session: LocalSession = { file, phoneFile, localInstall, site, pair, profile: profile.id, secret: random(), proof: random(), port: 0 };
  const port = opts.port === undefined && saved?.server ? Number(new URL(saved.server).port) : cfg.port;
  const log = createLog({ out: (level, line) => { if (level === 'warn' || level === 'error') console.error(line); } });
  const running = await startServer({ ...cfg, port, localSession: session }, { log }).catch((e: NodeJS.ErrnoException) => {
    release();
    if (e.code === 'EADDRINUSE') throw new Error(`Port ${port} is busy. Try humanctl start --port 0 to use a free port.`);
    throw e;
  });
  session.port = running.port;
  const { url, deps } = running;
  try {
    const row = saved?.token && deps.folder.db.prepare('SELECT host FROM agent_tokens WHERE token_sha256 = ? AND revoked_at IS NULL').get(hash(saved.token));
    const token = row && row.host === profile.machine ? saved!.token : issue(deps.folder, profile.machine);
    write(settings, { server: url, token, host: profile.machine, localId: profile.id, localProof: session.proof });
    fs.rmSync(phoneFile, { force: true });
    // A new HTTPS address retires the old pairing. Returning to an old
    // tunnel later must not silently restore access for a previous phone.
    if (site && fs.existsSync(pair)) {
      let previous: string | undefined;
      try { previous = read<{ site?: string }>(pair).site; } catch { /* An unreadable pairing cannot be trusted. */ }
      if (previous !== site) {
        fs.rmSync(pair, { force: true });
        if (!opts.json) console.log('The phone address changed. Scan a new code to pair again.');
      }
    }
    const open = browserLink(file, url, process.pid, site);
    if (opts.json) console.log(JSON.stringify({ listening: url, open, data: dir, name: profile.name, machine: profile.machine, site, analytics: false }));
    else console.log(`\nhumanctl is running on this computer for ${profile.name}.\n\nOpen this private link once within 10 minutes\n\n  ${open}\n\nLeave this terminal open. In another terminal, run\n\n  ${cmd} demo agenda\n\nFor a new link run ${cmd} open. Ctrl+C stops the server.\nYour feed stays in ${dir}.\n`);
    if (site && !opts.json) console.log(`Point ngrok or your HTTPS proxy at ${url}. Check the HTTPS address is ${site}, then run ${cmd} open --phone.\n`);
  } catch (e) { await running.close(); release(); throw e; }
  let closing = false;
  const close = (): void => {
    if (closing) return;
    closing = true;
    fs.rmSync(file, { force: true });
    fs.rmSync(phoneFile, { force: true });
    void running.close().finally(() => { release(); process.exit(0); });
  };
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}

export function localRoutes(app: OpenAPIHono<AppEnv>, local: LocalSession): void {
  app.get('/local/proof', (c) => {
    const nonce = c.req.header('x-humanctl-challenge') ?? '';
    if (!/^[a-f0-9]{64}$/.test(nonce)) return c.body(null, 400);
    c.header('cache-control', 'no-store');
    c.header('x-humanctl-proof', crypto.createHmac('sha256', local.proof).update(nonce).digest('hex'));
    return c.body(null, 204);
  });
  app.get('/open', (c) => {
    const nonce = random();
    const phone = isPhone(local, c.req.header('host'));
    const cmd = local.localInstall ? 'npx --no-install humanctl' : 'humanctl';
    const hint = phone ? `On the computer running humanctl, run ${cmd} open --phone and scan the new code.` : `Run ${cmd} open in another terminal for a fresh link.`;
    c.header('cache-control', 'no-store');
    c.header('referrer-policy', 'no-referrer');
    c.header('content-security-policy', `default-src 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`);
    return c.html(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Open humanctl</title>
      <p>Opening humanctl…</p><script nonce="${nonce}">
        const key = location.hash.slice(1);
        history.replaceState(null, '', '/open');
        const retry = () => { document.querySelector('p').textContent = 'This link has expired or was already used. ${hint}'; };
        fetch('/open', {method:'POST', headers:{'x-humanctl-open':key}, redirect:'error'}).then(r => r.ok ? location.replace('/') : retry()).catch(retry);
      </script></html>`);
  });
  app.post('/open', (c) => {
    c.header('cache-control', 'no-store');
    const phone = isPhone(local, c.req.header('host'));
    const origin = phone ? local.site : `http://127.0.0.1:${local.port}`;
    if (c.req.header('origin') !== origin) return c.body(null, 403);
    const key = c.req.header('x-humanctl-open') ?? '';
    const file = phone ? local.phoneFile : local.file;
    let ticket: BrowserFile;
    try { ticket = read<BrowserFile>(file); } catch { return c.body(null, 401); }
    if (phone !== ticket.phone || ticket.site !== local.site || !ticket.hash || Date.now() >= ticket.expires || ticket.pid !== process.pid || !sameSecret(hash(key), ticket.hash)) return c.body(null, 401);
    if (phone) fs.rmSync(file, { force: true });
    else write(file, { ...ticket, expires: 0, hash: '' });
    if (phone) {
      const value = random();
      write(local.pair, { profile: local.profile, site: local.site, hash: digest(value), expires: Date.now() + PAIR_SECONDS * 1000 });
      c.header('set-cookie', `${PHONE_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${PAIR_SECONDS}`);
    } else c.header('set-cookie', `${localCookie(local.port)}=${local.secret}; Path=/; HttpOnly; SameSite=Strict`);
    return c.body(null, 204);
  });
}
