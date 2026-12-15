// A board upload adds a feed card and seals calls in the board JSON. Agents can also submit predictions with odds.

import { commit } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;

const BOARD = { meta: { title: 'Ship the search bar?', description: 'Two calls to make', voterMode: 'solo', agent: 'Claude' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'Ship it this week', call: { v: 'agree', why: 'The owner requested it', odds: { agree: 0.6, partly: 0.3, disagree: 0.1 } } },
  { id: 'c2', n: 2, title: 'Wait a day', call: { v: 'disagree' } },
] }] }] };

describe('a board put', () => {
  it('adds a feed card and updates it in place on a rebuild', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD });
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect(feed.items).toMatchObject([{ key: 'post:mac/boards/board-b1', title: 'Ship the search bar?', summary: 'Two calls to make', agent: 'Claude', needsYou: false, blocks: [{ type: 'board', boardId: 'b1', cards: 2 }] }]);
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: { ...BOARD, meta: { ...BOARD.meta, title: 'Ship the search bar, round 2' } } });
    const again = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect((again.items as Json[]).map((p) => [p.key, p.title])).toEqual([['post:mac/boards/board-b1', 'Ship the search bar, round 2']]);
  });

  it('keys the feed card by the put\'s workspace, so a re-put of an imported board updates its card', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    // A card made before the rename: post deck-b1 in the folder's workspace. A re-put updates it and keeps its id.
    commit(t.folder.db, [{ type: 'post.put', ownerId: t.owner.userId, actor: 'machine:mac', auth: 'legacy', source: 'cli', origin: { host: 'mac', workspace: 'kiln-3f2a1c' }, payload: {
      item: { type: 'post', host: 'mac', workspace: 'kiln-3f2a1c', id: 'deck-b1' }, title: 'The first round', status: 'fyi', blocks: [{ type: 'board', boardId: 'b1', cards: 2 }],
    } }]);
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD, workspace: 'kiln-3f2a1c' });
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect((feed.items as Json[]).map((p) => [p.key, p.title])).toEqual([['post:mac/kiln-3f2a1c/deck-b1', 'Ship the search bar?']]);
  });

  it('keeps one card per board on a re-put from another workspace, keeps the summary a re-put leaves out, and answers the board\'s page', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    const first = await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: BOARD, workspace: 'kiln-3f2a1c' });
    expect(await body(first)).toMatchObject({ ok: true, boardId: 'b2', url: '/taste/b2/' });
    // Another checkout of the repo, and no description this time.
    const meta = { ...BOARD.meta, title: 'Ship the search bar, round 2' } as Record<string, unknown>;
    delete meta.description;
    expect((await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: { ...BOARD, meta }, workspace: 'kiln-9c0d7e' })).status).toBe(200);
    const feed = await body(await t.req('GET', '/api/feed', t.asUser()));
    expect((feed.items as Json[]).filter((i) => i.id === 'board-b2').map((i) => [i.workspace, i.title])).toEqual([['kiln-3f2a1c', 'Ship the search bar, round 2']]);
    const board = await body(await t.req('GET', '/api/boards', t.asUser()));
    expect((board.boards as Json[]).find((b) => b.boardId === 'b2')).toMatchObject({ title: 'Ship the search bar, round 2', summary: 'Two calls to make' });
    // A description on a later put replaces it.
    await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: { ...BOARD, meta: { ...BOARD.meta, description: 'One call left' } } });
    expect(((await body(await t.req('GET', '/api/boards', t.asUser()))).boards as Json[]).find((b) => b.boardId === 'b2')).toMatchObject({ summary: 'One call left' });
  });

  it('seals the calls in its JSON, with odds when a call has them, once per wording', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD });
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD });
    const rows = t.folder.db.prepare('SELECT card_id, predictor, pick, odds, why, source FROM predictions ORDER BY card_id').all();
    expect(rows).toEqual([
      { card_id: 'c1', predictor: 'Claude', pick: 'agree', odds: JSON.stringify({ agree: 0.6, partly: 0.3, disagree: 0.1 }), why: 'The owner requested it', source: 'api' },
      { card_id: 'c2', predictor: 'Claude', pick: 'disagree', odds: '{}', why: null, source: 'api' },
    ]);
    // A call whose odds name something that is not an answer keeps only its pick.
    const bad = { ...BOARD, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c3', n: 3, title: 'Odd odds', call: { v: 'agree', odds: { yes: 1 } } }] }] }] };
    await t.req('PUT', '/api/boards/b2', t.asToken(token), { spec: bad });
    expect(t.folder.db.prepare(`SELECT odds FROM predictions WHERE board_id = 'b2'`).get()).toEqual({ odds: '{}' });
  });
});

describe('sealing predictions', () => {
  it('takes odds over every answer of a card, picks the likeliest, and names the wording', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD });
    const r = await t.req('PUT', '/api/boards/b1/predictions', t.asToken(token), { predictor: 'calibrator', predictions: [
      { cardId: 'c1', odds: { agree: 0.2, partly: 0.5, disagree: 0.3 }, why: 'The voter is unsure about timing', contextRef: { cards: ['b0/c9'] } },
    ] });
    expect(await body(r)).toMatchObject({ ok: true, boardId: 'b1', predictor: 'calibrator', sealed: 1, afterVote: [] });
    // Keep predictions made after a vote and flag them so scores can exclude them.
    await t.req('PUT', '/api/boards/b1/votes/c2', t.asUser(), { v: 'disagree' });
    const late = await body(await t.req('PUT', '/api/boards/b1/predictions', t.asToken(token), { predictor: 'calibrator', predictions: [{ cardId: 'c2', odds: { agree: 0.1, partly: 0.1, disagree: 0.8 } }] }));
    expect(late).toMatchObject({ sealed: 1, afterVote: ['c2'] });
    const row = t.folder.db.prepare(`SELECT p.pick, p.odds, p.card_rev = c.rev AS same_rev, p.context_ref FROM predictions p JOIN board_cards c USING (owner_id, board_id, card_id) WHERE p.predictor = 'calibrator'`).get();
    expect(row).toEqual({ pick: 'partly', odds: JSON.stringify({ agree: 0.2, partly: 0.5, disagree: 0.3 }), same_rev: 1, context_ref: JSON.stringify({ cards: ['b0/c9'] }) });
    const bad = await t.req('PUT', '/api/boards/b1/predictions', t.asToken(token), { predictions: [
      { cardId: 'c1', odds: { agree: 0.5, partly: 0.4 } }, { cardId: 'c2', odds: { agree: 0.5, partly: 0.2, disagree: 0.2 } }, { cardId: 'zz', odds: { agree: 1 } },
    ] });
    expect(bad.status).toBe(400);
    expect((await body(bad)).errors).toEqual([
      "predictions[0] (c1): odds need exactly the card's answers agree, partly, disagree; missing: disagree",
      'predictions[1] (c2): odds sum to 0.9, not 1',
      'predictions[2]: no votable card zz on this board',
    ]);
    expect((await t.req('PUT', '/api/boards/b1/predictions', t.asUser(), { predictions: [{ cardId: 'c1', odds: { agree: 1, partly: 0, disagree: 0 } }] })).status).toBe(403);
    expect((await t.req('PUT', '/api/boards/b1/predictions', t.asToken(await t.issue('vm')), { predictions: [{ cardId: 'c1', odds: { agree: 1, partly: 0, disagree: 0 } }] })).status).toBe(403);
  });
});
