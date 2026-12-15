// Keep the trust decision attached to the client, including after a wait
// reconnects. Losing the settings file must never turn a protected local
// request into an ordinary bearer request to a recently reassigned port.
import crypto from 'node:crypto';

import { ApiError } from '@humanctl/api';

import { readConfig, type CliConfig } from './config.ts';
import type { Io } from './io.ts';

export function agentFetch(cfg: CliConfig, io: Pick<Io, 'env' | 'fetch'>): typeof fetch {
  const send = io.fetch ?? fetch;
  const { localId, localProof, server } = cfg;
  return async (input, init) => {
    if (localId !== undefined || localProof !== undefined) {
      const url = new URL(input instanceof Request ? input.url : input);
      // A server restart rotates the proof. Accept the new one only for
      // the same saved profile and origin that this command started with.
      const current = readConfig({ ...io.env, HUMANCTL_SERVER: '', HUMANCTL_TOKEN: '' });
      if (!localId || !localProof || !current.localProof || current.localId !== localId || current.server !== server
        || url.origin !== server || url.hostname !== '127.0.0.1') {
        throw new ApiError(403, 'The local feed settings changed. Check humanctl config and run the command again.');
      }
      const nonce = crypto.randomBytes(32).toString('hex');
      const proof = crypto.createHmac('sha256', current.localProof).update(nonce).digest('hex');
      try {
        const res = await send(`${url.origin}/local/proof`, { headers: { 'x-humanctl-challenge': nonce }, signal: AbortSignal.timeout(3000), redirect: 'error' });
        if (res.status !== 204 || res.headers.get('x-humanctl-proof') !== proof) throw new Error();
      } catch { throw new Error('Your local feed is offline or has changed. Run humanctl start and retry.'); }
    }
    return send(input, { ...init, redirect: 'error' });
  };
}
