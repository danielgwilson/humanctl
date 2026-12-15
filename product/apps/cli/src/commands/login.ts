// humanctl login [--server URL] [--label TEXT] [--host NAME]
//   Request a device link, print its URL and code, then poll for approval.
//   After the owner taps Allow, store the token before acknowledging receipt.
//   Never print the token. A short grace period lets the CLI recover a lost poll.
//   Keep trying through restarts and temporary network failures until the link
//   expires. Stop on denial, a confirmed missing link or another permanent error.
// humanctl logout
//   Revokes this machine's token (DELETE /api/me/token) and takes it out of the settings file; the server stays,
//   so login goes to the same one. When the revoke fails (offline, a 5xx) the local token goes anyway and the
//   output says it is still live on the server (revoke it in Settings). A corrupt settings file is an error.
// The server: --server, else the settings file's, else refuse before any request. The host: --host,
// else the settings file's (a machine keeps its name, so its posts stay together), else HUMANCTL_HOST, else the
// machine's name made a host name.

import { agentFetch } from '../transport.ts';
import os from 'node:os';

import { ApiError, CLI_NAME, createClient, LINK_POLL_S } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { configPath, readConfig, writeConfig, type CliConfig } from '../config.ts';
import { EXIT, type Io } from '../io.ts';
import { inferHarness } from '../origin.ts';

/** A machine name as a host name: lowercase, letters, digits, dot, dash and underscore, at most 64. */
export function hostName(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 64).replace(/-+$/, '');
  return s || 'machine';
}

function fileConfig(io: Io): CliConfig {
  // The settings file as written, whatever HUMANCTL_SERVER says for one run.
  return readConfig({ ...io.env, HUMANCTL_SERVER: '', HUMANCTL_TOKEN: '' });
}

const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** Where a login stands: what one poll answered, or what the poll could not say. */
export type LoginState = 'pending' | 'linked' | 'denied' | 'expired' | 'lost';

/** How a login that cannot go on ends, by the state it ended in. */
const ENDS = {
  denied: { msg: 'denied on the page; nothing was issued', code: EXIT.failed },
  expired: { msg: `the link expired before it was allowed; run ${CLI_NAME} login again`, code: EXIT.timeout },
  lost: { msg: `the server does not know this link (it expired or was used); run ${CLI_NAME} login again`, code: EXIT.failed },
} as const;

export async function loginCommand(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { server: { type: 'string' }, label: { type: 'string' }, host: { type: 'string' } });
  if (f.server !== undefined && !/^https?:\/\/\S+$/.test(f.server)) throw new UsageError('--server must be an http or https URL');
  const file = fileConfig(io);
  const server = (f.server ?? (io.env.HUMANCTL_SERVER || undefined) ?? file.server ?? '').replace(/\/+$/, '');
  if (!server) throw new UsageError('Run humanctl start on this computer or humanctl login --server URL with your own server address.');
  const host = f.host !== undefined ? hostName(f.host) : file.host ?? (io.env.HUMANCTL_HOST ? hostName(io.env.HUMANCTL_HOST) : hostName(os.hostname()));
  const harness = inferHarness(io.env);
  const client = createClient({ server, fetch: agentFetch(server === file.server ? file : { server }, io) });
  const s = await client.linkStart({ host, ...(f.label ? { label: f.label } : {}), ...(harness !== 'unknown' ? { harness } : {}) });
  io.out(`Open ${s.url} and tap Allow (code ${s.code})`);
  const until = Date.now() + s.expiresIn * 1000;
  const base = Math.max(1, s.interval || LINK_POLL_S) * 1000;
  let wait = base;
  let down = 0;
  let unknown = 0;
  for (;;) {
    await sleep(wait);
    if (Date.now() > until) { io.err(`${CLI_NAME}: nobody tapped Allow in ${Math.round(s.expiresIn / 60)} minutes; run ${CLI_NAME} login again`); return EXIT.timeout; }
    let r: Awaited<ReturnType<typeof client.linkPoll>>;
    try {
      r = await client.linkPoll(s.poll);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : null;
      // 404: the server is up and does not know the link. One more ask first, so a server still starting is not
      // taken for a refusal (the server keeps waiting links across a restart).
      if (status === 404) {
        unknown += 1;
        if (unknown >= 2) { io.err(`${CLI_NAME}: ${ENDS.lost.msg}`); return ENDS.lost.code; }
        wait = base;
        continue;
      }
      // A refusal the server means (bad request, signed out, forbidden, update the CLI) stops here.
      if (status !== null && status < 500 && status !== 408 && status !== 429) throw e;
      // Retry temporary failures for the remaining life of the link. Cap the
      // delay at 30 seconds so a server restart can finish during login.
      if (down === 0) io.err(`${CLI_NAME}: the server did not answer (${status ?? (e as Error).message}); still waiting for the Allow`);
      down += 1;
      wait = Math.min(30_000, base * 2 ** Math.min(down, 4));
      continue;
    }
    if (down) io.err(`${CLI_NAME}: the server answers again; still waiting for the Allow`);
    down = 0; unknown = 0; wait = base;
    const state = r.status;
    switch (state) {
      case 'pending': break;
      case 'denied':
      case 'expired': io.err(`${CLI_NAME}: ${ENDS[state].msg}`); return ENDS[state].code;
      case 'linked': {
        if (!r.token) { io.err(`${CLI_NAME}: the server says linked but sent no token; run ${CLI_NAME} login again`); return EXIT.failed; }
        const old = file.server === server ? file.token : undefined;
        writeConfig({ server, token: r.token, host: r.host ?? host, ...(server === file.server ? { localId: file.localId, localProof: file.localProof } : {}) }, io.env);
        // The link is spent once the token is stored; if this ack is lost, the server's grace window ends it.
        try { await client.linkPoll(s.poll, true); } catch { /* the grace window ends the link */ }
        // The token this machine had on the same server goes, so Settings lists one per machine.
        if (old && old !== r.token) { try { await createClient({ server, token: old, fetch: agentFetch(file, io) }).meTokenRevoke(); } catch { /* already revoked or unknown */ } }
        io.out(`linked as ${r.host ?? host}`);
        return EXIT.ok;
      }
      default: { const never: never = state; throw new Error(`unknown link state ${String(never)}`); }
    }
  }
}

export async function logoutCommand(argv: string[], io: Io): Promise<number> {
  parse(argv, {});
  const cfg = readConfig(io.env);
  const file = fileConfig(io);
  if (!cfg.server || !cfg.token) { io.out('not logged in'); return EXIT.ok; }
  let note = '';
  let revoked = true;
  try {
    await createClient({ server: cfg.server, token: cfg.token, fetch: agentFetch(cfg, io) }).meTokenRevoke();
  } catch (e) {
    // A token the server no longer takes (revoked from Settings, unknown) is as good as gone. Any other failure
    // (offline, a 5xx) still clears the local token: keeping it would not make the revoke happen.
    if (e instanceof ApiError && e.status === 401) note = ' (the server had already let it go)';
    else { revoked = false; io.err(`${CLI_NAME}: could not revoke the token on the server (${e instanceof ApiError ? e.status : (e as Error).message}); it may still be live: revoke it in Settings`); }
  }
  // The settings file keeps its server: login goes there again.
  if (file.token === cfg.token) writeConfig(file.server ? { server: file.server, localId: file.localId, localProof: file.localProof } : {}, io.env);
  io.out(`logged out${cfg.host ? ` ${cfg.host}` : ''}: the token is ${revoked ? `revoked${note}` : 'NOT revoked on the server'} and gone from ${configPath(io.env)}`);
  return EXIT.ok;
}
