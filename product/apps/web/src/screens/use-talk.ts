// Board Talk follows the current card. A temporary cover or a hidden page pauses recording. Leaving the
// swipe board stops it, including any pending microphone request. A run can still hand off to its next
// board in place with Stop in the bar throughout.

import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import type { TalkButtonProps } from '@humanctl/ui/blocks/talk-button';

import { track } from '../lib/analytics';
import { browserTalkEnv, TalkControl } from '../lib/talk';
import { canRecord } from '../lib/voice';

export interface UseTalk {
  /** Null where the button does not show. */
  button: TalkButtonProps | null;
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
}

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
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); talk.stop('left'); };
  }, [talk, latest]);

  const shows = can && !o.grid && !o.away && !o.cover && (snap.on || (o.ready && !o.ended));
  return {
    button: shows ? { on: snap.on, clock: snap.clock, ...(snap.message ? { message: snap.message } : {}), onPress: () => talk.toggle(latest.top) } : null,
  };
}
