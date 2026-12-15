// humanctl hide <id> [--type post|ask|note|artifact] [--workspace NAME] | --source [--harness name] [--repo name]
//   | --board <boardId> | --list
// humanctl unhide <the same targets>
//
// Today's hide and unhide (bin/hub-commands.ts hideCommand): keep one of this machine's items, its boards
// or a source of its own (this machine, a harness or a repo, the current repo by default) off the page until the person
// shows hidden things, or lift that. POST /api/hidden takes the token's own host's (routes/hidden.ts); --list reads
// what of this host's is hidden. `hide lock` was a command on the server's machine; this server has none.

import { CLI_NAME } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, type Io } from '../io.ts';
import { resolveWorkspace } from '../find-post.ts';
import { repoName, safeWorkspace, workspaceFor } from '../origin.ts';

const TYPES = ['post', 'ask', 'note', 'artifact'] as const;
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export async function hideCommand(hidden: boolean, argv: string[], io: Io): Promise<number> {
  const verb = hidden ? 'hide' : 'unhide';
  if (hidden && argv[0] === 'lock') throw new UsageError('hide lock: this server has no Hidden lock command');
  const usage = `${verb} <id> [--type post|ask|note|artifact] | --source [--harness name] [--repo name] | --board <boardId>${hidden ? ' | --list' : ''}`;
  const { values: f, positionals } = parse(argv, {
    type: { type: 'string' }, workspace: { type: 'string' }, source: { type: 'boolean' }, harness: { type: 'string' }, repo: { type: 'string' },
    board: { type: 'string' }, list: { type: 'boolean' },
  }, 1);
  const { client, cfg } = clientFor(io);
  if (f.list) {
    if (!hidden) throw new UsageError('--list goes with hide');
    const r = await client.hidden();
    const lines = [
      `${r.hidden.count} hidden ${r.hidden.count === 1 ? 'item' : 'items'}, ${r.hidden.needsYou} waiting on the human`,
      ...r.list.sources.map((s) => `source  ${Object.entries(s.match).map(([k, v]) => `${k}=${v}`).join(' ')}  (${s.posts} posts, ${s.boards} boards)`),
      ...r.list.items.map((it) => `${it.type.padEnd(7)} ${it.id}  ${it.title}`),
      ...r.list.boards.map((b) => `board   ${b.boardId}`),
    ];
    json(io, { ok: true, hidden: r.hidden, list: r.list, lines });
    return EXIT.ok;
  }
  let what: string;
  let req: Parameters<typeof client.hide>[0];
  if (f.board !== undefined) {
    req = { scope: 'board', boardId: f.board, hidden };
    what = `board ${f.board}`;
  } else if (f.source) {
    const repo = f.repo ?? (f.harness ? undefined : repoName(io.cwd));
    if (!f.harness && !repo) throw new UsageError(`${verb} --source needs --harness or --repo (or run it inside a repo)`);
    const match = { ...(f.harness ? { harness: f.harness } : {}), ...(repo ? { repo } : {}) };
    req = { scope: 'source', match, hidden };
    what = `source ${Object.entries(match).map(([k, v]) => `${k}=${v}`).join(' ')} on this machine`;
  } else {
    const id = positionals[0];
    const type = (f.type ?? 'post') as typeof TYPES[number];
    if (!id || !SAFE.test(id)) throw new UsageError(usage);
    if (!(TYPES as readonly string[]).includes(type)) throw new UsageError(`${verb}: --type is one of ${TYPES.join(', ')}`);
    const host = await hostOf(client, cfg);
    // An artifact is not a post, so the id lookup does not cover it.
    const workspace = f.workspace !== undefined ? safeWorkspace(f.workspace)
      : type === 'artifact' ? workspaceFor(io.cwd)
      : await resolveWorkspace(io, client, host, id, workspaceFor(io.cwd), [type]);
    req = { scope: 'item', type, host, workspace, id, hidden };
    what = `${type} ${id}`;
  }
  const r = await client.hide(req);
  if (r.note) io.err(`${CLI_NAME}: ${r.note}`);
  json(io, { ok: true, hide: req, hidden: r.hidden, line: r.note ? r.note : `${hidden ? 'hidden' : 'shown'}: ${what}` });
  return EXIT.ok;
}
