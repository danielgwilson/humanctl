// humanctl boards put <board.json | - | build dir> [--id BOARD_ID]
// humanctl boards list [--archived]
// humanctl boards archive <BOARD_ID>
// humanctl boards restore <BOARD_ID>
// humanctl boards tag <BOARD_ID> [TAG...] [--remove TAGS] [--set] [--clear]
// humanctl boards project <BOARD_ID> <NAME | --clear>
// humanctl boards export <BOARD_ID> --out <empty dir>
// humanctl boards predict <BOARD_ID> <predictions.json | -> [--predictor NAME]
//
// predict takes probabilities for each possible answer as a JSON list or {predictions: [...]}. Each entry consists
// of {cardId, odds: {answer: probability}, pick?, why?, contextRef?}. Odds cover every answer and sum to 1. A
// board's own calls in its JSON (call, with odds when it has them) are sealed when it is put.
//
// list: leaves out archived boards; --archived lists only those.
// archive and restore: an archived board leaves every Taste list, tab and count and stays searchable. No vote, note
// or pin is written or dropped.
// tag: adds the given tags (#hero or hero; kept lower case, no #). --remove takes a comma list to take away, --set
// makes the given tags the whole list, --clear empties it. Prints the board's tags.
// project: sets the project the board shows, in place of the repo it came from. --clear goes back to the repo. The
// project is only what is set here; it is never read from the repo or the folder.
//
// put: the board id is --id, else meta.boardId. Putting the same id again replaces the cards and keeps every vote;
// it stops (exit 1, nothing sent) when a card with a vote, note or pin is missing or renumbered, unless --force
// (board-reput.ts). The JSON carries `changes`; --dry-run prints it and sends nothing.
// A build folder uploads its pictures first (board-folder.ts).
// Export writes board.json, index.html, feedback documents and an optional transcript.

import fs from 'node:fs';
import path from 'node:path';

import { BoardId, BoardMetaRequest, BoardSpec, BoardTag, CLI_NAME, issueList, PredictionsRequest, type BoardMetaIn, talkTrack } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { boardGroupCommands } from './board-groups.ts';
import { checkReput } from '../board-reput.ts';
import { isFolder, putBoardFolder, withTitles } from '../board-folder.ts';
import { clientFor, EXIT, json, readJsonArg, type Io } from '../io.ts';
import { harnessSession, originFor, workspaceFor } from '../origin.ts';
import { pushId } from '../push-id.ts';
import { hueOf } from '@humanctl/board/hue';
import { trendLines } from '@humanctl/board/trend';

const SEG = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

async function predict(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { predictor: { type: 'string' } }, 2);
  const [id, file] = positionals;
  if (id === undefined || file === undefined) throw new UsageError('boards predict <BOARD_ID> <predictions.json | -> [--predictor NAME]');
  const raw = await readJsonArg(io, file, 'predictions');
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { predictions?: unknown }).predictions) ? (raw as { predictions: unknown[] }).predictions : null;
  if (!list) throw new UsageError('predictions are a JSON list, or {"predictions": [...]}, of {cardId, odds, pick?, why?}');
  const req = PredictionsRequest.safeParse({ ...(f.predictor ? { predictor: f.predictor } : {}), predictions: list });
  if (!req.success) {
    for (const e of issueList(req.error)) io.err(`${CLI_NAME}: ${e}`);
    io.err(`${CLI_NAME}: nothing was sent`);
    return EXIT.usage;
  }
  const { client } = clientFor(io);
  const r = await client.putPredictions(id, req.data);
  json(io, r);
  return EXIT.ok;
}

const pct = (n: number, of: number): string => (of ? `${Math.round((n / of) * 100)}%` : '-');

const split = (s: { called: number; same: number; near: number; far: number }): string =>
  (s.called ? `${pct(s.same, s.called)} same, ${pct(s.near, s.called)} one step off, ${pct(s.far, s.called)} further (${s.called} answered predictions)` : 'no answered predictions');
const thirds = (s: { called: number; same: number; near: number; far: number }): string =>
  (s.called ? `${pct(s.same, s.called).padStart(4)} same ${pct(s.near, s.called).padStart(4)} near ${pct(s.far, s.called).padStart(4)} far` : '');

/**
 * boards score <id> compares votes and sealed predictions by section.
 * Include --cards to see the individual results from GET /api/boards/{id}/score.
 */
async function boardScore(id: string, f: { cards?: boolean | undefined }, io: Io): Promise<number> {
  if (!BoardId.safeParse(id).success) throw new UsageError('boards score <id>: a board id is letters, digits, dot, dash or underscore');
  const { client } = clientFor(io);
  const { score: s } = await client.boardScore(id, { cards: Boolean(f.cards) });
  const lines = [
    `${s.title} (${s.id})${s.agent ? `, built by ${s.agent}` : ''}`,
    `  you          ${s.you.voted} of ${s.cards} cards answered, ${s.you.notes} notes (${pct(s.you.noted, s.you.voted)} of answers carry one), about ${s.you.minutes} min over ${s.you.days} day${s.you.days === 1 ? '' : 's'}`,
    `  predictions  ${split(s.predictions)}; ${s.sealed} of ${s.cards} cards carry one`,
    ...s.sections.map((sec) => `    ${sec.title.slice(0, 28).padEnd(28)} ${String(sec.voted).padStart(4)}/${String(sec.cards).padEnd(4)} answered  ${thirds(sec)}`),
    ...(s.list ?? []).map((c) => `    #${String(c.n ?? '').padEnd(4)} ${(c.vote || '-').padEnd(9)} ${(c.prediction ? `predicted ${c.prediction}` : '').padEnd(20)} ${c.note ? 'comment ' : '        '} ${c.title.slice(0, 70)}`),
  ];
  json(io, { ok: true, score: s, lines });
  return EXIT.ok;
}

/**
 * With no ID, boards score reads GET /api/taste-profile. It reports voting
 * activity, prediction accuracy and trends by card type and by board. A token
 * covers its own host. Use boardScore when an ID limits the request to one board.
 */
async function score(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { cards: { type: 'boolean' } }, 1);
  if (positionals[0] !== undefined) return boardScore(positionals[0], f, io);
  if (f.cards) throw new UsageError('--cards goes with a board id: boards score <id> --cards');
  const { client } = clientFor(io);
  const { profile: p } = await client.tasteProfile();
  const lines = [
    `you          ${p.you.voted} cards answered on ${p.you.boardsVoted} of ${p.you.boards} boards, ${p.you.notes} notes (${pct(p.you.noted, p.you.voted)} of answers carry one), about ${Math.round(p.you.minutes / 6) / 10} h`,
    `predictions  ${split(p.predictions)}`,
    ...(p.trend.boards ? ['trend', ...trendLines(p.trend as Parameters<typeof trendLines>[0]).map((l) => `  ${l}`)] : []),
    ...p.kinds.map((k) => `  ${k.label.padEnd(12)} ${String(k.voted).padStart(5)} answered  ${thirds(k)}`),
    'boards',
    ...p.boards.map((b) => `  ${b.boardId.slice(0, 26).padEnd(26)} ${String(b.voted).padStart(4)}/${String(b.cards).padEnd(4)} ${thirds(b) || ''.padEnd(29)}  ${b.title.slice(0, 50)}`),
    ...(p.unnamed ? [`  and ${p.unnamed} hidden board${p.unnamed === 1 ? '' : 's'}, counted above`] : []),
  ];
  json(io, { ok: true, profile: p, lines });
  return EXIT.ok;
}

/**
 * boards queue [--stints n] [--hidden] lists boards in turn order, then
 * previews the next sections. Each stint includes both board and boardId for
 * compatibility. The lines field contains the terminal view.
 */
async function queue(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { stints: { type: 'string' }, hidden: { type: 'boolean' } });
  const stints = Math.max(1, Math.min(500, Math.floor(Number(f.stints ?? 12)) || 12));
  const { client, cfg } = clientFor(io);
  const r = await client.tasteQueue({ limit: stints, ...(f.hidden ? { hidden: true } : {}) });
  type S = (typeof r.run.stints)[number];
  // Today's stint keys beside the new: `board` is its board, `hue` its repo's color as today's (runHue(b.repo),
  // lib/hub-taste-run.ts:154), with the page's own hueOf; a board with no repo is gray, as today's.
  const repoOf = new Map(r.queue.map((q) => [q.id, q.repo]));
  const withBoard = (s: S): S & { board: string; hue: string } => ({ board: s.boardId, hue: hueOf(repoOf.get(s.boardId) ?? ''), ...s });
  const run = { ...r.run, next: r.run.next ? withBoard(r.run.next) : null, stints: r.run.stints.map(withBoard) };
  const lines = [
    ...(r.scope ? [`covers only the boards ${r.scope.host} put: this machine reaches the server with a token scoped to it`] : []),
    ...(r.queue.length ? r.queue.map((q, i) => `${String(i + 1).padStart(3)}  ${q.id.slice(0, 26).padEnd(26)} ${String(q.waiting).padStart(4)} to go${q.rounds > 1 ? ` in round ${q.round} of ${q.rounds}` : ''}  ${q.title.slice(0, 60)}`) : ['nothing to answer']),
    ...(r.queue.length && run.stints.length ? [
      `up next, one section of one board at a time (${run.cards} cards on ${run.boards} board${run.boards === 1 ? '' : 's'}):`,
      ...run.stints.map((s, i) => `${String(i + 1).padStart(3)}  ${s.board.slice(0, 26).padEnd(26)} ${String(s.todo).padStart(4)} card${s.todo === 1 ? ' ' : 's'}  ${s.section.title.slice(0, 44).padEnd(44)}  ${cfg.server}${s.url}`),
    ] : []),
  ];
  json(io, { ok: true, url: cfg.server, queue: r.queue, run, ...(r.scope ? { scope: r.scope } : {}), lines });
  return EXIT.ok;
}

async function list(argv: string[], io: Io): Promise<number> {
  const { values: f } = parse(argv, { archived: { type: 'boolean' } });
  const { client } = clientFor(io);
  const r = await client.boards();
  json(io, { ok: true, boards: r.boards.filter((b) => Boolean(b.archived) === Boolean(f.archived)) });
  return EXIT.ok;
}

const boardArg = (id: string | undefined, usage: string): string => {
  if (id === undefined || !BoardId.safeParse(id).success) throw new UsageError(usage);
  return id;
};

/** Sends one board.meta.set and prints the board as marked now. */
async function setMeta(id: string, req: BoardMetaIn, io: Io): Promise<number> {
  const parsed = BoardMetaRequest.safeParse(req);
  if (!parsed.success) {
    for (const e of issueList(parsed.error)) io.err(`${CLI_NAME}: ${e}`);
    io.err(`${CLI_NAME}: nothing was sent`);
    return EXIT.usage;
  }
  const { client } = clientFor(io);
  const r = await client.boardMeta(id, req, pushId('board.meta', id, new Date().toISOString()));
  json(io, r);
  return EXIT.ok;
}

async function archive(argv: string[], io: Io, archived: boolean): Promise<number> {
  const word = archived ? 'archive' : 'restore';
  const { positionals } = parse(argv, {}, 1);
  return setMeta(boardArg(positionals[0], `boards ${word} <BOARD_ID>`), { archived }, io);
}

const tagList = (s: string | undefined): string[] => (s ?? '').split(',').map((t) => t.trim()).filter(Boolean);

async function tag(argv: string[], io: Io): Promise<number> {
  const usage = 'boards tag <BOARD_ID> [TAG...] [--remove TAGS] [--set] [--clear]';
  const { values: f, positionals } = parse(argv, { remove: { type: 'string' }, set: { type: 'boolean' }, clear: { type: 'boolean' } }, 1000);
  const id = boardArg(positionals[0], usage);
  const given = positionals.slice(1);
  if (f.clear && (given.length || f.remove !== undefined || f.set)) throw new UsageError('--clear takes no tags and no other flag');
  if (!f.clear && !given.length && f.remove === undefined) throw new UsageError(usage);
  if (f.set && f.remove !== undefined) throw new UsageError('--set and --remove do not go together');
  const norm = (list: string[]): string[] => list.map((t) => BoardTag.safeParse(t)).flatMap((r) => (r.success ? [r.data] : []));
  let next: string[];
  if (f.clear) next = [];
  else if (f.set) next = given;
  else {
    const { client } = clientFor(io);
    const have = (await client.getBoard(id)).tags ?? [];
    const drop = new Set(norm(tagList(f.remove)));
    next = [...have, ...given].filter((t) => !drop.has(BoardTag.safeParse(t).data ?? t));
  }
  return setMeta(id, { tags: next }, io);
}

async function project(argv: string[], io: Io): Promise<number> {
  const usage = 'boards project <BOARD_ID> <NAME | --clear>';
  const { values: f, positionals } = parse(argv, { clear: { type: 'boolean' } }, 2);
  const id = boardArg(positionals[0], usage);
  if (f.clear ? positionals[1] !== undefined : positionals[1] === undefined) throw new UsageError(usage);
  return setMeta(id, { project: f.clear ? null : positionals[1]! }, io);
}

async function exportBoard(argv: string[], io: Io): Promise<number> {
  const { values: f, positionals } = parse(argv, { out: { type: 'string' } }, 1);
  const id = positionals[0];
  if (id === undefined || f.out === undefined) throw new UsageError('boards export <BOARD_ID> --out <empty dir>');
  const dir = path.resolve(io.cwd, f.out);
  // Today refused a folder that holds anything (lib/hub.ts:451) and exited 1 (the old app's board commands): a refusal,
  // not a usage error. Nothing in the folder is read, changed or removed.
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) { io.err(`${CLI_NAME}: ${dir} is not empty; export into a new folder`); return EXIT.failed; }
  const { client } = clientFor(io);
  const r = await client.boardExport(id);
  fs.mkdirSync(dir, { recursive: true });
  const page = path.join(dir, 'index.html');
  fs.writeFileSync(page, r.page, 'utf8');
  fs.writeFileSync(path.join(dir, 'board.json'), `${JSON.stringify(r.board, null, 1)}\n`, 'utf8');
  let n = 0;
  for (const d of r.docs) {
    const segs = d.path.split('/');
    if (segs.length % 2 || !segs.every((x) => SEG.test(x) && x !== '.' && x !== '..')) continue;
    const file = path.join(dir, ...segs) + '.json';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ id: d.id, path: d.path, data: d.data, updateTime: d.updateTime })}\n`, 'utf8');
    n += 1;
  }
  // Join recorded segments in order.
  const track = talkTrack(r.talk);
  const talk = track ? path.join(dir, 'talk-track.json') : null;
  if (talk) fs.writeFileSync(talk, `${JSON.stringify(track, null, 1)}\n`, 'utf8');
  json(io, { ok: true, dir, page, docs: n, voters: r.voters, ...(talk ? { talk } : {}), feedback: `${CLI_NAME} taste export` });
  return EXIT.ok;
}

export async function boardsCommand(argv: string[], io: Io): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub === 'list') return list(rest, io);
  if (sub === 'archive') return archive(rest, io, true);
  if (sub === 'restore') return archive(rest, io, false);
  if (sub === 'tag') return tag(rest, io);
  if (sub === 'project') return project(rest, io);
  if (sub === 'export') return exportBoard(rest, io);
  if (sub === 'predict') return predict(rest, io);
  if (sub === 'score') return score(rest, io);
  if (sub === 'queue') return queue(rest, io);
  const other = sub === undefined ? undefined : boardGroupCommands[sub];
  if (other) return other(rest, io);
  if (sub !== 'put') throw new UsageError('boards takes put, list, archive, restore, tag, project, export, predict, score, queue, group, rename or merge');
  const { values: f, positionals } = parse(rest, { id: { type: 'string' }, agent: { type: 'string' }, repo: { type: 'string' }, title: { type: 'string' }, summary: { type: 'string' }, 'media-root': { type: 'string' }, 'dry-run': { type: 'boolean' }, force: { type: 'boolean' } }, 1);
  if (positionals[0] === undefined) throw new UsageError('boards put needs a board JSON file, - for stdin, or a board build folder');
  // The repository supplies a tile color. The workspace keys the feed card
  // so updating an imported board edits the same card.
  const origin = originFor(io.env, io.cwd, { agent: f.agent });
  if (f.repo !== undefined) origin.repo = f.repo.slice(0, 128);
  // The agent's session, so Taste can group boards by it: --session or HUMANCTL_SESSION first, else the harness's.
  if (!origin.session) { const s = harnessSession(io.env); if (s) origin.session = s; }
  // --dry-run checks the board and lists what would be sent.
  const from = { origin, workspace: workspaceFor(io.cwd), title: f.title, summary: f.summary, dryRun: Boolean(f['dry-run']), force: Boolean(f.force) };
  if (isFolder(path.resolve(io.cwd, positionals[0]))) {
    return putBoardFolder(path.resolve(io.cwd, positionals[0]), f.id, io, undefined, {
      ...from, ...(f['media-root'] ? { mediaRoot: path.resolve(io.cwd, f['media-root']) } : {}),
    });
  }
  if (f['media-root'] !== undefined) throw new UsageError('--media-root goes with a board folder');
  const raw = withTitles(await readJsonArg(io, positionals[0], 'board'), f);
  const spec = BoardSpec.safeParse(raw);
  if (!spec.success) {
    for (const e of issueList(spec.error)) io.err(`${CLI_NAME}: ${e}`);
    io.err(`${CLI_NAME}: nothing was sent`);
    return EXIT.usage;
  }
  const id = f.id ?? spec.data.meta.boardId;
  if (!id || !BoardId.safeParse(id).success) throw new UsageError('give the board an id: --id, or meta.boardId (letters, digits, dot, dash, underscore)');
  const check = await checkReput(io, id, spec.data, { force: from.force, dryRun: from.dryRun });
  if (check.code !== null) return check.code;
  if (from.dryRun) { json(io, { ok: true, dryRun: true, boardId: id, title: spec.data.meta.title ?? null, origin, workspace: from.workspace, ...(check.changes ? { changes: check.changes } : {}) }); return EXIT.ok; }
  const { client } = clientFor(io);
  const r = await client.putBoard(id, spec.data, pushId('board.put', id, new Date().toISOString()), { origin, workspace: from.workspace });
  json(io, { ok: true, boardId: r.boardId, cards: r.cards, deduped: r.deduped, url: r.url, wait: `${CLI_NAME} wait --board ${r.boardId}`, ...(check.changes ? { changes: check.changes } : {}) });
  return EXIT.ok;
}
