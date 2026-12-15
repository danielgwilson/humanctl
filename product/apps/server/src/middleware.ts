// Run request logging and the version handshake before sign-in, then check the origin of browser writes.

import { isPhone } from './auth/device.ts';
import { browserProfile } from './auth/profile.ts';
import type { ServerResponse } from 'node:http';
import { isIP } from 'node:net';

import { LATEST_HEADER, CLI_VERSION, MIN_WIRE, MIN_WIRE_HEADER, todaysCliLine, upgradeLine, wireOf, CLIENT_HEADER } from '@humanctl/api';
import type { MiddlewareHandler } from 'hono';

import { localOwner, resolveActor } from './auth/resolve.ts';
import type { AppEnv, Deps } from './context.ts';
import { requestLine, type Log } from './log.ts';
import { pageBuilt, servePage } from './routes/web.ts';

/**
 * Log selected requests by path without their query strings. Under Node, count bytes sent on the socket until the
 * response finishes or the stream closes. In tests without a Node response, log when the handler returns.
 */
export function requestLog(log: Log, all: boolean = process.env.HUMANCTL_LOG === 'all'): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const started = performance.now();
    const outgoing = (c.env as { outgoing?: ServerResponse } | undefined)?.outgoing;
    const emit = (status: number, bytes: number): void => {
      const line = requestLine(c.req.method, c.req.path, status, performance.now() - started, bytes, all);
      if (line) log[line.level]('request', line.attrs);
    };
    if (outgoing?.socket) {
      const socket = outgoing.socket;
      const wrote = socket.bytesWritten; // keep-alive requests share the socket: count from here
      outgoing.once('finish', () => emit(outgoing.statusCode, socket.bytesWritten - wrote));
      await next();
      return;
    }
    await next();
    emit(c.res.status, Number(c.res.headers.get('content-length') ?? 0));
  };
}

/** Legacy agent routes get a message directing the caller to the current CLI. */
// Older clients sent digests through /api/ingest. Keep /api/machines, /api/sessions and /api/digest available.
const TODAYS_ROUTES = /^\/api\/(ingest|asks|decks|taste|state|threads|db|hide|marks|whoami|notes)(\/|$)|^\/a(\/|$)/;
/** The legacy CLI sends this exact client header without a wire version. */
const TODAYS_CLIENT = 'cli';

export function versionHandshake(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.header(LATEST_HEADER, CLI_VERSION);
    c.header(MIN_WIRE_HEADER, String(MIN_WIRE));
    // Recognize legacy clients by header on shared routes such as /api/inbox, /api/stream and /api/voice so callers
    // receive the upgrade message even before sign-in.
    if (TODAYS_ROUTES.test(c.req.path) || c.req.header(CLIENT_HEADER) === TODAYS_CLIENT) {
      return c.json({ ok: false as const, error: todaysCliLine() }, 426);
    }
    // An agent call (it carries a token) must say which wire it speaks. A request with no header counts as too old.
    if (c.req.header('authorization') !== undefined) {
      const wire = wireOf(c.req.header(CLIENT_HEADER));
      if (wire === null || wire < MIN_WIRE) return c.json({ ok: false as const, error: upgradeLine() }, 426);
    }
    await next();
  };
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost', '::ffff:127.0.0.1']);
export const isLoopbackAddress = (host: string): boolean => LOOPBACK.has(host.trim().toLowerCase().replace(/^\[|\]$/g, ''));

/** The host name from the Host header without its port. */
export function hostnameOf(hostHeader: string | undefined): string {
  const raw = String(hostHeader ?? '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) return raw.slice(1, raw.indexOf(']'));
  const i = raw.lastIndexOf(':');
  return i > -1 && raw.indexOf(':') === i ? raw.slice(0, i) : raw;
}

/**
 * Guard against DNS rebinding by allowing only addresses, localhost and entries added with --allow-host.
 */
export function hostAllowed(hostHeader: string | undefined, allowHosts: string[]): boolean {
  const name = hostnameOf(hostHeader);
  if (!name) return false;
  if (name === 'localhost' || isIP(name)) return true;
  return allowHosts.includes(name);
}

/**
 * Reject unknown hosts with 421. Use a 308 redirect for page loads under an allowed name other than
 * --canonical-host. Leave the API, /healthz, /ph and direct addresses alone.
 */
export function hostGuard(deps: Deps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const header = c.req.header('host') ?? new URL(c.req.url).host;
    if (deps.cfg.localSession) {
      const session = deps.cfg.localSession;
      const phone = isPhone(session, header);
      const direct = header === `127.0.0.1:${session.port}` && !c.req.header('x-forwarded-proto');
      if (!direct && !(phone && c.req.header('x-forwarded-proto') === 'https')) {
        return c.json({ ok: false as const, error: 'Use the link from humanctl start. A phone proxy must preserve Host and set X-Forwarded-Proto to https.' }, 421);
      }
      const origin = c.req.header('origin');
      if (origin && origin !== 'null' && origin !== (phone ? session.site : `http://${header}`)) return c.json({ ok: false as const, error: 'Incorrect origin.' }, 403);
    }
    if (!hostAllowed(header, deps.cfg.allowHosts ?? [])) return c.json({ ok: false as const, error: 'host header not recognized; use an address, localhost, or --allow-host' }, 421);
    const canonical = deps.cfg.canonicalHost;
    const name = hostnameOf(header);
    const method = c.req.method;
    if (canonical && name !== canonical && (method === 'GET' || method === 'HEAD') && !/^\/(api|healthz|ph)(\/|$)/.test(c.req.path)
      && /[a-z]/.test(name) && name !== 'localhost' && !name.includes(':')) {
      const u = new URL(c.req.url);
      return new Response(null, { status: 308, headers: { location: `https://${canonical}${u.pathname}${u.search}`, 'cache-control': 'no-store' } });
    }
    await next();
  };
}

/** Require an agent token and an API path for requests reaching the token listener's guard. */
export function tokenOnly(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!/^\/api(\/|$)/.test(c.req.path)) return c.json({ ok: false as const, error: 'not found: this listener serves the API to agent tokens only' }, 404);
    if (c.req.header('authorization') === undefined) return c.json({ ok: false as const, error: 'an agent token is required on this listener' }, 401);
    await next();
  };
}

/** What a refused page load shows: one plain line (the page's own requests get the JSON error). */
export const SIGN_IN_LINE = 'Sign-in needed: open humanctl through its sign-in address and reload.';
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const signInPage = (line: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>humanctl</title></head>
<body><p>${escapeHtml(line)}</p></body></html>
`;
/** The line for a refusal. When the proxy did sign someone in, it names the email it sent, so the person can tell which address to use. */
export function refusedLine(r: { error: string; email?: string }): string {
  if (r.email === undefined) return SIGN_IN_LINE;
  if (/disabled/.test(r.error)) return `Sign-in needed: the account for ${r.email} is turned off on this server.`;
  return `Sign-in needed: you are signed in as ${r.email}, which has no account on this server. Sign in with the owner's email, or ask the owner to add this one.`;
}
const isPageLoad = (method: string, path: string): boolean => (method === 'GET' || method === 'HEAD') && !/^\/(api|ph)(\/|$)/.test(path) && path !== '/openapi.json';

export function signIn(deps: Deps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const r = localOwner(deps, (name) => c.req.header(name), c.env) ?? resolveActor(deps, (name) => c.req.header(name));
    // Keep request status in the server log. Never log identity headers.
    if (!r.ok && isPageLoad(c.req.method, c.req.path)) {
      // Local sessions need a fresh sign-in link. Otherwise serve the built app's signed-out view for 401. Show a
      // short explanation for rejected accounts or when the page has not been built.
      if (deps.cfg.localSession) {
        const local = deps.cfg.localSession;
        const cmd = local.localInstall ? 'npx --no-install humanctl' : 'humanctl';
        const hint = isPhone(local, c.req.header('host'))
          ? `On the computer running humanctl, run ${cmd} open --phone and scan the new code.`
          : `Open the newest private link printed by ${cmd} start. For a fresh link, run ${cmd} open in another terminal.`;
        return c.html(signInPage(hint), 401, { 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" });
      }
      if (r.status === 401 && pageBuilt(deps)) return servePage(c, deps, 401);
      return c.html(signInPage(refusedLine(r)), r.status, { 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
    }
    if (!r.ok) return c.json({ ok: false as const, error: r.error }, r.status);
    const profile = c.req.header('x-humanctl-profile');
    if (profile && (r.actor.kind !== 'user' || profile !== browserProfile(deps, r.actor.ownerId))) {
      return c.json({ ok: false as const, error: 'Account changed. Reload to continue.' }, 401);
    }
    c.set('actor', r.actor);
    await next();
  };
}

/**
 * A person's browser may read artifact files from an opaque origin. Other requests from opaque origins are refused.
 * A write requires X-Humanctl-Client, which a form or no-cors fetch cannot send. A cross-origin browser request
 * would need a preflight that this server does not accept.
 * When Sec-Fetch-Site is present on a write, allow only same-origin or none. Non-browser clients may omit it.
 */
export function sameSite(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.get('actor').kind !== 'user') { await next(); return; }
    // Modules and fonts loaded by a sandboxed page can send a null origin. Allow GET and HEAD under /api/files/ for
    // those resources. Writes from that origin remain forbidden.
    const readsFile = (c.req.method === 'GET' || c.req.method === 'HEAD') && c.req.path.startsWith('/api/files/');
    if (c.req.header('origin') === 'null' && !readsFile) return c.json({ ok: false as const, error: 'refusing a request from an opaque origin (Origin: null)' }, 403);
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method);
    if (unsafe && !c.req.header(CLIENT_HEADER)) return c.json({ ok: false as const, error: `a write from the page carries the ${CLIENT_HEADER} header` }, 403);
    const site = c.req.header('sec-fetch-site');
    if (unsafe && site !== undefined && site !== 'same-origin' && site !== 'none') {
      return c.json({ ok: false as const, error: `refusing a write from another site (Sec-Fetch-Site: ${site.slice(0, 20)})` }, 403);
    }
    await next();
  };
}
