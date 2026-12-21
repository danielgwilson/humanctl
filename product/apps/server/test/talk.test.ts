// The page sends pieces of a recording with card timestamps. Return 202, transcribe in arrival order, save the audio
// and a talk.piece event, and append the words to the correct card's talk track note and log. Preserve typed notes.

import { TALK_NOTE_MAX, TalkStatusResponse, type Pin } from '@humanctl/api';
import { reproject } from '@humanctl/db';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { assignTalk, parseMarks, talkIdle } from '../src/routes/talk.ts';
import type { Segment, VoiceTools } from '../src/voice/tools.ts';
import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const BOARD = { meta: { title: 'Three cards', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }, { id: 'c3', n: 3, title: 'Three' }] }] }] };
const AUDIO = new Uint8Array(Array.from({ length: 2048 }, (_, i) => i % 199));

const stub = (segments: Segment[], o: { silent?: boolean; seconds?: number; transcribes?: boolean; fail?: boolean; throws?: boolean } = {}): VoiceTools => ({
  transcribes: o.transcribes ?? true,
  measure: async () => ({ seconds: o.seconds ?? 12, peaks: o.silent ? '0'.repeat(48) : '9'.repeat(48), decoded: true }),
  transcript: async () => ({ text: '', ok: true }),
  segments: async () => {
    if (o.throws) throw new Error('test transcription error');
    return o.fail || o.transcribes === false ? { segments: [], ok: false } : { segments, ok: true };
  },
});

async function talkApp(tools: VoiceTools) {
  const t = testApp();
  t.deps.voice = tools;
  const app = createApp(t.deps);
  const token = await t.issue('mac');
  const put = await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD });
  if (put.status !== 200) throw new Error(`board put: ${put.status}`);
  const send = (marks: unknown, headers: Record<string, string> = {}, audio: Uint8Array = AUDIO, query = '', board = 'b1') => app.request(`/api/boards/${board}/talk${query}`, {
    method: 'POST',
    headers: { ...t.asUser(), 'content-type': 'audio/webm', 'x-talk-start': new Date().toISOString(), 'x-talk-seconds': '12', 'x-talk-marks': encodeURIComponent(JSON.stringify(marks)), ...headers },
    body: audio,
  });
  const notes = () => t.folder.db.prepare('SELECT card_id, text, src FROM board_notes ORDER BY card_id').all();
  return { ...t, app, token, send, notes };
}

describe('the talk track', () => {
  it("answers 202, then gives each sentence to the card on top when it began, as the card's talk-track note with a log entry", async () => {
    const t = await talkApp(stub([{ start: 0.5, end: 2, text: 'Love this one' }, { start: 4.1, end: 6, text: 'too busy' }, { start: 7, end: 8, text: 'still busy' }]));
    const r = await t.send([['c1', 0], ['c2', 4300], ['nope', 5000]]);
    expect(r.status).toBe(202);
    const { id } = (await r.json()) as { id: string };
    expect(id).toMatch(/^\d{8}T\d{6}-[0-9a-f]{6}$/);
    await talkIdle(t.deps);
    expect(t.notes()).toEqual([
      { card_id: 'c1', text: 'Love this one', src: 'talk-track' },
      // 4.1 s begins 0.2 s before c2 arrived at 4.3 s: within the 0.25 s of grace, so it is c2's.
      { card_id: 'c2', text: 'too busy still busy', src: 'talk-track' },
    ]);
    const log = t.folder.db.prepare("SELECT data FROM board_log WHERE json_extract(data, '$.src') = 'talk-track' ORDER BY log_id").all().map((x) => JSON.parse(String(x.data)) as Json);
    expect(log.map((l) => [l.item, l.action, l.text, l.piece])).toEqual(expect.arrayContaining([['c1', 'note', 'Love this one', id], ['c2', 'note', 'too busy still busy', id]]));
    const piece = JSON.parse(String(t.folder.db.prepare("SELECT payload FROM events WHERE type = 'talk.piece'").get()!.payload)) as Json;
    expect(piece).toMatchObject({ boardId: 'b1', pieceId: id, voterId: 'robin', seconds: 12, marks: [['c1', 0], ['c2', 4300]], transcribed: true });
    expect(t.folder.blobs.list()).toHaveLength(1);
  });

  it('appends to a talk track note and preserves a typed note', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'more words' }]));
    await t.app.request('/api/boards/b1/notes/c2', { method: 'PUT', headers: { ...t.asUser(), 'content-type': 'application/json' }, body: JSON.stringify({ text: 'my own note' }) });
    await t.send([['c1', 0]]);
    await t.send([['c1', 0]]);
    await t.send([['c2', 0]]);
    await talkIdle(t.deps);
    expect(t.notes()).toEqual([
      { card_id: 'c1', text: 'more words more words', src: 'talk-track' },
      { card_id: 'c2', text: 'my own note', src: null },
    ]);
  });

  it('requires ?hidden=1 for a recording made while a hidden board was visible', async () => {
    const t = await talkApp(stub([{ start: 0.5, end: 2, text: 'Keep this one' }]));
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'board', 'b1', NULL, 1, ?)").run(t.owner.userId, new Date().toISOString());
    const refused = await t.send([['c1', 0]]);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ hidden: true });
    expect((await t.send([['c1', 0]], {}, AUDIO, '?hidden=0')).status).toBe(403);
    const taken = await t.send([['c1', 0]], {}, AUDIO, '?hidden=1');
    expect(taken.status).toBe(202);
    await talkIdle(t.deps);
    expect(t.notes()).toEqual([{ card_id: 'c1', text: 'Keep this one', src: 'talk-track' }]);
    // Only a person can upload a talk track, even with ?hidden=1.
    const tok = await t.app.request('/api/boards/b1/talk?hidden=1', { method: 'POST', headers: { ...t.asToken(t.token), 'content-type': 'audio/webm' }, body: AUDIO });
    expect(tok.status).toBe(404);
  });

  it('drops a silent or short piece and keeps nothing', async () => {
    for (const tools of [stub([{ start: 0, end: 1, text: 'x' }], { silent: true }), stub([{ start: 0, end: 1, text: 'x' }], { seconds: 0.2 })]) {
      const t = await talkApp(tools);
      expect((await t.send([['c1', 0]])).status).toBe(202);
      await talkIdle(t.deps);
      expect(t.notes()).toEqual([]);
      expect(t.folder.blobs.list()).toHaveLength(0);
      expect(t.folder.db.prepare("SELECT COUNT(*) n FROM events WHERE type = 'talk.piece'").get()).toMatchObject({ n: 0 });
    }
  });

  it('refuses a token with 404, an unknown board, no audio, a type it does not take and a body over 12 MB', async () => {
    const t = await talkApp(stub([]));
    expect((await t.app.request('/api/boards/b1/talk', { method: 'POST', headers: { ...t.asToken(t.token), 'content-type': 'audio/webm' }, body: AUDIO })).status).toBe(404);
    expect((await t.app.request('/api/boards/zz/talk', { method: 'POST', headers: { ...t.asUser(), 'content-type': 'audio/webm' }, body: AUDIO })).status).toBe(404);
    expect((await t.send([], {}, new Uint8Array())).status).toBe(400);
    expect((await t.send([], { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await t.send([], {}, new Uint8Array(12 * 1024 * 1024 + 1))).status).toBe(413);
    // 6 MB: over a board JSON's 4 MB, under a piece's 12 MB.
    expect((await t.send([], {}, new Uint8Array(6 * 1024 * 1024).fill(3))).status).toBe(202);
    await talkIdle(t.deps);
  });

  it("uses the server's clock for a start more than a day off", async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'hi' }]));
    const r = await t.send([['c1', 0]], { 'x-talk-start': '2020-01-01T00:00:00.000Z' });
    await talkIdle(t.deps);
    const { id } = (await r.json()) as { id: string };
    expect(id.slice(0, 4)).toBe(String(new Date().getUTCFullYear()));
  });
});

describe('board recording status', () => {
  const status = async (t: Awaited<ReturnType<typeof talkApp>>) => {
    const response = await t.app.request('/api/boards/b1/talk', { headers: t.asUser() });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    return TalkStatusResponse.parse(await response.json());
  };

  it('lists a piece as processing from the 202, and as words on its cards only once the notes are written', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const tools = stub([{ start: 0.5, end: 2, text: 'one' }, { start: 4.1, end: 6, text: 'two' }]);
    const slow: VoiceTools = { ...tools, segments: async (f, s) => { await gate; return tools.segments(f, s); } };
    const t = await talkApp(slow);
    const { id } = (await (await t.send([['c1', 0], ['c2', 4300]])).json()) as { id: string };
    const early = await status(t);
    expect(early.pieces).toEqual([expect.objectContaining({ id, state: 'processing', kept: false, cards: [] })]);
    expect(t.notes()).toEqual([]);
    release();
    await talkIdle(t.deps);
    const done = await status(t);
    expect(done.transcribes).toBe(true);
    expect(done.pieces).toEqual([expect.objectContaining({ id, state: 'words', kept: true, cards: ['c1', 'c2'], seconds: 12 })]);
  });

  const retryHeaders = { 'x-talk-start': '2001-01-01T00:00:00.000Z', 'x-talk-take': 'one-take' };
  const receipt = async (request: Response | Promise<Response>) => {
    const response = await request;
    expect(response.status).toBe(202);
    return (await response.json() as { id: string }).id;
  };

  it('returns the original receipt during processing and after a lost response, even with a skewed clock', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const tools = stub([{ start: 0, end: 1, text: 'once' }]);
    const t = await talkApp({ ...tools, segments: async (f, s) => { await gate; return tools.segments(f, s); } });
    const send = () => receipt(t.send([['c1', 0]], retryHeaders));
    const [first, duplicate] = await Promise.all([send(), send()]);
    expect(duplicate).toBe(first);
    expect((await status(t)).pieces.map((p) => p.state)).toEqual(['processing']);
    release();
    await talkIdle(t.deps);
    expect(await send()).toBe(first);
    await talkIdle(t.deps);
    expect(t.notes()).toEqual([{ card_id: 'c1', text: 'once', src: 'talk-track' }]);
    expect(t.folder.db.prepare("SELECT count(*) AS n FROM events WHERE type = 'talk.piece'").get()?.n).toBe(1);
    const report = await t.app.request('/api/boards/b1/talk', { headers: t.asUser() });
    expect(await report.text()).not.toContain('fingerprint');
  });

  it('distinguishes different starts, takes, audio and card marks and accepts repeated legacy requests', async () => {
    const t = await talkApp(stub([]));
    const send = (headers: Record<string, string> = {}, audio = AUDIO, card = 'c1') =>
      receipt(t.send([[card, 0]], { ...retryHeaders, ...headers }, audio));
    const ids = await Promise.all([
      send(), send({ 'x-talk-start': '2001-01-01T00:00:00.001Z' }), send({ 'x-talk-take': 'another' }),
      send({}, AUDIO.slice(1)), send({}, AUDIO, 'c2'), send({ 'x-talk-take': 'invalid!' }), send({ 'x-talk-take': 'invalid!' }),
      ...[1, 2].map(() => receipt(t.send([['c1', 0]], { 'x-talk-start': retryHeaders['x-talk-start'] }))),
    ]);
    await talkIdle(t.deps);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps identical uploads on different boards or from different voters separate', async () => {
    const t = await talkApp(stub([]));
    expect((await t.req('PUT', '/api/boards/b2', t.asToken(t.token), { spec: BOARD })).status).toBe(200);
    const send = (board: string) => receipt(t.send([['c1', 0]], retryHeaders, AUDIO, '', board));
    const first = await send('b1');
    const otherBoard = await send('b2');
    await talkIdle(t.deps);
    t.folder.db.prepare('UPDATE voters SET voter_id = ? WHERE user_id = ?').run('other', t.owner.userId);
    const otherVoter = await send('b1');
    await talkIdle(t.deps);
    expect(new Set([first, otherBoard, otherVoter]).size).toBe(3);
    expect((await status(t)).pieces.map((p) => p.id)).toEqual([otherVoter]);
  });

  it('says audio when there is no transcriber, and keeps the audio', async () => {
    const t = await talkApp(stub([], { transcribes: false }));
    await t.send([['c1', 0]]);
    await talkIdle(t.deps);
    const s = await status(t);
    expect(s.transcribes).toBe(false);
    expect(s.pieces).toEqual([expect.objectContaining({ state: 'audio', kept: true, cards: [] })]);
    expect(t.notes()).toEqual([]);
    expect(t.folder.blobs.list()).toHaveLength(1);
  });

  it('says failed when the transcriber fails (audio kept) or the work throws (nothing kept)', async () => {
    const a = await talkApp(stub([], { fail: true }));
    await a.send([['c1', 0]]);
    await talkIdle(a.deps);
    expect((await status(a)).pieces).toEqual([expect.objectContaining({ state: 'failed', kept: true })]);
    const b = await talkApp(stub([], { throws: true }));
    await b.send([['c1', 0]]);
    await talkIdle(b.deps);
    expect((await status(b)).pieces).toEqual([expect.objectContaining({ state: 'failed', kept: false })]);
  });

  it('distinguishes silence from a recording with no recognized words', async () => {
    const a = await talkApp(stub([], { silent: true }));
    await a.send([['c1', 0]]);
    await talkIdle(a.deps);
    expect((await status(a)).pieces).toEqual([expect.objectContaining({ state: 'silent', kept: false })]);
    const b = await talkApp(stub([]));
    await b.send([['c1', 0]]);
    await talkIdle(b.deps);
    expect((await status(b)).pieces).toEqual([expect.objectContaining({ state: 'silent', kept: true })]);
  });

  it('preserves typed notes and reports audio only when they prevent placement', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'spoken' }]));
    await t.app.request('/api/boards/b1/notes/c1', { method: 'PUT', headers: { ...t.asUser(), 'content-type': 'application/json' }, body: JSON.stringify({ text: 'typed' }) });
    await t.send([['c1', 0]]);
    await talkIdle(t.deps);
    expect((await status(t)).pieces).toEqual([expect.objectContaining({ state: 'audio', cards: [] })]);
  });

  it('keeps one board\'s pieces off another board, and refuses a token, an unknown board and a hidden board', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'hi' }]));
    expect((await t.req('PUT', '/api/boards/b2', t.asToken(t.token), { spec: BOARD })).status).toBe(200);
    await t.send([['c1', 0]]);
    await talkIdle(t.deps);
    expect((await status(t)).pieces).toHaveLength(1);
    const other = TalkStatusResponse.parse(await (await t.app.request('/api/boards/b2/talk', { headers: t.asUser() })).json());
    expect(other.pieces).toEqual([]);
    expect((await t.app.request('/api/boards/b1/talk', { headers: t.asToken(t.token) })).status).toBe(404);
    expect((await t.app.request('/api/boards/zz/talk', { headers: t.asUser() })).status).toBe(404);
    t.folder.db.prepare("INSERT INTO hidden (owner_id, scope, key, match, hidden, set_at) VALUES (?, 'board', 'b1', NULL, 1, ?)").run(t.owner.userId, new Date().toISOString());
    expect((await t.app.request('/api/boards/b1/talk', { headers: t.asUser() })).status).toBe(403);
    expect((await t.app.request('/api/boards/b1/talk?hidden=1', { headers: t.asUser() })).status).toBe(200);
  });

  it('keeps recordings private to the original voter on the same board', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'spoken' }]));
    await t.send([['c1', 0]]);
    await talkIdle(t.deps);
    expect((await status(t)).pieces).toHaveLength(1);
    t.folder.db.prepare('UPDATE voters SET voter_id = ? WHERE user_id = ?').run('other', t.owner.userId);
    expect((await status(t)).pieces).toEqual([]);
  });

  it('lists the take a piece came with, and ignores one that is not an id', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'hi' }]));
    await t.send([['c1', 0]], { 'x-talk-take': 'abc_123-x' });
    await t.send([['c1', 0]], { 'x-talk-take': 'bad take!' });
    await talkIdle(t.deps);
    expect((await status(t)).pieces.map((x) => x.take)).toEqual(['abc_123-x', undefined]);
  });

  it('reports audio only when the previous transcript already fills the comment', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'a'.repeat(TALK_NOTE_MAX) }]));
    await t.send([['c1', 0]]);
    await t.send([['c1', 0]]);
    await talkIdle(t.deps);
    expect((await status(t)).pieces.map((x) => [x.state, x.cards])).toEqual([['words', ['c1']], ['audio', []]]);
  });

  it('forgets retry receipts when pieces leave the 30 most recent results', async () => {
    const t = await talkApp(stub([{ start: 0, end: 1, text: 'hi' }]));
    const send = () => receipt(t.send([['c1', 0]], retryHeaders));
    const original = await send();
    for (let i = 0; i < 30; i += 1) await t.send([['c1', 0]]);
    expect(await send()).not.toBe(original);
    await talkIdle(t.deps);
    expect((await status(t)).pieces).toHaveLength(30);
  });
});

describe('comments changed after recording', () => {
  async function setup() {
    const cur = { segs: [] as Segment[] };
    const tools: VoiceTools = { ...stub([]), segments: async () => ({ segments: cur.segs, ok: true }) };
    const t = await talkApp(tools);
    const speak = async (text: string) => { cur.segs = [{ start: 0, end: 1, text }]; await t.send([['c1', 0]]); await talkIdle(t.deps); };
    const pins = () => {
      const row = t.folder.db.prepare("SELECT pins FROM pins WHERE card_id = 'c1'").get();
      return row ? JSON.parse(String(row.pins)) as Pin[] : [];
    };
    const texts = () => pins().map((p) => p.text);
    const found = (q: string) => t.folder.db.prepare("SELECT count(*) AS c FROM board_text WHERE kind = 'note' AND board_text MATCH ?").get(q) as { c: number };
    return { t, speak, pins, texts, found };
  }

  it('keeps an edited comment and adds the next segment once, as a new comment', async () => {
    const { t, speak, pins, texts } = await setup();
    await speak('Keep the blue handle.');
    const [first] = pins();
    const edited = { ...first!, text: 'Use a red handle instead.' };
    expect((await t.req('PUT', '/api/boards/b1/pins/c1', t.asUser(), { pins: [edited], op: 'edit', pin: first!.n, previous: first })).status).toBe(200);
    await speak('Add a white label.');
    expect(texts()).toEqual(['Use a red handle instead.', 'Add a white label.']);
    await speak('And a strap.');
    expect(texts()).toEqual(['Use a red handle instead.', 'Add a white label. And a strap.']);
    const board = await (await t.req('GET', '/api/boards/b1', t.asUser())).json() as { cardList: Array<{ pins: Pin[]; note: string }> };
    expect(board.cardList[0]).toMatchObject({ pins: pins(), note: texts().join('\n\n') });
  });

  it('keeps a deleted comment deleted when a segment follows', async () => {
    const { t, speak, pins, texts, found } = await setup();
    await speak('Keep the blue handle.');
    const [first] = pins();
    expect((await t.req('PUT', '/api/boards/b1/pins/c1', t.asUser(), { pins: [], op: 'remove', pin: first!.n, previous: first })).status).toBe(200);
    await speak('Add a white label.');
    expect(texts()).toEqual(['Add a white label.']);
    expect(found('"blue"').c).toBe(0);
    expect(found('"white"').c).toBe(1);
  });

  it('appends consecutive segments while preserving separate typed comments', async () => {
    const { t, speak, pins, texts } = await setup();
    await speak('One.');
    await speak('Two.');
    expect(texts()).toEqual(['One. Two.']);
    const [first] = pins();
    const mine = { n: 2, text: 'my own comment', t: new Date().toISOString() };
    expect((await t.req('PUT', '/api/boards/b1/pins/c1', t.asUser(), { pins: [first, mine], op: 'add', pin: 2 })).status).toBe(200);
    await speak('Three.');
    expect(texts()).toEqual(['One. Two. Three.', 'my own comment']);
  });

  it('gives the same comments after the projection is rebuilt from events', async () => {
    const { t, speak, pins, texts } = await setup();
    await speak('Keep the blue handle.');
    const [first] = pins();
    await t.req('PUT', '/api/boards/b1/pins/c1', t.asUser(), { pins: [{ ...first!, text: 'Use a red handle instead.' }], op: 'edit', pin: first!.n, previous: first });
    await speak('Add a white label.');
    const before = texts();
    reproject(t.folder.db);
    expect(texts()).toEqual(before);
  });
});

describe('the parts', () => {
  it('assigns by start with 0.25 s of grace, before the first mark to no card', () => {
    const out = assignTalk([{ start: 0, end: 1, text: 'a' }, { start: 1.8, end: 2, text: 'b' }, { start: 3, end: 4, text: 'c' }], [['c2', 2000], ['c1', 500]]);
    expect(out.map((s) => s.card)).toEqual([undefined, 'c2', 'c2']);
  });

  it('reads marks: known cards, whole milliseconds, at most 400, nothing from garbage', () => {
    const known = (id: string): boolean => id.startsWith('c');
    expect(parseMarks(encodeURIComponent(JSON.stringify([['c1', 10.6], ['x', 5], ['c2', -1], ['c3', 'no'], 'bad'])), known)).toEqual([['c1', 11]]);
    expect(parseMarks(encodeURIComponent(JSON.stringify(Array.from({ length: 500 }, (_, i) => ['c', i]))), known)).toHaveLength(400);
    expect(parseMarks('%E0%A4%A', known)).toEqual([]);
    expect(parseMarks(undefined, known)).toEqual([]);
  });
});
