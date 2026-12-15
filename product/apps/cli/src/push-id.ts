// Reuse the ID when retrying a push and change it on an edit.

import crypto from 'node:crypto';

export function pushId(kind: string, ...parts: (string | undefined | null)[]): string {
  const all = [kind, ...parts].filter((v): v is string => v !== undefined && v !== null).map(String);
  return `evt_${crypto.createHash('sha1').update(all.join('\0')).digest('hex').slice(0, 16)}`;
}
