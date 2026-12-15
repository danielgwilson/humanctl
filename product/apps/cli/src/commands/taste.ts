// humanctl taste export [--project NAME] [--agent NAME] [--since DATE] [--hidden]
//
// export: the person's raw reactions across boards (GET /api/taste-export): each vote, note and pin with its card's
// content, its board's id, title and context, its date and whose it is. Read only. Nothing is scored, summarised or
// turned into a rule: an agent weighs the evidence itself. --project matches a board's project (origin.project, else
// origin.repo), --agent the agent that put it, --since a date or time. Newest first.

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, json, type Io } from '../io.ts';

async function exportTaste(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { project: { type: 'string' }, agent: { type: 'string' }, since: { type: 'string' }, hidden: { type: 'boolean' } });
  if (f.since !== undefined && !Number.isFinite(Date.parse(f.since))) throw new UsageError(`--since "${f.since}" is not a date: use 2026-12-01 or 2026-12-01T09:00:00Z`);
  const { client } = clientFor(io);
  const r = await client.tasteExport({
    ...(f.project ? { project: f.project } : {}), ...(f.agent ? { agent: f.agent } : {}), ...(f.since ? { since: f.since } : {}), ...(f.hidden ? { hidden: true } : {}),
  });
  json(io, r);
  return EXIT.ok;
}

export async function tasteCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub === 'export') return exportTaste(rest, io);
  throw new UsageError('taste takes export');
}
