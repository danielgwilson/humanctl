import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { commit, decideHidden, install, openDataFolder, reproject, type HiddenMark, type NewEvent } from '../src/index.ts';
import { tempDir } from './fixture.ts';

type Row = { hidden: number; set_by: string | null } | undefined;
type Start = 'none' | 'hidden-person' | 'hidden-null' | 'shown-person' | 'shown-null' | 'hidden-agent';
const STARTS: Start[] = ['none', 'hidden-person', 'hidden-null', 'shown-person', 'shown-null', 'hidden-agent'];

function setup() {
  const { db } = openDataFolder(path.join(tempDir('hr'), 'data'));
  const u = install(db, { email: 'owner@example.test', name: 'Robin' });
  const ev = (auth: 'token' | 'proxy' | 'legacy', hidden: boolean): NewEvent => ({
    type: 'hide.set', ownerId: u.userId, actor: auth === 'token' ? 'token:tok_a' : `user:${u.userId}`, auth,
    source: auth === 'token' ? 'api' : auth === 'legacy' ? 'import:test' : 'page', origin: null,
    payload: { scope: 'item', key: 'post:h/w/p', hidden },
  });
  const row = (): Row => db.prepare(`SELECT hidden, set_by FROM hidden WHERE scope = 'item' AND key = 'post:h/w/p'`).get() as Row;
  const seed = (s: Start): void => {
    if (s === 'hidden-person') commit(db, [ev('proxy', true)]);
    if (s === 'hidden-null') commit(db, [ev('legacy', true)]);
    if (s === 'shown-person') commit(db, [ev('proxy', false)]);
    if (s === 'shown-null') commit(db, [ev('legacy', false)]);
    if (s === 'hidden-agent') commit(db, [ev('token', true)]);
  };
  return { db, ev, row, seed };
}

// Expected row after the write, per cell (README, "Hidden marks").
const EXPECT: Record<Start, Record<'person-hide' | 'person-show' | 'agent-hide' | 'agent-show', Row>> = {
  'none': { 'person-hide': { hidden: 1, set_by: 'person' }, 'person-show': { hidden: 0, set_by: 'person' }, 'agent-hide': { hidden: 1, set_by: 'agent' }, 'agent-show': undefined },
  'hidden-person': { 'person-hide': { hidden: 1, set_by: 'person' }, 'person-show': { hidden: 0, set_by: 'person' }, 'agent-hide': { hidden: 1, set_by: 'person' }, 'agent-show': { hidden: 1, set_by: 'person' } },
  'hidden-null': { 'person-hide': { hidden: 1, set_by: 'person' }, 'person-show': { hidden: 0, set_by: 'person' }, 'agent-hide': { hidden: 1, set_by: null }, 'agent-show': { hidden: 1, set_by: null } },
  'shown-person': { 'person-hide': { hidden: 1, set_by: 'person' }, 'person-show': { hidden: 0, set_by: 'person' }, 'agent-hide': { hidden: 0, set_by: 'person' }, 'agent-show': { hidden: 0, set_by: 'person' } },
  'shown-null': { 'person-hide': { hidden: 1, set_by: 'person' }, 'person-show': { hidden: 0, set_by: 'person' }, 'agent-hide': { hidden: 0, set_by: null }, 'agent-show': { hidden: 0, set_by: null } },
  'hidden-agent': { 'person-hide': { hidden: 1, set_by: 'person' }, 'person-show': { hidden: 0, set_by: 'person' }, 'agent-hide': { hidden: 1, set_by: 'agent' }, 'agent-show': undefined },
};
const REFUSAL: Partial<Record<Start, Partial<Record<'agent-hide' | 'agent-show', 'his-hide' | 'his-show'>>>> = {
  'hidden-person': { 'agent-show': 'his-hide' }, 'hidden-null': { 'agent-show': 'his-hide' },
  'shown-person': { 'agent-hide': 'his-show' }, 'shown-null': { 'agent-hide': 'his-show' },
};
const markOf = (s: Start): HiddenMark => {
  if (s === 'none') return null;
  const [state, by] = s.split('-') as ['hidden' | 'shown', 'person' | 'null' | 'agent'];
  return { hidden: state === 'hidden', setBy: by === 'null' ? null : by };
};

describe('Hidden mark transition table', () => {
  for (const start of STARTS) {
    for (const cell of ['person-hide', 'person-show', 'agent-hide', 'agent-show'] as const) {
      it(`${start} x ${cell}`, () => {
        const { db, ev, row, seed } = setup();
        seed(start);
        const [who, act] = cell.split('-') as ['person' | 'agent', 'hide' | 'show'];
        commit(db, [ev(who === 'agent' ? 'token' : 'proxy', act === 'hide')]);
        expect(row()).toEqual(EXPECT[start][cell]);
        // The route's answer is the same decision.
        const d = decideHidden(markOf(start), who, act === 'hide');
        expect(d.refusal).toBe((REFUSAL[start] as Record<string, string> | undefined)?.[cell] ?? null);
        // A replay gives the same row.
        reproject(db);
        expect(row()).toEqual(EXPECT[start][cell]);
      });
    }
  }

  it('preserves an explicit user choice to show an item when an agent tries to hide it', () => {
    const { db, ev, row } = setup();
    commit(db, [ev('proxy', false), ev('token', true)]);
    expect(row()).toEqual({ hidden: 0, set_by: 'person' });
    expect(decideHidden({ hidden: false, setBy: 'person' }, 'agent', false).refusal).toBeNull();
  });
});
