// humanctl config [--server URL] [--token-stdin] [--check] | config --clear
// The token is read from stdin only, so it never lands in shell history or a process list. --clear removes the
// settings file, as today's config --clear (bin/hub-commands.ts:805-810).

import { agentFetch } from '../transport.ts';
import { createClient } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clearConfig, configPath, masked, readConfig, writeConfig, type CliConfig } from '../config.ts';
import { EXIT, json, type Io } from '../io.ts';

export async function configCommand(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { server: { type: 'string' }, 'token-stdin': { type: 'boolean' }, check: { type: 'boolean' }, clear: { type: 'boolean' } });
  if (f.clear) {
    if (f.server !== undefined || f['token-stdin'] || f.check) throw new UsageError('--clear goes alone');
    json(io, { ok: true, cleared: true, file: clearConfig(io.env) });
    return EXIT.ok;
  }
  const now = readConfig(io.env);
  const next: CliConfig = { ...now };
  if (f.server !== undefined) {
    if (!/^https?:\/\/[^\s]+$/.test(f.server)) throw new UsageError('--server must be an http or https URL');
    let url: URL;
    try { url = new URL(f.server); } catch { throw new UsageError('--server must be an http or https URL'); }
    if (url.username || url.password || url.search || url.hash) throw new UsageError('--server must not include credentials, a query or a fragment');
    next.server = f.server.replace(/\/+$/, '');
    if (next.server !== now.server) { delete next.token; delete next.localProof; delete next.localId; }
    delete next.host;
  }
  if (f['token-stdin']) {
    const token = (await io.readStdin()).trim();
    if (!/^hct_[0-9a-f]{48}$/.test(token)) throw new UsageError('stdin did not hold an agent token (hct_ plus 48 hex)');
    next.token = token;
    delete next.host;
  }
  const changed = f.server !== undefined || f['token-stdin'];
  if ((changed || f.check) && next.server && next.token) {
    const me = await createClient({ server: next.server, token: next.token, fetch: agentFetch(next, io) }).me();
    if (me.kind !== 'token') throw new UsageError('the server did not take this as an agent token');
    next.host = me.host;
  }
  const file = changed ? writeConfig({ ...(next.server === now.server && now.localId ? { localId: now.localId, localProof: now.localProof } : {}), ...(next.server ? { server: next.server } : {}), ...(next.token ? { token: next.token } : {}), ...(next.host ? { host: next.host } : {}) }, io.env) : configPath(io.env);
  json(io, { ok: true, file, server: next.server ?? null, token: masked(next.token), host: next.host ?? null });
  return EXIT.ok;
}
