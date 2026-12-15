// The same key returned by post and feed list. Each part must round-trip as one shell word.
import { Host, SafeName, Workspace } from '@humanctl/api';

type Parts = { kind: string; host: string | null; workspace: string | null; id: string };

export function threadKey({ kind, host, workspace, id }: Parts): string | null {
  if (kind !== 'post' && kind !== 'note' && kind !== 'ask') return null;
  if (!Host.safeParse(host).success || !Workspace.safeParse(workspace).success || !SafeName.safeParse(id).success) return null;
  return `${kind}:${host}/${workspace}/${id}`;
}

export function parseThreadKey(raw: string) {
  const [kind, host, workspace, id] = raw.split(/[:/]/);
  if ((kind !== 'post' && kind !== 'note' && kind !== 'ask') || !host || !workspace || !id) return null;
  return threadKey({ kind, host, workspace, id }) === raw ? { kind, host, workspace, id } as const : null;
}
