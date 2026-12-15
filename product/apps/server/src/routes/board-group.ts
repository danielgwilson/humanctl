// Groups have one level. Members point to the first board and Taste shows one row per group. Merging copies cards
// into a new round on the target board and preserves the source cards.

import { cardsChange, cardsMark, CLI_NAME, routes, votableCards } from '@humanctl/api';
import { parseJson, Statements, type J, type Row } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import { can } from '../auth/policy.ts';
import type { AppEnv, Deps } from '../context.ts';
import { getBoardRow, groupOf } from '../reads/boards.ts';
import { write, type Write } from '../write.ts';

const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object' && !Array.isArray(x)) : []);
const withoutKey = (o: J, k: string): J => Object.fromEntries(Object.entries(o).filter(([key]) => key !== k));
const hostOf = (r: Row): string | null => (typeof r.host === 'string' ? r.host : null);

/** The spec of `from` as new cards of `into`: ids that clash are renamed, locked numbers dropped, every card in `round`. */
export function movedSpec(into: J, from: J, fromId: string, round: number): { sections: J[]; judges: J; renamed: Record<string, string>; ids: Map<string, string> } {
  const taken = new Set<string>(list(into.sections).flatMap((s) => list(s.families).flatMap((f) => list(f.items).map((i) => String(i.id)))));
  const sectionIds = new Set(list(into.sections).map((s) => String(s.id ?? '')));
  const renamed: Record<string, string> = {};
  const ids = new Map<string, string>();
  const sections = list(from.sections).map((sec, si) => {
    let sid = typeof sec.id === 'string' && sec.id ? sec.id : `s${si + 1}`;
    while (sectionIds.has(sid)) sid = `${fromId}:${sid}`;
    sectionIds.add(sid);
    return {
      ...sec, id: sid,
      families: list(sec.families).map((fam) => ({
        ...fam,
        items: list(fam.items).map((it) => {
          const old = String(it.id);
          let id = old;
          if (taken.has(id)) { id = `${fromId}:${old}`.slice(0, 199); while (taken.has(id)) id += '~'; }
          taken.add(id);
          if (id !== old) renamed[old] = id;
          if (it.kind !== 'placeholder') ids.set(old, id);
          return { ...withoutKey(it, 'n'), id, sitting: round };
        }),
      })),
    };
  });
  const judges = Object.fromEntries(Object.entries((from.judges && typeof from.judges === 'object' ? from.judges : {}) as J).filter(([k]) => !(into.judges && typeof into.judges === 'object' && k in (into.judges as J))));
  return { sections, judges, renamed, ids };
}

export function groupRoutes(app: OpenAPIHono<AppEnv>, deps: Deps): void {
  const db = deps.folder.db;

  app.openapi(routes.boardGroup, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const { first } = c.req.valid('json');
    const row = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'board.put', row ? hostOf(row) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const writes: Write[] = [];
    if (first === null) {
      writes.push({ type: 'board.group.set', payload: { boardId, first: null } });
    } else {
      const other = getBoardRow(db, a.ownerId, first);
      if (!other || hostOf(other) !== hostOf(row)) return c.json({ ok: false as const, error: `no board ${first} on this host` }, 404);
      const root = groupOf(db, a.ownerId, first) ?? first;
      if (root === boardId) return c.json({ ok: false as const, error: `${first} is already in the group of ${boardId}; point ${first} at another board first` }, 400);
      writes.push({ type: 'board.group.set', payload: { boardId, first: root } });
      // Boards that pointed at this one follow it, so the group stays one level.
      for (const m of new Statements(db).all('SELECT board_id FROM board_groups WHERE owner_id = ? AND first_board_id = ?', a.ownerId, boardId)) {
        writes.push({ type: 'board.group.set', payload: { boardId: String(m.board_id), first: root } });
      }
    }
    write(deps, a, 'api', writes);
    return c.json({ ok: true as const, boardId, group: groupOf(db, a.ownerId, boardId) }, 200);
  });

  app.openapi(routes.boardMerge, (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    const { from } = c.req.valid('json');
    const into = getBoardRow(db, a.ownerId, boardId);
    const d = can(a, 'board.put', into ? hostOf(into) : undefined);
    if (!d.ok) return c.json({ ok: false as const, error: d.error }, d.status);
    if (!into) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const src = getBoardRow(db, a.ownerId, from);
    if (!src || hostOf(src) !== hostOf(into)) return c.json({ ok: false as const, error: `no board ${from} on this host` }, 404);
    if (from === boardId) return c.json({ ok: false as const, error: 'a board cannot merge into itself' }, 400);
    const root = groupOf(db, a.ownerId, boardId) ?? boardId;
    if (root === from) return c.json({ ok: false as const, error: `${boardId} is in the group of ${from}; point ${boardId} at another board first` }, 400);
    // Already one of this group's boards: a repeat of a merge, or a part the person already has. Merging it again would
    // add its cards a second time, without their answers.
    if (groupOf(db, a.ownerId, from) === root) return c.json({ ok: false as const, error: `${from} is already in the group of ${boardId}; run ${CLI_NAME} boards group ${from} --clear first to merge it anyway` }, 409);
    const q = new Statements(db);
    const spec = parseJson<J>(into.spec, {});
    const round = Math.max(1, ...votableCards(spec).map((x) => x.sitting)) + 1;
    const moved = movedSpec(spec, parseJson<J>(src.spec, {}), from, round);
    // Pictures: the merged board's live files come along. A path both boards have with different bytes stops the merge.
    const mine = new Map(q.all('SELECT path, sha256 FROM board_files WHERE owner_id = ? AND board_id = ?', a.ownerId, boardId).map((r) => [String(r.path), String(r.sha256)]));
    const files = q.all('SELECT host, path, live_sha256, live_bytes FROM board_files WHERE owner_id = ? AND board_id = ? AND live_sha256 IS NOT NULL', a.ownerId, from);
    const clash = files.filter((f) => mine.has(String(f.path)) && mine.get(String(f.path)) !== String(f.live_sha256)).map((f) => String(f.path));
    if (clash.length) return c.json({ ok: false as const, error: `both boards have a different file at ${clash.slice(0, 5).join(', ')}; rename them in ${from} and put it again` }, 409);
    const named: Record<string, string> = {};
    const writes: Write[] = [];
    for (const f of files) {
      named[String(f.path)] = String(f.live_sha256);
      if (!mine.has(String(f.path))) writes.push({ type: 'board.file.put', payload: { boardId, host: String(f.host), path: String(f.path), bytes: Number(f.live_bytes), sha256: String(f.live_sha256) } });
    }
    const next: J = {
      ...spec,
      ...(Object.keys(moved.judges).length ? { judges: { ...((spec.judges as J | undefined) ?? {}), ...moved.judges } } : {}),
      sections: [...list(spec.sections), ...moved.sections],
    };
    const now = new Date().toISOString();
    const origin = parseJson<J | null>(into.origin, null);
    const diff = cardsChange(cardsMark(spec), cardsMark(next));
    writes.push({
      type: 'board.put',
      payload: {
        boardId, ...(typeof into.board_key === 'string' ? { boardKey: into.board_key } : {}), title: String(into.title), ...(typeof into.summary === 'string' ? { summary: into.summary } : {}),
        ...(typeof into.agent === 'string' ? { agent: into.agent } : {}), ...(origin ? { origin } : {}),
        cards: votableCards(next).length, voters: parseJson<unknown[]>(into.voters, []), solo: Number(into.solo) === 1, sitting: Number(into.sitting) || 1,
        entry: '', files: 0, bytes: Buffer.byteLength(JSON.stringify(next)), spec: next, change: { at: now, ...diff }, named,
      },
      origin,
    });
    // Every voter's answers on the moved cards, copied onto the new cards. The merged board keeps its own.
    const take = (data: unknown): J => withoutKey(withoutKey(parseJson<J>(data, {}), 'wid'), 'n');
    let votes = 0; const notes = 0; let pins = 0;
    for (const r of q.all(`SELECT voter_id, card_id, v, prev, t, data FROM votes WHERE owner_id = ? AND board_id = ? AND v <> ''`, a.ownerId, from)) {
      const card = moved.ids.get(String(r.card_id));
      if (!card) continue;
      votes += 1;
      writes.push({ type: 'vote.set', idempotencyKey: `merge:${boardId}:${from}:vote:${String(r.voter_id)}:${String(r.card_id)}`,
        payload: { boardId, voterId: String(r.voter_id), cardId: card, op: 'set', data: { ...take(r.data), v: String(r.v), prev: String(r.prev ?? ''), t: String(r.t ?? now), sitting: round } } });
    }
    // Pins include comments, so they already carry the card's note.
    for (const r of q.all(`SELECT voter_id, card_id, pins, file, t, data FROM pins WHERE owner_id = ? AND board_id = ?`, a.ownerId, from)) {
      const card = moved.ids.get(String(r.card_id));
      const list2 = parseJson<unknown[]>(r.pins, []);
      if (!card || !list2.length) continue;
      pins += 1;
      writes.push({ type: 'pin.set', idempotencyKey: `merge:${boardId}:${from}:pin:${String(r.voter_id)}:${String(r.card_id)}`,
        payload: { boardId, voterId: String(r.voter_id), cardId: card, op: 'set', data: { ...take(r.data), pins: list2, ...(typeof r.file === 'string' ? { file: r.file } : {}), t: String(r.t ?? now) } } });
    }
    // The merged board goes under this one's group and out of the list; boards that pointed at it follow.
    writes.push({ type: 'board.group.set', payload: { boardId: from, first: root } });
    for (const m of q.all('SELECT board_id FROM board_groups WHERE owner_id = ? AND first_board_id = ?', a.ownerId, from)) writes.push({ type: 'board.group.set', payload: { boardId: String(m.board_id), first: root } });
    writes.push({ type: 'hide.set', payload: { scope: 'board', key: from, hidden: true } });
    write(deps, a, 'api', writes);
    return c.json({ ok: true as const, boardId, from, sitting: round, cards: moved.ids.size, votes, notes, pins, renamed: moved.renamed }, 200);
  });
}
