// A board's votes, notes, pins and log as today's documents (snap/<voter>/votes/<card>, snap/<voter>/notes/<card>,
// snap/<voter>/pins/<card>, log/<id>), and a page carrying the board JSON in <script id="board-data">, so the
// reaction-board skill's read_votes.py reads an export from this server as it reads today's
// (GET /api/decks/<id>/export, lib/hub-taste.ts:643).

import { z } from '@hono/zod-openapi';

import { IsoTime } from './common.ts';

export const ExportDoc = z.object({
  id: z.string(),
  path: z.string().openapi({ example: 'snap/robin/votes/c1' }),
  data: z.record(z.string(), z.unknown()),
  updateTime: IsoTime,
}).openapi('ExportDoc');

export const BoardExport = z.object({
  ok: z.literal(true),
  board: z.object({ id: z.string(), title: z.string(), cards: z.number().int(), host: z.string().nullable(), updatedAt: IsoTime }),
  page: z.string().openapi({ description: 'index.html with the board JSON in <script id="board-data" type="application/json">, as read_votes.py reads it.' }),
  docs: z.array(ExportDoc),
  voters: z.array(z.string()),
  talk: z.array(z.object({
    id: z.string(), start_time: IsoTime, seconds: z.number(),
    segments: z.array(z.object({ start: z.number(), end: z.number(), text: z.string(), card: z.string().optional() })),
  })).openapi({ description: "The talk track's pieces, as today's export sends them (lib/hub-talk.ts pieces): each piece's start, length and segments in seconds from it." }),
}).openapi('BoardExport');

/** Today's talk-track.json (lib/hub.ts:470-482): the pieces joined into one transcript in the shape read_votes.py takes. */
export function talkTrack(pieces: BoardExport['talk']): { start_time: number; pieces: number; segments: { start_ms: number; end_ms: number; speaker: string; text: string; card?: string; piece: string }[] } | null {
  const timed = pieces.filter((p) => Number.isFinite(Date.parse(p.start_time))).sort((x, y) => Date.parse(x.start_time) - Date.parse(y.start_time));
  if (!timed.some((p) => p.segments.length)) return null;
  const t0 = Date.parse(timed[0]!.start_time);
  const segments = timed.flatMap((p) => p.segments.map((g) => {
    const at = Date.parse(p.start_time) - t0;
    return { start_ms: Math.round(at + g.start * 1000), end_ms: Math.round(at + g.end * 1000), speaker: 'voter', text: g.text, ...(g.card ? { card: g.card } : {}), piece: p.id };
  }));
  return { start_time: t0, pieces: timed.length, segments };
}
export type BoardExport = z.output<typeof BoardExport>;

/** The page read_votes.py reads: only the board JSON, escaped as the engine escapes it (</ and <!-- inside a script). */
export function exportPage(title: string, spec: unknown): string {
  const json = JSON.stringify(spec).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');
  const esc = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${esc}</title></head>\n<body>\n<script id="board-data" type="application/json">${json}</script>\n</body></html>\n`;
}
