// humanctl boards group <BOARD_ID> --first <BOARD_ID>
// humanctl boards group <BOARD_ID> --clear
// humanctl boards rename <BOARD_ID> <new title>
// humanctl boards merge <BOARD_ID> <FROM_BOARD_ID>
//
// group: rounds and parts of one piece of work point at the first board, and Taste shows one row for the group. A
// board with no group stands alone, and two boards with one title are allowed. --clear takes a board out of its group.
// rename: sets the board's title (meta.title); cards and answers stay as they are.
// merge: moves FROM's cards into BOARD as its next round. Every vote, note and pin on them comes along; FROM keeps its
// own, is hidden, and is grouped under BOARD.

import { BoardId, BoardSpec, CLI_NAME } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, json, type Io } from '../io.ts';
import { pushId } from '../push-id.ts';

const id = (v: string | undefined, usage: string): string => {
  if (v === undefined || !BoardId.safeParse(v).success) throw new UsageError(usage);
  return v;
};

async function group(argv: string[], io: Io): Promise<number> {
  const usage = 'boards group <BOARD_ID> --first <BOARD_ID> | --clear';
  const { values: f, positionals } = parse(argv, { first: { type: 'string' }, clear: { type: 'boolean' } }, 1);
  const board = id(positionals[0], usage);
  if ((f.first === undefined) === !f.clear) throw new UsageError(usage);
  const first = f.first === undefined ? null : id(f.first, usage);
  const { client } = clientFor(io);
  const r = await client.boardGroup(board, first);
  json(io, { ok: true, boardId: r.boardId, group: r.group });
  return EXIT.ok;
}

async function rename(argv: string[], io: Io): Promise<number> {
  const usage = 'boards rename <BOARD_ID> <new title>';
  const { positionals } = parse(argv, {}, 2);
  const board = id(positionals[0], usage);
  const title = positionals[1]?.trim();
  if (!title) throw new UsageError(usage);
  const { client } = clientFor(io);
  const view = await client.getBoard(board);
  const spec = BoardSpec.safeParse({ ...view.spec, meta: { ...(view.spec.meta as object), title } });
  if (!spec.success) throw new UsageError(`the title ${spec.error.issues[0]?.message ?? 'is not valid'}`);
  const r = await client.putBoard(board, spec.data, pushId('board.rename', board, new Date().toISOString()));
  json(io, { ok: true, boardId: r.boardId, title, was: view.title });
  return EXIT.ok;
}

async function merge(argv: string[], io: Io): Promise<number> {
  const usage = 'boards merge <BOARD_ID> <FROM_BOARD_ID>';
  const { positionals } = parse(argv, {}, 2);
  const into = id(positionals[0], usage);
  const from = id(positionals[1], usage);
  const { client } = clientFor(io);
  const r = await client.boardMerge(into, from);
  json(io, { ...r, note: `${from} is hidden and grouped under ${into}; its answers are unchanged. ${CLI_NAME} unhide --board ${from} shows it again.` });
  return EXIT.ok;
}

export const boardGroupCommands: Record<string, (argv: string[], io: Io) => Promise<number>> = { group, rename, merge };
