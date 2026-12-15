// humanctl save | unsave | pin | unpin <id> [--type post|ask|note] [--workspace NAME]
// humanctl snooze <id> --until <90m|2h|3d|1w|tonight|tomorrow|monday|ISO time> [--type ...] [--workspace NAME]
// humanctl unsnooze <id> [--type ...] [--workspace NAME]
// humanctl marks
//
// The marks the person sets on the page, on one of this machine's items, as today's (bin/mark-commands.ts at
// baseline): saved goes on the Saved list, pinned stays above the feed, snoozed folds to one line until the time.
// Each writes through POST /api/posts/<host>/<workspace>/<id>/marks. `marks` lists what is saved, pinned and
// snoozed among this host's feed (today read GET /api/marks; that path answers 426 on this server), hidden items
// left out.

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, type Io } from '../io.ts';
import { resolveWorkspace } from '../find-post.ts';
import { safeWorkspace, workspaceFor } from '../origin.ts';

const VERB: Record<string, { mark: 'saved' | 'pinned' | 'snoozed'; on: boolean }> = {
  save: { mark: 'saved', on: true }, unsave: { mark: 'saved', on: false },
  pin: { mark: 'pinned', on: true }, unpin: { mark: 'pinned', on: false },
  snooze: { mark: 'snoozed', on: true }, unsnooze: { mark: 'snoozed', on: false },
};
export const MARK_COMMANDS = [...Object.keys(VERB), 'marks'];
const TYPES = ['post', 'ask', 'note'] as const;

async function list(argv: string[], io: Io): Promise<number> {
  parse(argv, {});
  const { client } = clientFor(io);
  // The feed's first page keeps every pinned and saved item past its window (feedPage), so 200 rows hold them.
  const feed = await client.feed({ limit: 200 });
  const now = new Date().toISOString();
  const row = (p: (typeof feed.items)[number], at: string) => ({ type: p.kind, host: p.host, workspace: p.workspace, id: p.id, at, title: p.title ?? p.body?.slice(0, 120) ?? '' });
  const newest = <T extends { at: string }>(x: T[]): T[] => x.sort((a, b) => b.at.localeCompare(a.at));
  json(io, {
    ok: true,
    marks: {
      pinned: newest(feed.items.filter((p) => p.pinnedAt).map((p) => row(p, p.pinnedAt!))),
      saved: newest(feed.items.filter((p) => p.savedAt).map((p) => row(p, p.savedAt!))),
      snoozed: newest(feed.items.filter((p) => p.snoozedUntil && p.snoozedUntil > now).map((p) => row(p, p.snoozedUntil!))),
    },
  });
  return EXIT.ok;
}

export async function markCommand(command: string, argv: string[], io: Io): Promise<number> {
  if (command === 'marks') return list(argv, io);
  const v = VERB[command]!;
  const { values: f, positionals } = parse(argv, { type: { type: 'string' }, until: { type: 'string' }, workspace: { type: 'string' } }, 1);
  const id = positionals[0];
  if (!id || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) throw new UsageError(`${command} <id> [--type post|ask|note]${command === 'snooze' ? ' --until <2h|3d|tonight|tomorrow|monday|ISO time>' : ''}`);
  if (f.type !== undefined && !(TYPES as readonly string[]).includes(f.type)) throw new UsageError(`--type is one of ${TYPES.join(', ')}`);
  if (command === 'snooze' && !f.until) throw new UsageError('snooze <id> --until <when>: a length (90m, 2h, 3d, 1w), tonight, tomorrow, a weekday, or an ISO time ahead of now and within a year');
  if (command !== 'snooze' && f.until !== undefined) throw new UsageError('--until goes with snooze');
  const { client, cfg } = clientFor(io);
  const host = await hostOf(client, cfg);
  const type = (f.type ?? 'post') as typeof TYPES[number];
  const workspace = f.workspace !== undefined ? safeWorkspace(f.workspace) : await resolveWorkspace(io, client, host, id, workspaceFor(io.cwd), [type]);
  const r = await client.mark(host, workspace, id, { mark: v.mark, on: v.on, ...(f.until ? { until: f.until } : {}) }, type);
  json(io, { ok: true, id, workspace, ...r.marks });
  return EXIT.ok;
}
