// tokens.json (lib/hub.ts createTokenStore): {<sha256 hex>: {host, label?, createdAt, prefix}}.
// The digest carries over, so agents keep their tokens. Today a token may do
// everything for its host; the scope legacy:all names that until the owner
// narrows it. The token itself was never stored, only its digest.

import fs from 'node:fs';
import path from 'node:path';

import { obj, type J } from '../sql.ts';
import { raw as rawOutcome, type Ledger, type Outcome } from './ledger.ts';
import { safeHost, sha256, strip } from './normalize.ts';

export const TOKENS_FILE = 'tokens.json';

export function importTokens(ledger: Ledger, store: string, ownerId: string): void {
  let text: string;
  try { text = fs.readFileSync(path.join(store, TOKENS_FILE), 'utf8'); } catch { return; }
  let tokens: J | undefined;
  try { tokens = obj(JSON.parse(text)); } catch { tokens = undefined; }
  if (!tokens) {
    ledger.record({ file: TOKENS_FILE, line: 0, raw: text, kind: 'token' }, rawOutcome('not-json', 'tokens.json that is not a JSON object'));
    return;
  }
  for (const sha of Object.keys(tokens).sort()) {
    const t = obj(tokens[sha]);
    const raw = JSON.stringify({ [sha]: tokens[sha] });
    let out: Outcome;
    if (!/^[0-9a-f]{64}$/.test(sha) || !t || typeof t.host !== 'string') out = rawOutcome('malformed', 'token entry without a digest or host');
    else {
      const at = typeof t.createdAt === 'string' ? t.createdAt : '1970-01-01T00:00:00.000Z';
      out = ledger.emit({ type: 'token.issue', key: `hub-token:${sha}`, actor: `user:${ownerId}`, source: 'import:hub-tokens', origin: null, at, payload: strip({
        tokenId: `tok_${sha256(`token\n${sha}`).slice(0, 20)}`, sha256: sha, prefix: typeof t.prefix === 'string' ? t.prefix : 'hct_', host: safeHost(t.host),
        label: typeof t.label === 'string' ? t.label : undefined, scopes: ['legacy:all'], createdAt: at,
      }) });
    }
    ledger.record({ file: TOKENS_FILE, line: 0, raw, kind: 'token' }, out);
  }
}
