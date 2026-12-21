// Board Talk follows the current card. A temporary cover or a hidden page pauses recording. Leaving the
// swipe board stops it, including any pending microphone request. A run can still hand off to its next
// board in place with Stop in the bar throughout.

import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { storageKey } from '@humanctl/board/storage';
import type { TalkButtonProps } from '@humanctl/ui/blocks/talk-button';
import type { TalkReportProps } from '@humanctl/ui/blocks/talk-report';

import { track } from '../lib/analytics';
import { browserTalkEnv, TalkControl } from '../lib/talk';
import { reportWords } from '../lib/talk-report';
import { canRecord } from '../lib/voice';

export interface UseTalk {
  /** Null where the button does not show. */
  button: TalkButtonProps | null;
  /** What became of the latest recording on this board, or why this one will be audio only. Null where there is none. */
  report: TalkReportProps | null;
}

export interface TalkOptions {
  boardId: string;
  topCard: string;
  cover: 'results' | 'viewer' | 'drawer' | 'pin' | null;
  grid: boolean;
  ended: boolean;
  /** This board, loaded: the recording is for it from now on. */
  ready: boolean;
  /** Locked, missing, signed out or failed to load. Loading the next board is not away. */
  away: boolean;
  hidden: boolean;
  /** The card's number on this board, for the line "Words are on #2". */
  cardNumber?: (id: string) => number | null;
  /** Show a card's comments: jump to it and open its details. */
  find?: (cardId: string) => void;
}

const DISMISSED = storageKey('humanctl.talk.dismissed');
const dismissedKey = (boardId: string): string | null => {
  try { return (JSON.parse(localStorage.getItem(DISMISSED) ?? '{}') as Record<string, string>)[boardId] ?? null; } catch { return null; }
};
const dismiss = (boardId: string, key: string): void => {
  try { localStorage.setItem(DISMISSED, JSON.stringify({ ...(JSON.parse(localStorage.getItem(DISMISSED) ?? '{}') as Record<string, string>), [boardId]: key })); } catch { /* private mode: it shows again */ }
};

/** Apply the screen change before the browser can paint or settle a pending grant. */
export function syncTalk(talk: TalkControl, o: TalkOptions): void {
  if (o.grid || o.away) {
    talk.stop('left');
    talk.aim('', false);
    return;
  }
  if (o.ready) talk.aim(o.boardId, o.hidden, o.topCard);
  // An open stream carries through a handoff. A pending start waits for the new board to own its first piece.
  const cover = o.cover ?? (!o.ready && !talk.snapshot().on ? 'loading' : null);
  talk.covered(cover !== null, o.topCard, cover ?? undefined);
}

export function useTalk(o: TalkOptions): UseTalk {
  const can = useMemo(canRecord, []);
  const talk = useMemo(() => new TalkControl(browserTalkEnv(), (e, p) => track(e, p)), []);
  const snap = useSyncExternalStore(talk.subscribe, talk.snapshot, talk.snapshot);
  const latest = useMemo(() => ({ top: o.topCard }), []);
  useLayoutEffect(() => {
    latest.top = o.topCard;
    syncTalk(talk, o);
  }, [talk, latest, o.boardId, o.topCard, o.hidden, o.ready, o.away, o.grid, o.cover, snap.on]);
  useLayoutEffect(() => {
    const onVis = (): void => talk.visibility(document.visibilityState === 'hidden', latest.top);
    const onHide = (): void => talk.stop('pagehide');
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); talk.stop('left'); talk.close(); };
  }, [talk, latest]);

  // Closing the strip is kept per board in this browser, until a newer outcome arrives (a new key).
  const [closed, setClosed] = useState<{ boardId: string; key: string } | null>(null);
  const r = snap.report;
  const seen = r && ((closed?.boardId === r.boardId && closed.key === r.key) || dismissedKey(r.boardId) === r.key);
  let report: TalkReportProps | null = null;
  if (snap.on) {
    if (snap.transcribes === false) report = { tone: 'warn', title: 'Recording audio only', text: 'This server does not turn speech into words, so no comments will be added. You will see what was kept after you stop.' };
  } else if (r && r.boardId === o.boardId && !seen) {
    const w = reportWords(r, o.cardNumber ?? (() => null));
    if (r.kind === 'audio' && snap.transcribes === false) w.text = 'Transcription is off on this server. Your recording was saved as audio only.';
    const first = r.cards[0];
    const close = (): void => { dismiss(r.boardId, r.key); setClosed({ boardId: r.boardId, key: r.key }); };
    report = {
      tone: r.kind === 'processing' ? 'busy' : r.kind === 'words' && !r.lost ? 'ok' : r.kind === 'words' ? 'note' : 'warn',
      ...w,
      ...(r.kind === 'words' && first && o.find ? { action: { label: `See the comment${o.cardNumber?.(first) ? ` on #${o.cardNumber(first)}` : ''}`, onPress: () => o.find!(first) } } : {}),
      ...(r.kind === 'unsent' ? { action: { label: 'Send now', onPress: () => talk.send() } } : {}),
      ...(r.kind === 'processing' || r.kind === 'unsent' ? {} : { onClose: close }),
    };
  }

  const shows = can && !o.grid && !o.away && !o.cover && (snap.on || (o.ready && !o.ended));
  return {
    button: shows ? { on: snap.on, clock: snap.clock, ...(snap.message || (!snap.on && snap.transcribes === false) ? { message: snap.message || 'Audio only' } : {}), onPress: () => talk.toggle(latest.top) } : null,
    report: can && !o.grid && !o.away && !o.cover ? report : null,
  };
}
