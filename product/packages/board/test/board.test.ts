// The board read from its JSON: each card's judge and answers, and the swipe direction and color of each answer,
// as the engine does (board.template.html:1181-1222, :2830, :2888-2909).

import { describe, expect, it } from 'vitest';

import { roundOf } from '../src/use-board.ts';
import { endOf, resultsOf } from '../src/end.ts';
import { answersFor, faces } from '../src/faces.ts';
import { barTitle, boardFresh, cardSitting, cardsChange, cardsMark, judgeAnswers, judgePrompt, votableCards } from '../src/spec.ts';
import type { BoardCardView, BoardView } from '../src/views.ts';

describe('judges and cards', () => {
  const spec = { meta: { title: 'B', answers: 4 }, sections: [{ id: 's', families: [
    { id: 'f', judge: 'agree', items: [{ id: 'c1' }, { id: 'c2', judge: 'pace' }] },
    { id: 'g', items: [{ id: 'c3', kind: 'pair' }, { id: 'c4', kind: 'placeholder' }, { id: 'c5' }] },
  ] }], judges: { pace: { votes: [['slower', 'Too fast', 'pick'], ['right', 'About right', 'mid'], ['faster', 'Push', 'pick']] } } };

  it('reads each card\'s judge and the stored answer words', () => {
    // As the engine reads them (board.template.html:1218-1230): a pair with no judge is Look, and a card with no kind
    // and no file is a statement, so Agree.
    expect(votableCards(spec).map((c) => `${c.id}:${c.judge}`)).toEqual(['c1:agree', 'c2:pace', 'c3:look', 'c5:agree']);
    expect(judgeAnswers(spec, 'agree')).toEqual(['exactly', 'agree', 'partly', 'disagree']);
    expect(judgeAnswers(spec, 'pace')).toEqual(['slower', 'right', 'faster']);
    expect(judgeAnswers({ meta: {} }, 'fork')).toEqual(['a', 'both', 'b']);
    // An unknown judge answers with Look's set (SETS[it.judge] || SETS.look).
    expect(judgeAnswers({}, 'nope')).toEqual(['love', 'maybe', 'no']);
  });

  it('uses the configured judge or the default for the card type', () => {
    const s2 = { meta: { title: 'B' }, judges: { pace: { votes: [['slower', 'Too fast', 'pick'], ['right', 'About right', 'mid'], ['faster', 'Push', 'pick']], prompt: 'How fast?' }, big: { votes: [['a', 'A', 'pos'], ['b', 'B', 'mid'], ['c', 'C', 'mid'], ['d', 'D', 'neg']] } },
      sections: [{ judge: 'keep', families: [{ judge: 'right', items: [{ id: 'x', judge: 'vibes', file: 'a.png' }, { id: 'y', file: 'b.png' }, { id: 'z', judge: 'big' }] }, { items: [{ id: 'w', file: 'c.png' }, { id: 'p', judge: 'pace' }] }] }] };
    // An unknown item judge falls to the family's; a section's judge is not read; a four-answer judge of its own is
    // not taken on a three-answer board.
    expect(votableCards(s2).map((c) => `${c.id}:${c.judge}`)).toEqual(['x:right', 'y:right', 'z:right', 'w:look', 'p:pace']);
    expect(judgePrompt(s2, 'pace')).toBe('How fast?');
    expect(judgePrompt(s2, 'right')).toBe('Is this right?');
    expect(judgePrompt(s2, 'nope')).toBe('Your call?');
  });
});

describe('answers', () => {
  const card = (judge: string): BoardCardView => ({ id: 'c', n: 1, judge, answers: [], title: 't', sitting: 1, vote: null, note: null, pins: [], votedAt: null });
  it('maps answers to swipe directions as the engine does', () => {
    const three = answersFor({ meta: {} }, card('agree'));
    expect(three.answers).toEqual([{ dir: 'right', label: 'Agree', tone: 'yes' }, { dir: 'up', label: 'Partly', tone: 'mixed' }, { dir: 'left', label: 'Disagree', tone: 'no' }]);
    expect(three.valueOf('right')).toBe('agree');
    const four = answersFor({ meta: { answers: 4 } }, card('look'));
    expect(four.answers.map((a) => [a.dir, a.label, a.tone])).toEqual([['up', 'Love', 'love'], ['right', 'Like', 'yes'], ['down', 'Mixed', 'mixed'], ['left', 'Dislike', 'no']]);
    const threeOnFour = answersFor({ meta: { answers: 4 } }, card('keep'));
    expect(threeOnFour.answers.map((a) => a.dir)).toEqual(['right', 'down', 'left']);
    const own = answersFor({ meta: {}, judges: { pace: { votes: [['slower', 'Too fast', 'pick'], ['right', 'About right', 'mid'], ['faster', 'Push faster', 'pick']] } } }, card('pace'));
    expect(own.answers.map((a) => a.label)).toEqual(['Too fast', 'About right', 'Push faster']);
  });});

describe('faces', () => {
  it('draws a picture card and a statement card from the board JSON', () => {
    const board: BoardView = {
      boardId: 'b 1', title: 'B', summary: null, host: null, agent: null, cards: 2, voted: 0, createdAt: '', updatedAt: '', project: null, lastVoteAt: null, voterId: 'robin',
      sitting: 1, sittings: 1, waiting: 2, later: 0, next: null, fresh: null, change: null, openedAt: null,
      cardList: [
        { id: 'p', n: 1, judge: 'look', answers: [], title: 'Clouds', sitting: 1, vote: null, note: null, pins: [], votedAt: null },
        { id: 's', n: 2, judge: 'agree', answers: [], title: null, sitting: 1, vote: null, note: null, pins: [], votedAt: null },
      ],
      spec: { meta: { title: 'B' }, sections: [{ title: 'Sky', families: [{ name: 'Clouds', why: 'Soft edges.', items: [
        { id: 'p', kind: 'image', file: 'img/a b.png', title: 'Clouds', alt: 'A cloud' },
        { id: 's', kind: 'statement', statement: 'Less is more' },
      ] }] }] },
    };
    const f = faces(board);
    expect(f.get('p')).toMatchObject({ kind: 'image', section: 'Clouds', prompt: 'Judge the look', picture: { url: '/api/boards/b%201/files/img/a%20b.png', alt: 'A cloud' }, about: { heading: 'About Clouds', text: 'Soft edges.' } });
    expect(f.get('s')).toMatchObject({ kind: 'statement', title: 'Less is more', prompt: 'Agree?' });
  });
});

describe('A or B cards', () => {
  const card = (judge: string): Pick<BoardCardView, 'judge'> => ({ judge });
  it('draws A and B as their letters in the accent, and the middle answer as Both or neither', () => {
    const three = answersFor({ meta: {} }, card('fork'));
    expect(three.answers).toEqual([{ dir: 'right', label: 'A', tone: 'pick', letter: 'A' }, { dir: 'up', label: 'Both or neither', tone: 'mixed' }, { dir: 'left', label: 'B', tone: 'pick', letter: 'B' }]);
    const onFour = answersFor({ meta: { answers: 4 } }, card('fork'));
    expect(onFour.answers.map((a) => a.dir)).toEqual(['right', 'down', 'left']);
  });
  it('gives a pick with a longer word an arrow, and an answer with no role its side\'s color', () => {
    const pace = answersFor({ meta: {}, judges: { pace: { votes: [['slower', 'Too fast', 'pick'], ['right', 'About right', 'mid'], ['faster', 'Push faster', 'pick']] } } }, card('pace'));
    expect(pace.answers.map((a) => [a.tone, a.letter])).toEqual([['pick', undefined], ['mixed', undefined], ['pick', undefined]]);
    const avoid = answersFor({ meta: {} }, card('avoid'));
    expect(avoid.answers.map((a) => a.tone)).toEqual(['yes', 'mixed', 'no']);
  });
  it('reads both sides of a pair card', () => {
    const board: BoardView = {
      boardId: 'b', title: 'B', summary: null, host: null, agent: null, cards: 1, voted: 0, createdAt: '', updatedAt: '', project: null, lastVoteAt: null, voterId: null,
      sitting: 1, sittings: 1, waiting: 1, later: 0, next: null, fresh: null, change: null, openedAt: null,
      cardList: [{ id: 'p', n: 17, judge: 'fork', answers: [], title: null, sitting: 1, vote: null, note: null, pins: [], votedAt: null }],
      spec: { meta: { title: 'B' }, sections: [{ families: [{ name: 'Either or', items: [{ id: 'p', kind: 'pair', a: { label: 'Book a class', sub: 'button text' }, b: { label: 'Round', file: 'img/b.png' } }] }] }] },
    };
    expect(faces(board).get('p')).toMatchObject({ kind: 'pair', section: 'Either or', prompt: 'A or B?', pair: { a: { label: 'Book a class', sub: 'button text' }, b: { label: 'Round', picture: { url: '/api/boards/b/files/img/b.png', alt: 'Round' } } } });
  });
});

describe('board rounds', () => {
  it('holds the open round only', () => {
    const c = (id: string, sitting: number): BoardCardView => ({ id, n: null, judge: 'look', answers: [], title: null, sitting, vote: null, note: null, pins: [], votedAt: null });
    const board = { sitting: 2, cardList: [c('a', 1), c('b', 2), c('c', 2), c('d', 3)] } as BoardView;
    expect(roundOf(board).map((x) => x.id)).toEqual(['b', 'c']);
  });
});

describe('card details', () => {
  it('carries every field the agent wrote, in the drawer\'s words', () => {
    const board: BoardView = {
      boardId: 'b', title: 'B', summary: null, host: null, agent: null, cards: 2, voted: 0, createdAt: '', updatedAt: '', project: null, lastVoteAt: null, voterId: null,
      sitting: 1, sittings: 1, waiting: 2, later: 0, next: null, fresh: null, change: null, openedAt: null,
      cardList: [
        { id: 'p', n: 1, judge: 'look', answers: [], title: 'Cloud', sitting: 1, vote: null, note: null, pins: [], votedAt: null },
        { id: 's', n: 2, judge: 'agree', answers: [], title: 'Price first', sitting: 1, vote: null, note: null, pins: [], votedAt: null },
      ],
      spec: { meta: { title: 'B' }, sections: [{ families: [{ name: 'Clouds', items: [
        {
          id: 'p', kind: 'image', file: 'a.png', title: 'Cloud', desc: 'Three arcs.', credit: 'Tidepool', year: 2026, fonts: ['Inter', 'SF Pro'], tags: ['icon', 'warm'], capture: 'iPhone',
          live: 'https://www.tidepool.example/x', src: 'not a url', palette: [{ hex: '#675621', name: 'Olive', role: 'ground' }, { hex: '#fff5da' }], familiar: 'Weather apps.',
          praise: [{ text: 'Reads at a glance.', who: 'Robin', date: 'Nov 28' }, { text: 'Counterpoint: too close to a menu.', url: 'https://example.com' }, { text: 'c' }, { text: 'd' }, { text: 'e' }],
          why: 'The warmest one.',
        },
        { id: 's', kind: 'statement', title: 'Price first', statement: 'People book faster with the price up front.' },
      ] }] }] },
    };
    const f = faces(board);
    expect(f.get('p')?.details).toEqual({
      desc: 'Three arcs.',
      facts: [
        { label: 'By', value: 'Tidepool · 2026' }, { label: 'Type', value: 'Inter, SF Pro' }, { label: 'Tags', value: 'icon · warm' }, { label: 'Capture', value: 'iPhone' },
        { label: 'View it live', value: 'tidepool.example ↗', href: 'https://www.tidepool.example/x' }, { label: 'Source', value: 'Open ↗', href: 'not a url' },
      ],
      palette: { heading: 'Palette pulled from it', colors: [{ hex: '#675621', name: 'Olive', note: '#675621 · ground' }, { hex: '#fff5da', name: '#FFF5DA', note: '#FFF5DA' }] },
      familiar: 'Weather apps.',
      praise: [{ text: 'Reads at a glance.', counter: false, by: 'Robin, Nov 28' }, { text: 'too close to a menu.', counter: true, href: 'https://example.com' }, { text: 'c', counter: false }, { text: 'd', counter: false }],
      why: 'The warmest one.',
    });
    expect(f.get('s')).toMatchObject({ title: 'Price first', statement: 'People book faster with the price up front.', details: { sub: 'Price first' } });
  });
});

describe('visible changes after a board update', () => {
  const spec = (items: Record<string, unknown>[], sections = ['s']) => ({ sections: sections.map((id, i) => ({ id, families: [{ items: i === 0 ? items : [] }] })) });
  it('counts cards added, changed and removed, and new sections; predictions and numbers are not changes', () => {
    const a = spec([{ id: 'c1', title: 'One', n: 1 }, { id: 'c2', title: 'Two', palette: [{ hex: '#000', name: 'Ink' }] }]);
    expect(cardsChange(cardsMark(a), cardsMark(spec([{ n: 7, title: 'One', id: 'c1', call: { v: 'agree' } }, { id: 'c2', palette: [{ name: 'Ink', hex: '#000' }], title: 'Two' }])))).toBeNull();
    expect(cardsChange(cardsMark(a), cardsMark(spec([{ id: 'c1', title: 'One!' }, { id: 'c3', title: 'Three' }], ['s', 't'])))).toEqual({ added: 1, changed: 1, removed: 1, sections: 1 });
  });
  it('marks a board new until the first answer and updated after changes since the latest visit or vote', () => {
    const change = { at: '2026-12-02T10:00:00.000Z' };
    expect(boardFresh({ cards: 3, voted: 0, change })).toBe('new');
    expect(boardFresh({ cards: 3, voted: 1, lastVoteAt: '2026-12-02T09:00:00.000Z', change })).toBe('updated');
    expect(boardFresh({ cards: 3, voted: 1, lastVoteAt: '2026-12-02T09:00:00.000Z', openedAt: '2026-12-02T11:00:00.000Z', change })).toBeNull();
    expect(boardFresh({ cards: 3, voted: 1 })).toBeNull();
  });
});

describe('the end of a round', () => {
  const c = (id: string, n: number): BoardCardView => ({ id, n, judge: 'agree', answers: [], title: null, sitting: 1, vote: null, note: null, pins: [], votedAt: null });
  const cards = [c('a', 1), c('b', 2), c('d', 3), c('e', 4)];
  const board: BoardView = {
    boardId: 'b', title: 'B', summary: null, host: null, agent: null, cards: 4, voted: 3, createdAt: '', updatedAt: '', project: null, lastVoteAt: null, voterId: 'robin',
    sitting: 1, sittings: 1, waiting: 1, later: 0, next: null, fresh: null, change: null, openedAt: null, cardList: cards,
    spec: { meta: { title: 'B', agent: 'codex-cli' }, sections: [{ id: 's', kicker: 'Today', families: [{ judge: 'agree', items: [
      { id: 'a', statement: 'A', call: { v: 'agree' } }, { id: 'b', statement: 'B', call: { v: 'agree' } }, { id: 'd', statement: 'D', call: { v: 'agree' } }, { id: 'e', statement: 'E', call: { v: 'agree' } },
    ] }] }] },
  };
  const votes = new Map([['a', 'agree'], ['b', 'partly'], ['d', 'disagree']]);
  it('counts, colors each square, and keeps the predictions sealed until shown', () => {
    const sealed = endOf(board, cards, votes, new Map([['b', 'leaning yes']]), false);
    expect(sealed).toMatchObject({ total: 4, done: 3, notes: 1, agent: 'Codex', calls: { revealed: false, rated: 3, same: 1, near: 2 } });
    expect(sealed.squares.map((q) => q.tone)).toEqual(['yes', 'mixed', 'no', null]);
    expect(sealed.squares.some((q) => q.mark)).toBe(false);
    expect(sealed.key.map((k) => k.word)).toEqual(['Agree', 'Partly', 'Disagree', 'No answer']);
    // One more pass: the card with no answer; the middle answer has a note, so it stays out.
    expect(sealed.pass.map((p) => p.id)).toEqual(['e']);
  });
  it('marks the misses once shown, near and far, with a ring per section', () => {
    const shown = endOf(board, cards, votes, new Map(), true);
    expect(shown.squares.map((q) => q.mark ?? '')).toEqual(['', 'near', 'far', '']);
    expect(shown.calls?.rings).toEqual([{ label: 'Today', matched: 1, of: 3, hue: 0 }]);
    expect(shown.key.slice(-2).map((k) => k.word)).toEqual(['Codex one answer away', 'Codex further off']);
    expect(shown.pass.map((p) => p.id)).toEqual(['b', 'e']);
  });
  it('shows no prediction to a voter meta.callsFor leaves out', () => {
    const other = { ...board, spec: { ...board.spec, meta: { title: 'B', callsFor: ['alex'] } } };
    expect(endOf(other, cards, votes, new Map(), true).calls).toBeNull();
  });
});

describe('Results', () => {
  const c = (id: string, n: number): BoardCardView => ({ id, n, judge: 'agree', answers: [], title: null, sitting: 1, vote: null, note: null, pins: [], votedAt: null });
  const cards = [c('a', 1), c('b', 2), c('e', 3)];
  const board: BoardView = {
    boardId: 'b', title: 'B', summary: null, host: null, agent: null, cards: 3, voted: 2, createdAt: '', updatedAt: '', project: null, lastVoteAt: null, voterId: 'robin',
    sitting: 1, sittings: 1, waiting: 1, later: 0, next: null, fresh: null, change: null, openedAt: null, cardList: cards,
    spec: { meta: { title: 'B' }, sections: [{ families: [{ judge: 'agree', items: [
      { id: 'a', statement: 'Alpha', call: { v: 'agree', why: 'Plain.' } }, { id: 'b', statement: 'Beta', call: { v: 'agree' } }, { id: 'e', statement: 'Eta', call: { v: 'agree' } },
    ] }] }] },
  };
  const votes = new Map([['a', 'agree'], ['b', 'partly']]);
  it('lists every card with its answer and pins, and keeps the predictions sealed until shown', () => {
    const sealed = resultsOf(board, cards, votes, new Map([['b', [{}, {}]]]), false);
    expect(sealed.heading).toBe('2 of 3 answered');
    expect(sealed.rows.map((r) => [r.title, r.pins, r.answer?.label ?? null])).toEqual([['Alpha', 0, 'Agree'], ['Beta', 2, 'Partly'], ['Eta', 0, null]]);
    expect(sealed.calls).toEqual({ sealed: true, text: 'Claude predicted the answer on 3 cards before anyone voted. Showing them reveals the predictions only on cards you answered: 2 so far.' });
    const shown = resultsOf(board, cards, votes, new Map(), true);
    expect(shown.calls).toMatchObject({ sealed: false, figures: [{ value: '50%', words: 'same as Claude' }, { value: '100%' }, { value: '2', words: 'answered cards with a prediction' }] });
    expect(shown.calls && !shown.calls.sealed ? shown.calls.rows.map((r) => [r.title, r.same, r.why ?? null]) : []).toEqual([['Alpha', true, 'Plain.'], ['Beta', false, null]]);
  });
});

describe('assigning a card to a round', () => {
  it('takes the card\'s own, else its family\'s, else its section\'s, else 1; meta.sitting is not a card\'s round', () => {
    const spec = { meta: { title: 'B', sitting: 2 }, sections: [
      { sitting: 2, families: [{ items: [{ id: 'a' }, { id: 'b', sitting: 3 }] }, { sitting: 4, items: [{ id: 'c' }] }] },
      { families: [{ items: [{ id: 'd' }, { id: 'e', sitting: 0 }] }] },
    ] };
    expect(votableCards(spec).map((c) => `${c.id}:${c.sitting}`)).toEqual(['a:2', 'b:3', 'c:4', 'd:1', 'e:1']);
    expect(cardSitting({ sitting: 2.7 }, {}, {})).toBe(2);
  });
});

describe('the board bar title', () => {
  it('uses meta.title for the board header and falls back to the manifest title', () => {
    expect(barTitle({ spec: { meta: { title: 'Twelve ways Dropsheet could look' } }, title: 'Dropsheet directions (Oct 20)' })).toBe('Twelve ways Dropsheet could look');
    expect(barTitle({ spec: { meta: { title: '  ' } }, title: 'Dropsheet directions (Oct 20)' })).toBe('Dropsheet directions (Oct 20)');
    expect(barTitle({ spec: {}, title: 'Dropsheet directions (Oct 20)' })).toBe('Dropsheet directions (Oct 20)');
  });
});
