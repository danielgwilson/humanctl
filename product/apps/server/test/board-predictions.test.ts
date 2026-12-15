// The board view carries predictions sealed through the API, per predictor, so the page shows them as it shows a
// board JSON's `call`. Each test runs its own server in process with a temp data folder.

import { describe, expect, it } from 'vitest';

import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const body = async (r: Response): Promise<Json> => (await r.json()) as Json;
const SPEC = { meta: { title: 'Claims', agent: 'Claude' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [
  { id: 'c1', n: 1, title: 'One', call: { v: 'agree' } }, { id: 'c2', n: 2, title: 'Two' }, { id: 'c3', n: 3, title: 'Three' },
] }] }] };

describe('predictions in the board view', () => {
  it('shows each predictor\'s latest pick per card, including predictions updated after the vote', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/b', t.asToken(token), { spec: SPEC });
    const seal = (predictor: string, cardId: string, odds: Record<string, number>, why?: string) =>
      t.req('PUT', '/api/boards/b/predictions', t.asToken(token), { predictor, predictions: [{ cardId, odds, ...(why ? { why } : {}) }] });
    await seal('Codex', 'c1', { agree: 0.2, partly: 0.7, disagree: 0.1 }, 'Hedges on scope');
    await seal('Codex', 'c2', { agree: 0.6, partly: 0.3, disagree: 0.1 });
    await seal('Codex', 'c2', { agree: 0.1, partly: 0.1, disagree: 0.8 });
    await t.req('PUT', '/api/boards/b/votes/c3', t.asUser(), { v: 'agree' });
    await seal('Codex', 'c3', { agree: 0.9, partly: 0.05, disagree: 0.05 });
    await seal('Claude', 'c2', { agree: 0.1, partly: 0.8, disagree: 0.1 });
    const view = await body(await t.req('GET', '/api/boards/b', t.asUser()));
    // The board JSON's call is sealed at the put under meta.agent, so Claude comes first with it.
    expect(view.predictions).toEqual([
      { predictor: 'Claude', calls: { c1: { v: 'agree' }, c2: { v: 'partly' } } },
      { predictor: 'Codex', calls: { c1: { v: 'partly', why: 'Hedges on scope' }, c2: { v: 'disagree' }, c3: { v: 'agree' } } },
    ]);
  });

  it('keeps a shared set from a voter meta.callsFor leaves out', async () => {
    const t = testApp();
    const token = await t.issue('mac');
    await t.req('PUT', '/api/boards/k', t.asToken(token), { spec: { ...SPEC, meta: { ...SPEC.meta, callsFor: ['kelley'] } } });
    await t.req('PUT', '/api/boards/k/predictions', t.asToken(token), { predictor: 'Codex', predictions: [{ cardId: 'c2', odds: { agree: 0.6, partly: 0.3, disagree: 0.1 } }] });
    expect((await body(await t.req('GET', '/api/boards/k', t.asUser()))).predictions).toEqual([]);
  });
});
