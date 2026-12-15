// The board page sends recording segments as the voter swipes, with the recording start time and timestamps for each
// card shown. Respond with 202 and process the pieces in arrival order.
// Discard silence and clips under 0.3 seconds. Transcribe the rest with timestamps and use assignTalk to match each
// sentence to the card showing when it began, allowing 0.25 seconds for transitions. Save the audio blob and write a
// talk.piece event with the marks and segments for talk-track.json.
// Append the words to each card's talk track note and write a log entry for following agents. Preserve typed notes.
// Only a person can upload a piece. For a hidden board the page must send ?hidden=1 based on visibility when
// recording started.

import crypto from 'node:crypto';
import fs from 'node:fs';

import { CLI_NAME, TALK_MARKS_MAX, TALK_MAX_SECONDS, TALK_NOTE_MAX, voiceExt, voiceRoutes, votableCards } from '@humanctl/api';
import { parseJson, Statements, type J } from '@humanctl/db';
import type { OpenAPIHono } from '@hono/zod-openapi';

import type { Actor, AppEnv, Deps } from '../context.ts';
import { hiddenBoardRefusal } from '../reads/board-access.ts';
import { getBoardRow } from '../reads/boards.ts';
import { voiceTools, type Segment, type VoiceTools } from '../voice/tools.ts';
import { write } from '../write.ts';
import { MIN_SECONDS, tempAudio } from './voice.ts';

export type TalkMark = [card: string, offsetMs: number];
export interface TalkSegment extends Segment { card?: string }

/** A sentence belongs to the card on top when it began; one that begins within 0.25 s after a card arrives is that card's. */
export function assignTalk(segments: Segment[], marks: TalkMark[]): TalkSegment[] {
  const sorted = [...marks].sort((a, b) => a[1] - b[1]);
  return segments.map((s) => {
    let card: string | undefined;
    for (const [id, at] of sorted) { if (at / 1000 <= s.start + 0.25) card = id; else break; }
    return card ? { ...s, card } : { ...s };
  });
}

/** The page's URL-encoded [[card, ms]]: known cards only, 400 at most, whole non-negative milliseconds. */
export function parseMarks(raw: string | undefined, known: (id: string) => boolean): TalkMark[] {
  let list: unknown;
  try { list = JSON.parse(decodeURIComponent(raw ?? '[]')); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const out: TalkMark[] = [];
  for (const m of list.slice(0, TALK_MARKS_MAX)) {
    if (!Array.isArray(m) || typeof m[0] !== 'string' || !known(m[0])) continue;
    const at = Number(m[1]);
    if (Number.isFinite(at) && at >= 0) out.push([m[0], Math.round(at)]);
  }
  return out;
}

/** Pieces are processed one at a time per server, in arrival order. */
const chains = new WeakMap<Deps, Promise<void>>();
/** Resolves when every piece received so far is processed (the tests wait on it). */
export const talkIdle = (deps: Deps): Promise<void> => chains.get(deps) ?? Promise.resolve();

interface Piece { boardId: string; id: string; file: string; ext: string; start: number; marks: TalkMark[]; pageSeconds: number; actor: Extract<Actor, { kind: 'user' }> }

async function work(deps: Deps, tools: VoiceTools, p: Piece): Promise<void> {
  try {
    const m = await tools.measure(p.file);
    const seconds = m.decoded ? m.seconds : p.pageSeconds;
    // A piece with no sound is not kept: a sitting has long quiet stretches.
    if (seconds < MIN_SECONDS || (m.decoded && /^0*$/.test(m.peaks))) return;
    const t = await tools.segments(p.file, seconds);
    const segments = assignTalk(t.segments, p.marks);
    const blob = deps.folder.blobs.putFile(p.file);
    const voter = p.actor.voterId!;
    const q = new Statements(deps.folder.db);
    const writes: Parameters<typeof write>[3] = [{
      type: 'talk.piece',
      payload: { boardId: p.boardId, pieceId: p.id, voterId: voter, audio: { sha256: blob.sha256, bytes: blob.bytes, ext: p.ext }, startTime: new Date(p.start).toISOString(), seconds: Math.round(seconds * 10) / 10, marks: p.marks, segments, transcribed: t.ok },
    }];
    const words = new Map<string, string[]>();
    for (const s of segments) if (s.card) words.set(s.card, [...(words.get(s.card) ?? []), s.text]);
    const now = Date.now();
    const at = new Date(now).toISOString();
    for (const [card, list] of words) {
      const said = list.join(' ').trim();
      if (!said) continue;
      const old = q.get('SELECT text, src FROM board_notes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?', p.actor.ownerId, p.boardId, voter, card);
      const oldText = typeof old?.text === 'string' ? old.text.trim() : '';
      if (oldText && old?.src !== 'talk-track') continue; // preserve typed notes
      const vote = q.get('SELECT v FROM votes WHERE owner_id = ? AND board_id = ? AND voter_id = ? AND card_id = ?', p.actor.ownerId, p.boardId, voter, card);
      const v = typeof vote?.v === 'string' ? vote.v : '';
      writes.push(
        { type: 'board_note.set', payload: { boardId: p.boardId, voterId: voter, cardId: card, op: 'set', data: { text: (oldText ? `${oldText} ${said}` : said).slice(0, TALK_NOTE_MAX), t: at, src: 'talk-track', by: p.actor.userId } } },
        { type: 'board.log', payload: { boardId: p.boardId, logId: `${voter}-${now}-${crypto.randomBytes(2).toString('hex')}`, op: 'set', data: { voter, item: card, v, prev: v, t: at, action: 'note', text: said.slice(0, TALK_NOTE_MAX), src: 'talk-track', piece: p.id, by: p.actor.userId } } },
      );
    }
    write(deps, p.actor, 'page', writes);
  } catch (e) {
    if (deps.log) deps.log.exception(e as Error, { path: `/api/boards/${p.boardId}/talk`, piece: p.id });
    else console.error(`${CLI_NAME} server: talk track piece ${p.id} on ${p.boardId}: ${(e as Error).message}`);
  } finally {
    fs.rmSync(p.file, { force: true });
  }
}

export function talkRoutesOn(app: OpenAPIHono<AppEnv>, deps: Deps, tools: VoiceTools = voiceTools()): void {
  const db = deps.folder.db;

  app.openapi(voiceRoutes.talkPiece, async (c) => {
    const a = c.get('actor');
    const { boardId } = c.req.valid('param');
    if (a.kind !== 'user') return c.json({ ok: false as const, error: 'no such board' }, 404);
    const row = getBoardRow(db, a.ownerId, boardId);
    if (!row) return c.json({ ok: false as const, error: 'no such board' }, 404);
    const no = hiddenBoardRefusal(db, a, row, c.req.valid('query'));
    if (no) return c.json(no, 403);
    if (!a.voterId) return c.json({ ok: false as const, error: 'this account has no voter id yet; run the install' }, 403);
    const ext = voiceExt(c.req.header('content-type'));
    if (!ext) return c.json({ ok: false as const, error: 'a talk track piece is audio/webm, audio/mp4, audio/ogg or audio/wav' }, 415);
    const audio = new Uint8Array(await c.req.arrayBuffer());
    if (!audio.length) return c.json({ ok: false as const, error: 'a talk track piece needs audio' }, 400);
    const h = c.req.valid('header');
    const pageSeconds = Math.max(0, Math.min(TALK_MAX_SECONDS, Number(h['x-talk-seconds']) || 0));
    const startRaw = Date.parse(h['x-talk-start'] ?? '');
    const now = Date.now();
    // A start more than a day from the server's clock is a broken clock on the device: use the server's.
    const start = Number.isFinite(startRaw) && Math.abs(startRaw - now) < 86_400_000 ? startRaw : now - pageSeconds * 1000;
    const known = new Set(votableCards(parseJson<J>(row.spec, {})).map((x) => x.id));
    const marks = parseMarks(h['x-talk-marks'], (id) => known.has(id));
    const id = `${new Date(start).toISOString().replace(/[-:.]/g, '').slice(0, 15)}-${crypto.randomBytes(3).toString('hex')}`;
    const file = tempAudio(audio, ext);
    const piece: Piece = { boardId, id, file, ext, start, marks, pageSeconds, actor: a };
    chains.set(deps, talkIdle(deps).then(() => work(deps, tools, piece)));
    // The page does not wait for the words: they reach the cards through the notes it already reads.
    return c.json({ ok: true as const, id }, 202);
  });
}
