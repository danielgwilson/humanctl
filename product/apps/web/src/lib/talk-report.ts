// Report the newest recording on this board. An accepted upload can still be processing.

/** One result from GET /api/boards/<id>/talk. */
export interface TalkPieceResult {
  id: string;
  state: 'processing' | 'words' | 'audio' | 'silent' | 'failed';
  start: string;
  seconds: number;
  kept: boolean;
  cards: string[];
  take?: string;
}

/** Pieces of one recording follow each other within this gap (its end to the next start). */
const SAME_RECORDING_MS = 120_000;
/** A recording older than a day is no longer reported. */
const REPORT_AGE_MS = 86_400_000;

export type TalkReportKind = 'processing' | 'words' | 'audio' | 'silent' | 'failed' | 'unsent' | 'refused';

export interface TalkReport {
  boardId: string;
  /** Changes with the newest piece and the outcome: a dismissed report comes back when this does. */
  key: string;
  kind: TalkReportKind;
  /** Cards that got words, in the order they were first given words. */
  cards: string[];
  /** Pieces of the recording that did not finish (failed, unsent or refused), for the line's count. */
  lost: number;
  /** The audio of at least one piece is kept. */
  kept: boolean;
}

export interface TalkLocal {
  /** Distinguish successive attempts even when neither reached the server. */
  take?: string;
  /** Pieces on this board waiting to send. */
  unsent: number;
  /** Pieces on this board the server refused for good, or that fell off a full line, since this page opened. */
  refused: number;
  /** Pieces the server accepted that its list has not shown yet. */
  unseen: number;
}

/** The newest recording in the list: the pieces that share the newest piece's take (the page names one per tap that
 *  starts a recording). A piece with no take (an older page) falls back to the pieces within two minutes of it. */
export function latestRecording(pieces: readonly TalkPieceResult[]): TalkPieceResult[] {
  const sorted = [...pieces].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const last = sorted.at(-1);
  if (last?.take) return sorted.filter((p) => p.take === last.take);
  const out: TalkPieceResult[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    const next = out[0];
    if (next && (p.take || Date.parse(next.start) - (Date.parse(p.start) + p.seconds * 1000) > SAME_RECORDING_MS)) break;
    out.unshift(p);
  }
  return out;
}

/** Null when there is nothing to say: no piece was ever sent from or recorded on this board. */
export function summarize(boardId: string, pieces: readonly TalkPieceResult[], local: TalkLocal, now = Date.now()): TalkReport | null {
  const rec = latestRecording(pieces.filter((p) => now - Date.parse(p.start) < REPORT_AGE_MS));
  if (!rec.length && !local.unsent && !local.refused && !local.unseen) return null;
  const cards: string[] = [];
  for (const p of rec) for (const c of p.cards) if (!cards.includes(c)) cards.push(c);
  const failed = rec.filter((p) => p.state === 'failed').length;
  const lost = failed + local.unsent + local.refused;
  const kept = rec.some((p) => p.kept);
  const has = (s: TalkPieceResult['state']): boolean => rec.some((p) => p.state === s);
  const kind: TalkReportKind =
    local.unsent ? 'unsent'
    : has('processing') || local.unseen ? 'processing'
    : cards.length ? 'words'
    : local.refused && !rec.length ? 'refused'
    : failed ? 'failed'
    : has('audio') ? 'audio'
    : has('silent') ? 'silent'
    : 'refused';
  return { boardId, key: `${rec.at(-1)?.id ?? local.take ?? 'local'}:${kind}:${local.refused}`, kind, cards, lost, kept };
}

/** The two lines the board shows: what happened, and what was kept or what to do. */
export function reportWords(r: TalkReport, cardNumber: (id: string) => number | null): { title: string; text: string } {
  const n = r.cards.length;
  const nums = r.cards.map(cardNumber).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const where = nums.length ? ` (${nums.slice(0, 4).map((x) => `#${x}`).join(', ')}${nums.length > 4 ? ' and more' : ''})` : '';
  const some = r.lost ? ` ${r.lost === 1 ? 'One part' : `${r.lost} parts`} did not finish.` : '';
  switch (r.kind) {
    case 'processing': return { title: 'Processing recording', text: 'Your recording arrived. Check here for the result.' };
    case 'words': return { title: n === 1 ? 'Transcript saved on 1 card' : `Transcript saved on ${n} cards`, text: `Open the card comments${where}.${some}${r.kept ? ' The audio is kept.' : ''}` };
    case 'audio': return { title: 'Audio saved without a comment', text: 'No transcript was added to the cards. Your existing comments are unchanged.' };
    case 'silent': return { title: 'No speech heard', text: r.kept ? 'The audio is kept. No words were found in it.' : 'The recording was silent, so nothing was kept. Check the microphone and record again.' };
    case 'failed': return { title: 'Could not process the recording', text: `The server could not finish it.${r.kept ? ' The audio is kept.' : ' Nothing was kept.'} Record again to try once more.` };
    case 'unsent': return { title: r.lost === 1 ? 'Recording not sent yet' : `${r.lost} parts not sent yet`, text: 'The connection dropped. This page keeps the audio and sends it when it can. Keep this page open.' };
    case 'refused': return { title: 'Recording not kept', text: 'The server refused the recording. Nothing was saved. Record again.' };
  }
}
