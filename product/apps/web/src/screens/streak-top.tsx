import { storageKey } from '@humanctl/board/storage';
// Group profile hours by local day. Show the streak above the Taste list and in compact form on
// the board end screen. Whichever view first shows today's vote closes the arc once on this device.

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { dayCaption, dayColumns, dayGrid, ringArcs, streakOf, streakWords, ymd, type Day } from '@humanctl/board/days';
import { TasteTop } from '@humanctl/ui/blocks/taste-top';

/** Remember the last day the arc closed on this device. */
const CLOSED_KEY = storageKey('hub:streak-day');
function closedToday(today: string): boolean {
  try {
    if (window.localStorage.getItem(CLOSED_KEY) === today) return true;
    window.localStorage.setItem(CLOSED_KEY, today);
  } catch { return true; /* Skip the animation when storage is unavailable. */ }
  return false;
}

/** The box with no days: BoardEnd holds it hidden while the profile is read, so the space has the box's real height at any width. */
export function emptyStreakTop(): ReactElement {
  return <StreakTop compact days={{}} titleOf={() => null} />;
}

export function StreakTop({ days, titleOf, compact = false }: { days: Record<string, Day>; titleOf: (boardId: string) => string | null; compact?: boolean }): ReactElement {
  const today = ymd(new Date());
  const st = streakOf(days, today);
  const words = streakWords(st, today);
  const [cols, setCols] = useState(20);
  const [picked, setPicked] = useState<string | null>(null);
  const onWidth = useCallback((w: number) => setCols(dayColumns(w)), []);
  // Close today's arc once when the first vote of the day appears.
  const first = useRef(true);
  const [closing, setClosing] = useState<{ from: number; first: boolean } | null>(null);
  useEffect(() => {
    const wasFirst = first.current;
    first.current = false;
    if (st.voted && !closedToday(today)) setClosing({ from: Math.max(0, st.cur - 1), first: wasFirst });
  }, [st.voted, today]);
  return (
    <TasteTop
      streak={{ count: st.cur, arcs: ringArcs(st), title: words.title, sub: words.sub, tone: words.tone, best: st.best }}
      days={dayGrid(days, today, cols)}
      caption={dayCaption(days, picked, titleOf)}
      picked={picked}
      onPick={setPicked}
      onWidth={onWidth}
      closing={closing}
      compact={compact}
    />
  );
}
