// Up next alternates sections across boards. Each handoff names the next board and section.
// A stint takes the unanswered cards from one section of the open round, in board order.
// Start with the board closest to completion, then the newest unstarted board. Alternate between
// those groups until every waiting board has had a turn. Deal skipped cards after the rest.
//
// Each request builds a fresh plan from the votes. The device sends the current stint, boards
// already visited and skipped cards so the server does not need to store a position.

/** A stint's card ids ride in its address, /taste/<board>?run=<ids>; a section past this plays what fits. */
export const RUN_URL_MAX = 6000;
/** A card id a vote can be stored under. */
export const CARD_ID_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

/** A board as the planner sees it: its unanswered cards in the open round, by section and family. */
export interface RunBoard {
  id: string; title: string; project: string | null; updatedAt: string; lastVoteAt: string | null; voted: number;
  sections: Array<{ id: string; title: string; families: string[][] }>;
  /** Include only when the caller has requested hidden items. */
  hidden?: boolean;
}
/** `cards` play on the stint's page; `todo` of them have no answer. `sectionLeft` and `boardLeft` count unanswered
 *  cards including this stint's. */
export interface Stint {
  boardId: string; title: string; project: string | null; section: { id: string; title: string };
  cards: string[]; todo: number; sectionLeft: number; boardLeft: number; url: string;
  /** Continue to this hidden board only while hidden items are visible. */
  hidden?: true;
}
export interface RunMemory { played?: string[]; skip?: Record<string, string[]>; resume?: { boardId: string; cards: string[] } | null }
export interface RunPlan { next: Stint | null; stints: Stint[]; cards: number; boards: number; skipped: number }

export function stintUrl(boardId: string, cards: string[]): string {
  return `/taste/${encodeURIComponent(boardId)}?run=${cards.map(encodeURIComponent).join(',')}`;
}

/** The turn order before any turn is taken. */
export function runOrder(boards: RunBoard[]): RunBoard[] {
  const left = (b: RunBoard): number => b.sections.reduce((n, s) => n + s.families.reduce((k, f) => k + f.length, 0), 0);
  const started = boards.filter((b) => b.voted > 0).sort((a, b) => left(a) - left(b) || (b.lastVoteAt ?? '').localeCompare(a.lastVoteAt ?? '') || a.id.localeCompare(b.id));
  const fresh = boards.filter((b) => !b.voted).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const out: RunBoard[] = [];
  for (let i = 0; i < Math.max(started.length, fresh.length); i++) {
    if (started[i]) out.push(started[i]!);
    if (fresh[i]) out.push(fresh[i]!);
  }
  return out;
}

export function planRun(boards: RunBoard[], mem: RunMemory = {}, limit = 12): RunPlan {
  const skipOf = (id: string): Set<string> => new Set((mem.skip && Array.isArray(mem.skip[id]) ? mem.skip[id] : []).filter((x) => typeof x === 'string'));
  const mk = (b: RunBoard, section: { id: string; title: string }, cards: string[], todo: number, sectionLeft: number, boardLeft: number): Stint => {
    let c = cards;
    while (c.length > 1 && stintUrl(b.id, c).length > RUN_URL_MAX) c = c.slice(0, -1);
    return { boardId: b.id, title: b.title, project: b.project, section, cards: c, todo: Math.min(todo, c.length), sectionLeft, boardLeft, url: stintUrl(b.id, c), ...(b.hidden ? { hidden: true as const } : {}) };
  };
  // Resume the previous stint unchanged if any of its cards still need an answer.
  const open = new Map(boards.map((b) => [b.id, new Set(b.sections.flatMap((s) => s.families.flat()))]));
  let resume: { board: RunBoard; cards: string[]; todo: string[] } | null = null;
  if (mem.resume && Array.isArray(mem.resume.cards)) {
    const b = boards.find((x) => x.id === mem.resume!.boardId);
    const sk = b ? skipOf(b.id) : new Set<string>();
    const cards = mem.resume.cards.filter((x) => typeof x === 'string' && CARD_ID_RE.test(x)).slice(0, 200);
    const todo = b ? cards.filter((x) => open.get(b.id)!.has(x) && !sk.has(x)) : [];
    if (b && todo.length) resume = { board: b, cards, todo };
  }
  const queues = new Map<string, Stint[]>();
  let cards = 0;
  let skipped = 0;
  for (const b of boards) {
    const sk = skipOf(b.id);
    const held = resume && resume.board.id === b.id ? new Set(resume.todo) : new Set<string>();
    const secs = b.sections.map((s) => ({ id: s.id, title: s.title, families: s.families.map((f) => f.filter((x) => { if (sk.has(x)) { skipped += 1; return false; } return !held.has(x); })).filter((f) => f.length) }));
    let boardLeft = secs.reduce((n, s) => n + s.families.reduce((k, f) => k + f.length, 0), 0);
    cards += boardLeft + held.size;
    const q: Stint[] = [];
    if (held.size && resume) {
      const sec = b.sections.find((s) => s.families.some((f) => f.some((x) => held.has(x)))) ?? b.sections[0]!;
      const inSec = sec.families.flat().filter((x) => !sk.has(x)).length;
      q.push(mk(b, { id: sec.id, title: sec.title }, resume.cards, held.size, inSec, boardLeft + held.size));
    }
    for (const s of secs) {
      const all = s.families.flat();
      if (!all.length) continue;
      q.push(mk(b, { id: s.id, title: s.title }, all, all.length, all.length, boardLeft));
      boardLeft -= all.length;
    }
    if (q.length) queues.set(b.id, q);
  }
  const order = runOrder(boards.filter((b) => queues.has(b.id)));
  const lastTurn = new Map<string, number>();
  const played = (Array.isArray(mem.played) ? mem.played : []).filter((x) => typeof x === 'string').slice(-200);
  played.forEach((id, i) => lastTurn.set(id, i));
  let turn = played.length;
  const stints: Stint[] = [];
  const take = (id: string): void => { const q = queues.get(id)!; stints.push(q.shift()!); if (!q.length) queues.delete(id); lastTurn.set(id, turn++); };
  if (resume && queues.has(resume.board.id)) take(resume.board.id);
  while (stints.length < limit && queues.size) {
    let pick: RunBoard | null = null;
    let best = Infinity;
    for (const b of order) {
      if (!queues.has(b.id)) continue;
      const t = lastTurn.has(b.id) ? lastTurn.get(b.id)! : -1;
      if (t < best) { best = t; pick = b; }
    }
    if (!pick) break;
    take(pick.id);
  }
  return { next: stints[0] ?? null, stints, cards, boards: new Set([...queues.keys(), ...stints.map((s) => s.boardId)]).size, skipped };
}

/** Group unanswered cards in the open round by section and family. The section title falls back to its kicker, then its ID. */
export function runSections(spec: { sections?: unknown }, cardIds: Map<string, number>, sitting: number, answered: Set<string>): RunBoard['sections'] {
  type J = Record<string, unknown>;
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
  const text = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  return list(spec.sections).map((s, i) => ({
    id: text(s.id, 120) || String(i),
    title: text(s.title, 120) || text(s.kicker, 120) || text(s.id, 120) || `Section ${i + 1}`,
    families: list(s.families).map((f) => list(f.items)
      .filter((it) => typeof it.id === 'string' && it.kind !== 'placeholder' && CARD_ID_RE.test(it.id) && cardIds.get(it.id) === sitting && !answered.has(it.id))
      .map((it) => it.id as string)).filter((f) => f.length),
  })).filter((s) => s.families.length);
}

/** A stint belongs to the section of its first card in board order. */
export function stintSection(spec: { sections?: unknown }, cards: readonly string[]): { id: string; title: string } | null {
  type J = Record<string, unknown>;
  const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
  const text = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const want = new Set(cards);
  let i = 0;
  for (const s of list(spec.sections)) {
    if (list(s.families).some((f) => list(f.items).some((it) => typeof it.id === 'string' && it.kind !== 'placeholder' && want.has(it.id)))) {
      return { id: text(s.id, 120) || String(i), title: text(s.title, 120) || text(s.kicker, 120) || text(s.id, 120) || `Section ${i + 1}` };
    }
    i += 1;
  }
  return null;
}
