// The page sends pieces of a recording with card timestamps. Return 202, transcribe in arrival order, save the audio
// and a talk.piece event, and append the words to the correct card's talk track note and log. Preserve typed notes.

import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.ts';
import { assignTalk, parseMarks, talkIdle } from '../src/routes/talk.ts';
import type { Segment, VoiceTools } from '../src/voice/tools.ts';
import { testApp } from './helpers.ts';

type Json = Record<string, unknown>;
const BOARD = { meta: { title: 'Three cards', voterMode: 'solo' }, sections: [{ id: 's', families: [{ id: 'f', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'One' }, { id: 'c2', n: 2, title: 'Two' }, { id: 'c3', n: 3, title: 'Three' }] }] }] };
const AUDIO = new Uint8Array(Array.from({ length: 2048 }, (_, i) => i % 199));

const stub = (segments: Segment[], o: { silent?: boolean; seconds?: number } = {}): VoiceTools => ({
  transcribes: true,
  measure: async () => ({ seconds: o.seconds ?? 12, peaks: o.silent ? '0'.repeat(48) : '9'.repeat(48), decoded: true }),
  transcript: async () => ({ text: '', ok: true }),
  segments: async () => ({ segments, ok: true }),
});

async function talkApp(tools: VoiceTools) {
  const t = testApp();
  t.deps.voice = tools;
  const app = createApp(t.deps);
  const token = await t.issue('mac');
  const put = await t.req('PUT', '/api/boards/b1', t.asToken(token), { spec: BOARD });
  if (put.status !== 200) throw new Error(`board put: ${put.status}`);
  const send = (marks: unknown, headers: Record<string, string> = {}, audio: Uint8Array = AUDIO, query = '') => app.request(`/api/boards/b1/talk${query}`, {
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
