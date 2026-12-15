// Predictions from the server's table, per agent (packages/board/src/end.ts predictorsOf; engine PREDS :1174, :1291).

import { describe, expect, it } from 'vitest';

import { drawerCalls, endOf, predictorsOf, resultsOf } from '../src/end.ts';
import { votableCards } from '../src/spec.ts';
import type { BoardView } from '../src/views.ts';

const spec = { meta: { title: 'Claims', agent: 'Claude Code' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'One', call: { v: 'agree' } }, { id: 'c2', n: 2, title: 'Two' },
] }] }] };
const board = (predictions?: BoardView['predictions']): BoardView => ({
  boardId: 'b', title: 'Claims', sitting: 1, sittings: 1, voterId: 'robin', next: null, spec,
  cardList: votableCards(spec).map((c) => ({ ...c, answers: ['agree', 'partly', 'disagree'], vote: null, note: null, pins: [], votedAt: null })),
  ...(predictions ? { predictions } : {}),
} as unknown as BoardView);

describe('predictors', () => {
  it('reads the board JSON alone when the server sends no predictions', () => {
    expect(predictorsOf(board()).map((p) => [p.name, [...p.calls.keys()]])).toEqual([['Claude', ['c1']]]);
  });

  it('puts the board\'s own agent first, then each agent that sealed through the API', () => {
    const preds = predictorsOf(board([
      { predictor: 'Codex', calls: { c1: { v: 'partly', why: 'Hedges' }, c2: { v: 'disagree' } } },
      { predictor: 'Claude', calls: { c1: { v: 'agree' } } },
      { predictor: 'calibrator', calls: {} },
    ]));
    expect(preds.map((p) => p.name)).toEqual(['Claude', 'Codex']);
    expect(preds[1]!.calls.get('c1')).toEqual({ v: 'partly', why: 'Hedges' });
  });

  it('uses meta.predictors or the host naming rule and merges predictions with matching display names', () => {
    const b = board([
      { predictor: 'Claude Code', calls: { c1: { v: 'agree' } } },
      { predictor: 'codex', calls: { c1: { v: 'partly' } } },
      { predictor: 'Claude', calls: { c2: { v: 'disagree' } } },
    ]);
    b.spec = { ...spec, meta: { ...spec.meta, predictors: [{ id: 'codex', name: 'Codex' }] } };
    const preds = predictorsOf(b);
    expect(preds.map((p) => p.name)).toEqual(['Claude', 'Codex']);
    expect([...preds[0]!.calls]).toEqual([['c1', { v: 'agree' }], ['c2', { v: 'disagree' }]]);
  });

  it('keeps an unnamed agent separate by displaying its ID', () => {
    const b = board([{ predictor: 'Claude', calls: { c1: { v: 'agree' } } }, { predictor: 'claude-2', calls: { c1: { v: 'partly' } } }]);
    b.spec = { ...spec, meta: { ...spec.meta, predictors: [{ id: 'claude-2', name: '' }] } };
    expect(predictorsOf(b).map((p) => p.name)).toEqual(['Claude', 'claude-2']);
  });

  it('lists each agent’s predictions in Results before and after reveal', () => {
    const b = board([{ predictor: 'Claude', calls: { c1: { v: 'agree' } } }, { predictor: 'Codex', calls: { c1: { v: 'partly', why: 'Hedges' }, c2: { v: 'disagree' } } }]);
    const votes = new Map([['c1', 'agree']]);
    const sealed = resultsOf(b, b.cardList, votes, new Map(), false);
    expect(sealed.many).toBe(true);
    expect(sealed.calls).toEqual({ sealed: true, text: 'Claude (1 card) and Codex (2 cards) each predicted the answers before anyone voted. Showing them reveals the predictions only on cards you answered: 1 so far.' });
    const shown = resultsOf(b, b.cardList, votes, new Map(), true, 1);
    expect(shown.calls).toMatchObject({
      sealed: false,
      figures: [{ value: '100%', words: 'same answer as Claude, 1 of 1' }, { value: '0%', words: 'same answer as Codex, 0 of 1' }],
      rows: [{ id: 'c1', you: { label: 'Agree' }, same: false, agents: [{ name: 'Claude', answer: { label: 'Agree' }, same: true }, { name: 'Codex', answer: { label: 'Partly' }, same: false, why: 'Hedges' }] }],
    });
  });

  it('compares each agent’s prediction with the answer on its own line in the drawer', () => {
    const b = board([{ predictor: 'Claude', calls: { c1: { v: 'agree' } } }, { predictor: 'Codex', calls: { c1: { v: 'disagree', why: 'Hedges' } } }]);
    expect(drawerCalls(b, { id: 'c1', judge: 'agree' }, undefined)).toEqual([]);
    expect(drawerCalls(b, { id: 'c1', judge: 'agree' }, 'agree')).toEqual([
      { text: 'Claude’s prediction: Agree · same as you' },
      { text: 'Codex’s prediction: Disagree · you differ', why: 'Hedges' },
    ]);
    // One step off on a three-answer card is "you differ"; only a four-answer card says "one step from you".
    expect(drawerCalls(b, { id: 'c1', judge: 'agree' }, 'partly')[0]!.text).toBe('Claude’s prediction: Agree · you differ');
  });

  it('shows the card number, family, title, answer and prediction comparison in each square’s tooltip', () => {
    const b = board([{ predictor: 'Claude', calls: { c1: { v: 'agree' }, c2: { v: 'agree' } } }]);
    const votes = new Map([['c1', 'agree'], ['c2', 'disagree']]);
    const sealed = endOf(b, b.cardList, votes, new Map(), false).squares;
    expect(sealed[0]!.tip).toEqual({ head: '#1', title: 'One', you: { label: 'Agree', tone: expect.any(String) } });
    const shown = endOf(b, b.cardList, votes, new Map(), true).squares;
    expect(shown[0]!.tip.call).toEqual({ text: 'Predicted the same' });
    expect(shown[1]).toMatchObject({ mark: 'far', title: '#2 · Disagree · Claude: Agree', tip: { call: { text: 'Claude: Agree', word: 'further off' } } });
    expect(endOf(b, b.cardList, new Map(), new Map(), true).squares[0]!.tip.you).toBeNull();
  });

  it('counts the end screen against the agent picked', () => {
    const b = board([{ predictor: 'Claude', calls: { c1: { v: 'agree' } } }, { predictor: 'Codex', calls: { c1: { v: 'partly' }, c2: { v: 'disagree' } } }]);
    const votes = new Map([['c1', 'agree'], ['c2', 'disagree']]);
    expect(endOf(b, b.cardList, votes, new Map(), true, 0)).toMatchObject({ agent: 'Claude', calls: { rated: 1, same: 1 } });
    expect(endOf(b, b.cardList, votes, new Map(), true, 1)).toMatchObject({ agent: 'Codex', calls: { rated: 2, same: 1 } });
  });
});
