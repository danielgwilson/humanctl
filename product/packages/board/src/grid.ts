// The laptop’s All cards view at /taste/<board>/?view=board uses the board-grid component.
// The top row has the board name, count, section chips and filters. Under each section and family,
// tiles show the card number, answer in color, title, note and answer buttons. Opening a tile
// takes the user to that card in the swipe view.

import type { BoardGridFilters, BoardGridView, GridCard, GridFamily, GridSection, GridTone } from '@humanctl/ui/blocks/board-grid';
import type { BoardCardData } from '@humanctl/ui/lib/board-types';

import { agentName, callsFor } from './end.ts';
import { answersFor } from './faces.ts';
import { judgeVotes, type Tone } from './spec.ts';

/** A spec tone as the grid's: positive, middle and negative are the card stack's yes, mixed and no. */
const SPEC_TONE: Record<Exclude<Tone, 'top'>, GridTone> = { pos: 'yes', mid: 'mixed', neg: 'no', avoid: 'avoid', pick: 'pick' };
import type { BoardCardView, BoardView } from './views.ts';

export type { BoardGridFilters, BoardGridView };

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x): x is J => !!x && typeof x === 'object') : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

// The engine's long names for the card-type filter (board.template.html:1181-1192 `long`).
const LONG: Record<string, string> = { look: 'Look', idea: 'Idea', avoid: 'Anti-example', agree: 'Statement', fork: 'Decision', right: 'Claim', include: 'Include?', keep: 'Current version' };
const AVOID_PROMPT = 'Should we avoid this?';

export const GRID_FILTERS: BoardGridFilters = { unrated: false, judge: 'all', allRounds: false };

export function gridView(board: BoardView, faces: Map<string, BoardCardData>, votes: Map<string, string>, notes: Map<string, string>, filters: BoardGridFilters, revealed: boolean): BoardGridView {
  const spec = board.spec;
  const byId = new Map(board.cardList.map((c) => [c.id, c]));
  const rounds = board.sittings > 1;
  const inRound = (c: BoardCardView): boolean => filters.allRounds || c.sitting === board.sitting;
  const calls = callsFor(spec, board.voterId);
  const agent = agentName(spec);
  const visible = (c: BoardCardView): boolean => inRound(c) && (filters.judge === 'all' || c.judge === filters.judge) && !(filters.unrated && votes.get(c.id));
  const counted = (cards: BoardCardView[]): string => (cards.length ? `${cards.filter((c) => votes.get(c.id)).length}/${cards.length}` : '');

  const sections: GridSection[] = [];
  const toc: BoardGridView['toc'] = [];
  for (const [si, s] of list(spec.sections).entries()) {
    const fams: GridFamily[] = [];
    const secCards: BoardCardView[] = [];
    let secHas = false;
    for (const [fi, f] of list(s.families).entries()) {
      const items = list(f.items).filter((it) => typeof it.id === 'string');
      const famCards = items.map((it) => byId.get(String(it.id))).filter((c): c is BoardCardView => Boolean(c));
      const inR = famCards.filter(inRound);
      const coming = items.filter((it) => it.kind === 'placeholder' && (filters.allRounds || (typeof it.sitting === 'number' ? it.sitting : 1) === board.sitting)).length;
      secCards.push(...inR);
      if (inR.length || coming) secHas = true;
      const done = inR.filter((c) => votes.get(c.id)).length;
      const anti = famCards.length > 0 && famCards.every((c) => c.judge === 'avoid');
      const cards: GridCard[] = [];
      for (const it of items) {
        const c = byId.get(String(it.id));
        if (!c) {
          if (it.kind === 'placeholder' && filters.judge === 'all' && !filters.unrated) cards.push({ id: String(it.id), n: null, face: null, placeholder: { label: str(it.placeholder) ?? str(obj(spec.meta).placeholderLabel) ?? 'Coming tomorrow', title: str(it.title) ?? '' }, chip: null, answers: [], vote: null });
          continue;
        }
        if (!visible(c)) continue;
        const a = answersFor(spec, c);
        const v = votes.get(c.id) || null;
        const set = judgeVotes(spec, c.judge);
        // Respect the tone specified by each judge regardless of answer order. Built-in sets use the card stack’s colors.
        const gridTone = (value: string): GridTone => {
          const t = set.find(([x]) => x === value)?.[2] ?? 'mid';
          return t === 'top' ? (value === 'love' ? 'love' : 'star') : SPEC_TONE[t];
        };
        const call = calls.get(c.id);
        const note = notes.get(c.id);
        cards.push({
          id: c.id, n: c.n, face: faces.get(c.id) ?? null,
          chip: v ? { label: a.labelOf(v), tone: gridTone(v) } : null,
          ...(rounds && c.sitting !== board.sitting ? { round: `Round ${c.sitting}` } : {}),
          ...(note ? { note: `“${note}”` } : {}),
          answers: set.map(([value, label], k) => ({ value, label, tone: gridTone(value), key: k + 1 })),
          vote: v,
          ...(v && revealed && call ? { call: { text: `${agent}: ${a.labelOf(call.v)}${call.v === v ? ' (same)' : ''}`, hit: call.v === v } } : {}),
        });
      }
      if (!cards.length) continue;
      fams.push({
        id: str(f.id) ?? `${si}-${fi}`, name: str(f.name) ?? str(s.title) ?? '',
        count: inR.length ? `${done} of ${inR.length} voted${coming ? ` · ${coming} coming` : ''}` : coming ? `${coming} coming` : '',
        ...(anti ? { anti: `Anti-examples, grouped on purpose. For each one: ${str(obj(items[0]).prompt) ?? AVOID_PROMPT}` } : {}),
        ...(str(f.why) ? { why: str(f.why)! } : {}),
        wide: f.wide === true, cards,
      });
    }
    const id = str(s.id) ?? String(si);
    if (secHas) toc.push({ id, label: str(s.kicker) ?? str(s.title) ?? id, count: counted(secCards) });
    if (fams.length) sections.push({ id, ...(str(s.kicker) ? { kicker: str(s.kicker)! } : {}), title: str(s.title) ?? '', ...(str(s.lead) ? { lead: str(s.lead)! } : {}), families: fams });
  }

  const scope = board.cardList.filter(inRound);
  const done = scope.filter((c) => votes.get(c.id)).length;
  const used = new Map<string, number>();
  for (const c of board.cardList) used.set(c.judge, (used.get(c.judge) ?? 0) + 1);
  const own = obj(spec.judges);
  // List built-in judges first, then the board’s own judges.
  const order = [...Object.keys(LONG), ...Object.keys(own).filter((k) => !LONG[k])].filter((k) => used.has(k));
  const judges = [{ value: 'all', label: 'All card types' }, ...order.map((k) => ({ value: k, label: `${str(obj(own[k]).long) ?? str(obj(own[k]).tag) ?? LONG[k] ?? k} cards (${used.get(k)})` }))];
  return {
    title: board.title,
    progress: { done, total: scope.length, text: `${done} of ${scope.length} voted${filters.allRounds ? ' (all rounds)' : rounds ? ` in round ${board.sitting}` : ''}` },
    toc, judges, rounds, sections,
  };
}
