import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { BoardSpec, fileBlocks, judgeAnswers, openApiDocument, readSse, storedStatus, validatePost, votableCards, wireOf } from '../src/index.ts';

describe('the progress block', () => {
  const ok = (done: number, total: number) => validatePost({ title: 'p', blocks: [{ type: 'progress', done, total }] }).ok;
  it('takes any positive whole total and refuses done over total', () => {
    expect(ok(312, 1200)).toBe(true);
    expect(ok(0, 1_000_000)).toBe(true);
    expect(ok(5, 0)).toBe(false);
    expect(ok(6, 5)).toBe(false);
  });
});

describe('the post format', () => {
  it('accepts human project names while keeping them to one short line', () => {
    const check = (project: string) => validatePost({ title: 'Welcome', project, blocks: [{ type: 'text', text: 'Choose a host' }] });
    expect(check('Cookbook Club')).toMatchObject({ ok: true, post: { project: 'Cookbook Club' } });
    expect(check('club-01').ok).toBe(true);
    expect(check('書籍の会').ok).toBe(true);
    expect(check('one\ntwo').ok).toBe(false);
    expect(check('x'.repeat(65)).ok).toBe(false);
  });

  it('accepts the guide\'s example and derives its status', () => {
    const r = validatePost({ title: 'Which chart for weekly totals?', blocks: [
      { type: 'text', text: 'The weekly view needs one chart type.' },
      { type: 'choices', question: 'Which chart?', options: [{ id: 'bars', label: 'Bars' }, { id: 'line', label: 'Line' }], recommended: 'bars', why: 'It matches the daily chart.' },
    ] });
    expect(r.ok).toBe(true);
    if (r.ok) { expect(storedStatus(r.post)).toBe('review'); expect(fileBlocks(r.post)).toEqual([]); }
  });

  it('takes each of a choices block\'s reason fields alone, as today\'s ask flags did', () => {
    const opts = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
    const ok = (extra: Record<string, unknown>) => validatePost({ title: 'Pick one?', blocks: [{ type: 'choices', question: 'Which?', options: opts, ...extra }] }).ok;
    expect(ok({ recommended: 'b' })).toBe(true);
    expect(ok({ why: 'it is smaller' })).toBe(true);
    expect(ok({ recommended: 'b', why: 'it is smaller', unblocks: 'the release', whyNow: 'the window closes Friday', ifIgnored: 'it ships as is' })).toBe(true);
    expect(ok({ unblocks: 'x'.repeat(300) })).toBe(true);
    expect(ok({ unblocks: 'x'.repeat(301) })).toBe(false);
    expect(ok({ whyNow: 'x'.repeat(301) })).toBe(false);
    expect(ok({ ifIgnored: 'x'.repeat(301) })).toBe(false);
    expect(ok({ recommended: 'c' })).toBe(false);
  });

  it('takes a choices block up to today\'s limits: a 4000-character question, 1 to 12 options, labels to 120, descriptions to 400', () => {
    const opt = (i: number, label = `Option ${i}`, description?: string) => ({ id: `o${i}`, label, ...(description !== undefined ? { description } : {}) });
    const ok = (question: string, options: unknown[]) => validatePost({ title: 'Pick one?', blocks: [{ type: 'choices', question, options }] }).ok;
    const two = [opt(1), opt(2)];
    expect(ok('q'.repeat(4000), two)).toBe(true);
    expect(ok('q'.repeat(4001), two)).toBe(false);
    expect(ok('Which?', [opt(1)])).toBe(true);
    expect(ok('Which?', Array.from({ length: 12 }, (_, i) => opt(i)))).toBe(true);
    expect(ok('Which?', Array.from({ length: 13 }, (_, i) => opt(i)))).toBe(false);
    expect(ok('Which?', [])).toBe(false);
    expect(ok('Which?', [opt(1, 'l'.repeat(120)), opt(2)])).toBe(true);
    expect(ok('Which?', [opt(1, 'l'.repeat(121)), opt(2)])).toBe(false);
    expect(ok('Which?', [opt(1, 'A', 'd'.repeat(400)), opt(2)])).toBe(true);
    expect(ok('Which?', [opt(1, 'A', 'd'.repeat(401)), opt(2)])).toBe(false);
    // Today's --escalation, up to 16.
    const esc = (escalation: string) => validatePost({ title: 'Pick one?', blocks: [{ type: 'choices', question: 'Which?', options: two, escalation }] }).ok;
    expect([esc('block'), esc('x'.repeat(16)), esc('x'.repeat(17))]).toEqual([true, true, false]);
  });

  it('names every problem with where it is', () => {
    const r = validatePost({ title: '', blocks: [{ type: 'chart', unit: 'runs', values: [1] }, { type: 'nope' }, { type: 'text', text: 'x', extra: 1 }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.startsWith('post: title'))).toBe(true);
      expect(r.errors.some((e) => e.startsWith('blocks[0] (chart): values needs 2 to 31'))).toBe(true);
      expect(r.errors.some((e) => e.includes('"nope" is not a block type'))).toBe(true);
      expect(r.errors.some((e) => e.includes('unknown field "extra"'))).toBe(true);
    }
  });

  it('takes chart values under zero, and any finite number only (issue #243)', () => {
    const chart = (values: unknown[]) => validatePost({ title: 'Errors against the day before', blocks: [{ type: 'chart', unit: 'errors', values }] }).ok;
    expect([chart([3, -2, 5]), chart([-1.5, -0.25]), chart([0, 0]), chart([1, Number.NaN]), chart([1, 'x'])]).toEqual([true, true, true, false, false]);
  });

  it('marks blocks that need an upload', () => {
    const r = validatePost({ title: 'Shot of the page', blocks: [{ type: 'image', path: '/tmp/a.png' }] });
    expect(r.ok && fileBlocks(r.post)).toEqual(['image']);
  });
});

describe('boards', () => {
  const spec = { meta: { title: 'B', answers: 4 }, sections: [{ id: 's', families: [
    { id: 'f', judge: 'agree', items: [{ id: 'c1' }, { id: 'c2', judge: 'pace' }] },
    { id: 'g', items: [{ id: 'c3', kind: 'pair' }, { id: 'c4', kind: 'placeholder' }, { id: 'c5' }] },
  ] }], judges: { pace: { votes: [['slower', 'Too fast', 'pick'], ['right', 'About right', 'mid'], ['faster', 'Push', 'pick']] } } };

  it('reads each card\'s judge and answers through packages/board', () => {
    const cards = votableCards(spec);
    expect(cards.map((c) => `${c.id}:${c.judge}`)).toEqual(['c1:agree', 'c2:pace', 'c3:look', 'c5:agree']);
    expect(judgeAnswers(spec, 'agree')).toEqual(['exactly', 'agree', 'partly', 'disagree']);
    expect(judgeAnswers(spec, 'pace')).toEqual(['slower', 'right', 'faster']);
    expect(judgeAnswers({ meta: {} }, 'fork')).toEqual(['a', 'both', 'b']);
    expect(judgeAnswers({}, 'nope')).toEqual(['love', 'maybe', 'no']);
    expect(BoardSpec.safeParse(spec).success).toBe(true);
  });

  it('takes a board with no cards or an unknown judge, as today, refuses a repeated card id, and keeps unknown keys', () => {
    expect(BoardSpec.safeParse({ meta: { title: 'B' }, sections: [{ families: [{ items: [] }] }] }).success).toBe(true);
    expect(BoardSpec.safeParse({ meta: { title: 'B' }, sections: [{ families: [{ items: [{ id: 'a' }, { id: 'a' }] }] }] }).success).toBe(false);
    const vibes = { meta: { title: 'B' }, sections: [{ families: [{ judge: 'vibes', items: [{ id: 'a', file: 'img/a.jpg' }] }] }] };
    expect(BoardSpec.safeParse(vibes).success).toBe(true);
    // An unknown judge is drawn with Look's answers, as the engine reads it (SETS[judge] || SETS.look).
    expect(judgeAnswers(vibes, votableCards(vibes)[0]!.judge)).toEqual(judgeAnswers(vibes, 'look'));
    const kept = BoardSpec.parse({ meta: { title: 'B', eyebrow: 'E' }, axes: [], sections: [{ families: [{ items: [{ id: 'a', file: 'img/a.jpg' }] }] }] });
    expect(kept).toMatchObject({ meta: { eyebrow: 'E' }, axes: [], sections: [{ families: [{ items: [{ file: 'img/a.jpg' }] }] }] });
  });
});

describe('the contract files', () => {
  it('openapi.json is what the routes emit', () => {
    const file = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'openapi.json'), 'utf8')) as unknown;
    expect(file, 'run: npm run openapi -w @humanctl/api').toEqual(JSON.parse(JSON.stringify(openApiDocument())));
  });

  it('reads the wire number from the client header', () => {
    expect(wireOf('cli/0.1.0 wire/1')).toBe(1);
    expect(wireOf('page')).toBeNull();
    expect(wireOf(undefined)).toBeNull();
  });

  it('reads server-sent events across chunk boundaries', async () => {
    const chunks = [': ping\n\nevent: vo', 'te\nid: 7\ndata: {"v":"agree"}\n\n', 'event: done\ndata: {}\n\n'];
    const body = new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } });
    const got = [];
    for await (const m of readSse(body)) got.push(m);
    expect(got).toEqual([{ event: 'vote', data: '{"v":"agree"}', id: '7' }, { event: 'done', data: '{}', id: null }]);
  });

  it('reports a ping-only chunk to onBytes, with no message', async () => {
    const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode(': ping\n\n')); c.enqueue(new TextEncoder().encode(': ping\n\n')); c.close(); } });
    let heard = 0; const got = [];
    for await (const m of readSse(body, () => { heard += 1; })) got.push(m);
    expect({ heard, got }).toEqual({ heard: 2, got: [] });
  });
});

describe('board files', () => {
  it("refuses today's limits and nothing under them", async () => {
    const { boardFileRefusal, BOARD_FILE_MAX_BYTES, BOARD_MAX_BYTES, BOARD_MAX_FILES } = await import('../src/index.ts');
    expect(boardFileRefusal({ files: 0, bytes: 0, replacedBytes: null, size: 1 })).toBeNull();
    expect(boardFileRefusal({ files: 0, bytes: 0, replacedBytes: null, size: 0 })).toBe('the file is empty');
    expect(boardFileRefusal({ files: 0, bytes: 0, replacedBytes: null, size: BOARD_FILE_MAX_BYTES + 1 })).toMatch(/at most 16777216 \(16 MB\)/);
    expect(boardFileRefusal({ files: BOARD_MAX_FILES, bytes: 0, replacedBytes: null, size: 1 })).toMatch(/at most 4000/);
    // Replacing a file at a path it already holds adds no file.
    expect(boardFileRefusal({ files: BOARD_MAX_FILES, bytes: 10, replacedBytes: 10, size: 5 })).toBeNull();
    expect(boardFileRefusal({ files: 1, bytes: BOARD_MAX_BYTES - 10, replacedBytes: null, size: 11 })).toMatch(/512 MB/);
    expect(boardFileRefusal({ files: 1, bytes: BOARD_MAX_BYTES - 10, replacedBytes: 5, size: 15 })).toBeNull();
  });

  it('reads the board JSON from a built page', async () => {
    const { boardJsonFromPage } = await import('../src/index.ts');
    const spec = { meta: { title: 'A </script> title' }, sections: [] };
    const page = `<html><script id="board-data" type="application/json">${JSON.stringify(spec).replace(/<\//g, '<\\/')}</script></html>`;
    expect(boardJsonFromPage(page)).toEqual(spec);
    expect(boardJsonFromPage('<html></html>')).toBeNull();
    expect(boardJsonFromPage('<script id="board-data" type="application/json">{not json</script>')).toBeNull();
  });
});

describe('origin.harnessSession', () => {
  it('is optional beside session, so old posts and old CLIs still validate', async () => {
    const { OriginIn } = await import('../src/common.ts');
    expect(OriginIn.safeParse({ session: 's', repo: 'r' }).success).toBe(true);
    expect(OriginIn.safeParse({ harnessSession: 'h' }).success).toBe(true);
    expect(OriginIn.safeParse({ session: 's', harnessSession: 'h' }).success).toBe(true);
    expect(OriginIn.safeParse({ harnessSession: 'x'.repeat(129) }).success).toBe(false);
  });
});
