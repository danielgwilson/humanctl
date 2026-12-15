// A post id given without --workspace: find its folder on this host when it is not in the current one.
//
// Agents run from the wrong directory after a cd, a compaction or a scheduled job, and folder names carry a hash
// suffix, so the --workspace to pass cannot be guessed. One server read lists the host's folders that hold the id.

import { CLI_NAME } from '@humanctl/api';

import type { Client } from '@humanctl/api';
import type { Io } from './io.ts';

type Kind = 'post' | 'note' | 'ask';

/**
 * The folder to use for `id`. The current folder wins when it holds the id (the same answer as before). Otherwise one
 * other folder is used and named on stderr; several end in an error that lists each with its --workspace value; none
 * returns the current folder, so the caller's own "no such post" stands.
 * `kinds` is what the caller can read: a post, an imported ask, or a note.
 */
export async function resolveWorkspace(io: Io, client: Client, host: string, id: string, current: string, kinds: readonly Kind[]): Promise<string> {
  const { matches } = await client.findPost(host, id);
  const folders = [...new Set(matches.filter((m) => kinds.includes(m.kind)).map((m) => m.workspace))];
  if (folders.length === 0 || folders.includes(current)) return current;
  if (folders.length === 1) {
    io.err(`${CLI_NAME}: ${id} is in folder ${folders[0]!}, not ${current}`);
    return folders[0]!;
  }
  throw new Error(`${id} is in ${folders.length} folders on this machine; pass --workspace with one of:\n${folders.map((w) => `  --workspace ${w}`).join('\n')}`);
}
