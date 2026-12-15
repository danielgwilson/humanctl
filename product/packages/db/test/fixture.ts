// A small copy of today's store (~/.humanctl/hub layout), written into a temp
// folder. It holds one record of each kind the importer meets, plus the cases
// that must not be lost: a torn line, an unknown kind, a digest line, a field
// longer than today's limit, a duplicate line, another voter's documents, a
// document kind with no event type, voice clips, a talk track and a board
// upload that never finished.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const OWNER = { email: 'owner@example.test', name: 'Robin' };
const T = (m: number): string => new Date(Date.UTC(2026, 10, 20, 10, m)).toISOString();

export function tempDir(tag: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `humanctl-${tag}-`));
}

function write(file: string, body: string | Uint8Array): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

const origin = { host: 'Mac', workspace: 'Repo-A', harness: 'claude', session: 's1' };
const line = (kind: string, id: string, ts: string, payload: Record<string, unknown>, o: Record<string, unknown> = origin): string =>
  JSON.stringify({ kind, id, ts, origin: o, payload });
const hub = { host: 'hub', workspace: 'hub' };

export const BOARD_SPEC = {
  meta: { boardId: 'b1', title: 'Fixture board', sitting: 1, voterMode: 'solo', voters: [{ slug: 'robin', name: 'Robin' }] },
  sections: [{ id: 's', title: 'S', families: [
    { id: 'f1', judge: 'agree', items: [{ id: 'c1', n: 1, title: 'A claim about search', call: { v: 'agree', why: 'The user requested it' }, callsBy: { second: { v: 'partly' } } }] },
    { id: 'f2', items: [{ id: 'c2', n: 2, title: 'A look' }, { id: 'c3', kind: 'placeholder' }] },
  ] }],
};

export function writeStore(dir: string, opts: { tokens?: Record<string, unknown> } = {}): { store: string; voiceId: string } {
  const store = path.join(dir, 'store');
  const voiceId = crypto.randomBytes(12).toString('hex');
  const machine = line('machine', 'm1', T(14), { host: 'mac', name: 'Laptop', color: 'teal' }, hub);
  const lines = [
    line('post', 'p1', T(1), { id: 'p1', title: 'First post', body: 'Body', status: 'review', check: { what: 'npm test', result: '12 passed' }, stats: [['3', 'files']] }),
    line('post', 'p1', T(2), { id: 'p1', artifactIds: ['a1'], link: { url: 'https://example.com/pr/1', label: 'PR' } }),
    line('note', 'n1', T(3), { id: 'n1', level: 'blocked', message: 'Need a key', session: 's1' }),
    line('note.ack', 'k1', T(4), { host: 'mac', workspace: 'repo-a', noteId: 'n1' }, hub),
    line('ask.upsert', 'q1', T(5), { id: 'q1', title: 'Pick one', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }),
    line('ask.answer', 'q1a', T(6), { host: 'mac', workspace: 'repo-a', askId: 'q1', choiceId: 'yes', actor: 'human' }, hub),
    line('ask.upsert', 'q2', T(7), { id: 'q2', title: 'Withdrawn ask', options: [] }),
    line('ask.close', 'q2c', T(8), { askId: 'q2', status: 'withdrawn' }),
    line('artifact.put', 'a1', T(9), { manifest: { id: 'a1', title: 'Shot', kind: 'image', render: { type: 'image', entry: 'shot.png', w: 10, h: 20 } } }),
    line('reply', 'r1', T(10), { type: 'post', host: 'mac', workspace: 'repo-a', itemId: 'p1', text: 'Looks good' }, hub),
    line('reply', 'r2', T(11), { type: 'post', host: 'mac', workspace: 'repo-a', itemId: 'p1', text: '', voice: { id: voiceId, seconds: 3.2, peaks: 'abc' } }, hub),
    line('react', 'x1', T(12), { type: 'post', host: 'mac', workspace: 'repo-a', itemId: 'p1', emoji: '👍' }, hub),
    line('hide', 'h1', T(13), { scope: 'item', type: 'note', host: 'mac', workspace: 'repo-a', itemId: 'n1', hidden: true }, hub),
    machine,
    line('mark', 'k2', T(15), { type: 'post', host: 'mac', workspace: 'repo-a', itemId: 'p1', mark: 'saved' }, hub),
    line('digest', 'd1', T(16), { sessions: [] }),
    line('pulse', 'u1', T(17), { anything: true }),
    '{"kind":"post","id":"torn',
    line('post', 'bad id!', T(18), { id: 'bad id!', title: 'Unsafe id' }),
    line('post', 'p2', T(19), { id: 'p2', title: 'Long body', body: 'x'.repeat(4500), status: 'done' }),
    // Longer than every one of today's limits: title 300, summary 1000, body 4000, agent 64.
    line('post', 'p3', T(19), { id: 'p3', title: `T${'t'.repeat(399)}`, summary: `S${'s'.repeat(4999)}`, body: `B${'b'.repeat(5999)}`, agent: `a${'g'.repeat(99)}` }),
    machine,
  ];
  write(path.join(store, 'ingest.jsonl'), `${lines.join('\n')}\n\n`);
  write(path.join(store, 'artifacts', 'mac', 'repo-a', 'a1', 'shot.png'), crypto.randomBytes(64));
  write(path.join(store, 'artifacts', 'mac', 'repo-a', 'orphan', 'old.png'), crypto.randomBytes(16));
  write(path.join(store, 'voice', `${voiceId}.webm`), crypto.randomBytes(48));
  write(path.join(store, 'digests', 'mac.json'), JSON.stringify({ host: 'mac', sessions: [] }));
  write(path.join(store, 'serve.lock'), '12345');

  const b1 = path.join(store, 'decks', 'b1');
  const page = `<html><body><script id="board-data" type="application/json">${JSON.stringify(BOARD_SPEC).replace(/<\//g, '<\\/')}</script></body></html>`;
  write(path.join(b1, 'files', 'index.html'), page);
  write(path.join(b1, 'files', 'img', 'x.png'), crypto.randomBytes(32));
  write(path.join(b1, 'talk', 'track-1.webm'), crypto.randomBytes(40));
  write(path.join(b1, 'deck.json'), JSON.stringify({ id: 'b1', title: 'Fixture board', entry: 'index.html', cards: 2, voters: [{ slug: 'robin', name: 'Robin' }], solo: true, files: 2, bytes: page.length + 32, createdAt: T(20), updatedAt: T(21), origin }));
  const doc = (v: number, p: string, op: string, data: Record<string, unknown>, t = T(22 + v)): string => JSON.stringify({ v, path: p, op, data, t });
  write(path.join(b1, 'db.jsonl'), [
    doc(1, 'voters/robin', 'set', { name: 'Robin' }),
    doc(2, 'snap/robin/votes/c1', 'set', { v: 'agree', t: T(23), prev: '', sitting: 1, n: 1 }),
    doc(3, 'log/robin-1-aaaa', 'set', { voter: 'robin', item: 'c1', n: 1, v: 'agree', prev: '', t: T(23), sitting: 1, action: 'vote' }),
    doc(4, 'snap/robin/votes/c1', 'update', { v: 'partly', prev: 'agree' }),
    doc(5, 'snap/robin/notes/c1', 'set', { text: 'Only half', t: T(25) }),
    doc(6, 'snap/robin/pins/c2', 'set', { pins: [{ n: 1, x: 0.1, y: 0.2, text: 'here', t: T(26) }], file: 'img/x.png', t: T(26) }),
    doc(7, 'snap/room/votes/c1', 'set', { v: 'disagree', t: T(27) }),
    doc(8, 'voters/room', 'set', { name: 'Room' }),
    doc(9, 'log/room-1-bbbb', 'set', { voter: 'room', item: 'c1', n: 1, v: 'disagree', action: 'vote' }),
    doc(10, 'snap/robin/settings/peek', 'set', { on: true }),
    '{"v":11,"path":"snap/dan',
  ].join('\n') + '\n');
  // An upload that never finished: files but no manifest.
  write(path.join(store, 'decks', 'b2', 'files', 'index.html'), '<html></html>');
  if (opts.tokens) write(path.join(store, 'tokens.json'), JSON.stringify(opts.tokens, null, 2));
  return { store, voiceId };
}

/** sha256 and size of every file under dir, to show a folder was not changed. */
export function fingerprint(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { const st = fs.statSync(p); out[path.relative(dir, p)] = `${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}:${st.size}:${st.mtimeMs}`; }
    }
  };
  walk(dir);
  return out;
}

/** chmod -R a-w, so any write into the folder fails; returns an undo. */
export function makeReadOnly(dir: string): () => void {
  const modes: [string, number][] = [];
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      modes.push([p, fs.statSync(p).mode]);
      fs.chmodSync(p, e.isDirectory() ? 0o555 : 0o444);
    }
  };
  walk(dir);
  modes.push([dir, fs.statSync(dir).mode]);
  fs.chmodSync(dir, 0o555);
  return () => { for (const [p, m] of modes.reverse()) fs.chmodSync(p, m); };
}
