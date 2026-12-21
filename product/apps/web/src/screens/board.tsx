import { storageKey } from '@humanctl/board/storage';
// The board shows progress, a swipeable card stack and controls for Rewind, answers and Skip.
// Details and notes use a bottom sheet on phones and a side panel from 1000 px, open by default.
// On a laptop, the arrows answer, S skips, Z rewinds and I toggles details.

import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useBoard, type BoardState } from '@humanctl/board/use-board';
import { drawerCalls, endOf, predictorsOf, resultsOf } from '@humanctl/board/end';
import { GRID_FILTERS, gridView, type BoardGridFilters } from '@humanctl/board/grid';
import { barTitle } from '@humanctl/board/spec';
import type { Line } from '@humanctl/board/use-board';
import type { BoardSource } from '@humanctl/board/views';
import { cardMenu } from '../lib/menus';
import { IDLE, noteOf, pinMode, placingOf, selectedOf } from './pin-mode';
import { ContextMenu } from '@humanctl/ui/primitives/context-menu';
import { BoardCard, type BoardComment, type BoardDrag } from '@humanctl/ui/blocks/board-card';
import { BoardControls } from '@humanctl/ui/blocks/board-controls';
import { BoardDetails } from '@humanctl/ui/blocks/board-details';
import { BoardEnd, type BoardEndAction, type BoardEndProps } from '@humanctl/ui/blocks/board-end';
import { BoardGrid } from '@humanctl/ui/blocks/board-grid';
import { BoardPinNote } from '@humanctl/ui/blocks/board-pin-note';
import { BoardPlacingBar } from '@humanctl/ui/blocks/board-placing-bar';
import { BoardResults } from '@humanctl/ui/blocks/board-results';
import type { BoardPinDrop, BoardPinMark } from '@humanctl/ui/blocks/board-pins';
import { BoardShell } from '@humanctl/ui/blocks/board-shell';
import { BoardSlip } from '@humanctl/ui/blocks/board-slip';
import { RunHandoff } from '@humanctl/ui/blocks/run-handoff';
import { BoardCardSkeleton } from '@humanctl/ui/blocks/board-skeleton';
import { EmptyState } from '@humanctl/ui/ios/empty-state';
import { Notice } from '@humanctl/ui/ios/notice';
import { TalkButton } from '@humanctl/ui/blocks/talk-button';
import { TalkReport } from '@humanctl/ui/blocks/talk-report';
import { IconButton } from '@humanctl/ui/primitives/icon-button';
import { NavBar, NavBarTextButton } from '@humanctl/ui/ios/nav-bar';
import { ProgressBar } from '@humanctl/ui/ios/progress-bar';
import type { BoardCardData, BoardDir } from '@humanctl/ui/lib/board-types';

import { SIGN_IN_LINE } from '../app';
import { track } from '../lib/analytics';
import { endSealedGet } from '../lib/appearance';
import { api } from '../lib/api';
import { daysOf, type Day } from '@humanctl/board/days';
import { emptyStreakTop, StreakTop } from './streak-top';
import { back, boardBack, go } from '../lib/route';
import { closeViewer, openViewer, setViewerLayer, useViewer } from '../lib/viewer';
import { SLOW_LINE, useSlow } from '../lib/slow';
import { plural, when } from '../lib/time';
import { publishZoomPins, zoomPinsLayer } from './zoom-pins';
import { reviewFor } from '../lib/board-reviews';
import { hideBoardCopy, keepBoardCopy, readBoardCopy } from '../lib/boards-copy';
import { useHidden } from '../lib/hidden';
import { showToast } from '../lib/toast';
import { HiddenLink } from './hidden';
import { breakpoints } from '@humanctl/ui/tokens/values';
import { BoardInfoSheet, marksOf, type BoardMarks } from './board-info';
import { useQueue, useStint, whenIdle } from './run';
import { useTalk } from './use-talk';

/** The board's calls: the page's api and its usage events. */
const SOURCE: BoardSource = { reviewFor, copy: { read: readBoardCopy, keep: keepBoardCopy, drop: hideBoardCopy }, board: api.board, vote: api.vote, pins: api.pins, opened: api.opened, sitting: api.sitting, track };

export interface BoardScreenProps {
  boardId: string;
  /** A stint of the run across boards: the cards this page plays (/taste/<board>?run=<ids>). */
  run?: string[];
  /** The All cards grid lives at /taste/<board>?view=board. */
  grid?: boolean;
  /** Bumps on every live read. */
  tick: number;
  /** The tab rail beside the board from 900 px. */
  rail: ReactNode;
  signedOut: boolean;
}

const PANEL = `(min-width: ${breakpoints.panel}px)`;
// Preserve the saved panel preference across upgrades. Store '0' when hidden and remove the key when shown.
const DETAILS_KEY = 'hub:board-details';
const DRAWER_ANSWER_MS = 280; // Let the drawer close before submitting the answer.

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(PANEL).matches);
  useEffect(() => {
    const m = window.matchMedia(PANEL);
    const sync = (): void => setWide(m.matches);
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  return wide;
}

/** Use the panel preference on this device, defaulting to open. */
function panelChoice(): boolean {
  try { return window.localStorage.getItem(DETAILS_KEY) !== '0'; } catch { return true; }
}
function keepPanelChoice(open: boolean): void {
  try { if (open) window.localStorage.removeItem(DETAILS_KEY); else window.localStorage.setItem(DETAILS_KEY, '0'); } catch { /* storage off: the default holds */ }
}

type Opening = 'idle' | 'busy' | 'failed';

/** Show the current round's outcome and offer the next round if available. */
function endProps(b: BoardState, opening: Opening, setOpening: (o: Opening) => void, play: { fill: boolean; reveal: boolean }, openResults: (seg: 'answers' | 'calls') => void): BoardEndProps | null {
  const board = b.board;
  if (!board) return null;
  const L = b.round;
  const e = endOf(board, L, b.votes, b.notes, b.revealed, b.predictor);
  const rounds = board.sittings > 1;
  const next = board.next;
  const n = e.total;
  const left = n - e.done;
  const pred = `${e.agent}’s predictions`;
  const actions: BoardEndAction[] = [];
  let first = true;
  if (e.calls && e.calls.revealed) {
    first = false;
    actions.push({ label: 'See each prediction', fill: true, onClick: () => openResults('calls') });
  } else if (e.calls) {
    first = false;
    actions.push({ label: `Show ${pred}`, fill: true, onClick: () => b.reveal(), before: { text: `${pred} are sealed. Showing them marks each card ${e.agent} missed${left ? ', on the cards you answered.' : '.'}` } });
  }
  if (e.pass.length) {
    const sk = e.pass.filter((p) => !p.answer).length;
    const md = e.pass.length - sk;
    actions.push({
      label: 'One more pass',
      fill: first,
      detail: [sk ? `${sk} skipped` : '', md ? `${md} in the middle with no comment` : ''].filter(Boolean).join(', '),
      onClick: () => b.startPass(e.pass.map((p) => p.id)),
      before: { heading: 'Coming back in one more pass', rows: e.pass.slice(0, 3), ...(e.pass.length > 3 ? { more: e.pass.length - 3 } : {}) },
    });
    first = false;
  }
  if (n) actions.push({ label: 'Your answers', fill: first, onClick: () => openResults('answers') });
  actions.push({ label: 'Back to Taste', onClick: () => back({ screen: 'taste' }) });
  // The controls band is gone at the end, so Rewind lives here (Z and Backspace still rewind).
  if (b.canRewind) actions.push({ label: endRewindLabel(b), onClick: () => b.rewind() });
  const calls = e.calls;
  return {
    kicker: `${rounds ? `Round ${board.sitting} · ` : ''}${e.done} of ${n} answered`,
    heading: !n ? 'No cards here.' : next ? `Round ${board.sitting} is done.` : rounds ? `That’s round ${board.sitting}.` : 'That’s the board.',
    ...(n ? {
      stats: [{ label: 'Answered', value: e.done, unit: `of ${n}` }, { label: 'Comments', value: e.notes, unit: e.notes === 1 ? 'card' : 'cards' }, { label: 'Minutes', value: e.minutes, unit: 'voting' }],
      grid: { squares: e.squares, label: `${e.done} of ${n} cards answered${calls?.revealed ? `, ${calls.same} of ${calls.rated} predicted` : ''}` },
      legend: e.key,
    } : {}),
    ...(calls && calls.revealed ? {
      predictions: {
        // With multiple agents, show a segment for each agent under Predictions.
        title: b.predictors.length > 1 ? 'Predictions' : pred,
        ...(b.predictors.length > 1 ? { agents: { names: b.predictors, current: b.predictor, onPick: b.setPredictor } } : {}),
        matched: calls.same,
        of: calls.rated,
        whose: 'your answer',
        text: !calls.rated ? `Answer a card and ${e.agent}’s prediction on it counts here.`
          : calls.rated === calls.same ? 'Every prediction was the same answer.'
            : `Of the rest, ${[calls.near - calls.same ? `${calls.near - calls.same} ${calls.near - calls.same === 1 ? 'was' : 'were'} one answer away` : '', calls.rated - calls.near ? `${calls.rated - calls.near}${calls.near - calls.same ? '' : calls.rated - calls.near === 1 ? ' was' : ' were'} further off` : ''].filter(Boolean).join(' and ')}.`,
        ...(calls.rings.length ? { note: `One ring per section. It fills with the share of that section’s cards where ${e.agent}’s prediction matched your answer.` } : {}),
        rings: calls.rings,
      },
    } : {}),
    actions,
    play,
    ...(next && n ? {
      next: {
        text: `Round ${next.sitting} has ${plural(next.cards, 'more card')}.`,
        action: {
          label: opening === 'busy' ? 'Opening' : opening === 'failed' ? 'Could not open it. Try again' : `Start round ${next.sitting}`,
          fill: true,
          disabled: opening === 'busy',
          onClick: () => {
            setOpening('busy');
            // A start that throws ends as failed, so Start round is enabled again.
            void b.startRound(next.sitting).then((ok) => ok, () => false).then((ok) => {
              setOpening(ok ? 'idle' : 'failed');
              if (ok) track('deck_sitting_started', { sitting: next.sitting });
            });
          },
        },
      },
    } : {}),
  };
}

/** Count four-answer hints across all boards on this device. */
const HINT_KEY = 'ltb:four-hint';
const HINT_MAX = 4;
let hintMem = 0;
function hintSeen(): number {
  let n = hintMem;
  try { n = Math.max(n, Number.parseInt(window.localStorage.getItem(HINT_KEY) ?? '', 10) || 0); } catch { /* storage off */ }
  return n;
}
function hintBump(): void {
  hintMem = hintSeen() + 1;
  try { window.localStorage.setItem(HINT_KEY, String(hintMem)); } catch { /* storage off: this page's count holds */ }
}

const endRewindLabel = (b: BoardState): string => b.rewindStep?.kind === 'vote' ? 'Undo last answer' : b.rewindStep?.label ?? 'Previous card';
const ARROWS: Record<string, BoardDir | undefined> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const noteKey = (p: { cardId: string; n: number }): string => `${p.cardId}:${p.n}`;
const inField = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);

/** Store grid filters per board on this device. */
const gridKey = (boardId: string): string => storageKey(`humanctl:grid:${boardId}`);
/** Explain the last save failure and how many votes are waiting locally. */
function notSavingText(kept: Map<string, { code: string }>): string {
  const code = [...kept.values()].at(-1)?.code ?? 'unavailable';
  const n = kept.size;
  return `Not saving to the board (local only). The last save failed (${code}). Votes are kept in this browser. ${n} ${n === 1 ? 'change is' : 'changes are'} waiting on this device and will save when the board reconnects.`;
}

function gridFilters(boardId: string): BoardGridFilters {
  try {
    const v = JSON.parse(window.localStorage.getItem(gridKey(boardId)) ?? 'null') as Partial<BoardGridFilters> | null;
    return { unrated: v?.unrated === true, judge: typeof v?.judge === 'string' ? v.judge : 'all', allRounds: v?.allRounds === true };
  } catch { return GRID_FILTERS; }
}

export function BoardScreen({ boardId, run, grid = false, tick, rail, signedOut }: BoardScreenProps): ReactElement {
  // While a picture is full screen, the viewer owns keyboard input. Ignore votes, skips and rewinds.
  const viewer = useViewer();
  const viewerOpen = viewer.open;
  // Show pins over the top card's picture. Read the picture from the viewer so Forward also restores pins.
  const zoomUrl = viewer.open && viewer.items.length === 1 && viewer.items[0]?.kind === 'image' ? viewer.items[0].url : null;
  const b = useBoard(boardId, tick, SOURCE, run ?? null, signedOut);
  const [slipShown, setSlipShown] = useState<NonNullable<typeof b.slip> | null>(null);
  // Initialize the Taste grid cover from the board response. Picture card details can set the cover
  // or remove it from the selected card.
  const [myCover, setMyCover] = useState<{ board: string; card: string | null } | null>(null);
  const coverCard = myCover?.board === boardId ? myCover.card : b.board?.cover?.by === 'person' ? b.board.cover.cardId : null;
  const toggleCover = (card: string): void => {
    const on = coverCard !== card;
    void api.cover(boardId, card, on).then((r) => {
      if (!r.ok) return;
      setMyCover({ board: boardId, card: r.data.cover?.by === 'person' ? r.data.cover.cardId : null });
      track('board_cover_set', { on });
    });
  };
  // Use the board's saved tags, project and archive status until the next local save.
  const [infoOpen, setInfoOpen] = useState(false);
  const [myMarks, setMyMarks] = useState<{ board: string; marks: BoardMarks } | null>(null);
  const boardMarks = myMarks?.board === boardId ? myMarks.marks : b.board ? marksOf(b.board) : null;
  useEffect(() => { if (b.slip) setSlipShown(b.slip); }, [b.slip]);
  // Remove a hidden board immediately when Hidden turns off, before the next response.
  const hiddenNow = useHidden().on;
  const locked = b.read === 'hidden' || Boolean(b.board?.hidden && !hiddenNow);
  const [filters, setFilters] = useState<BoardGridFilters>(() => gridFilters(boardId));
  // The run across boards (screens/run.ts): a stint's section line and its handoff; on a whole board, Up next.
  const atEnd = Boolean(b.board) && !b.top;
  const stint = useStint(b, boardId, run ?? null, atEnd);
  const queue = useQueue(b, boardId, run ?? null, atEnd, b.round.some((c) => !b.votes.get(c.id)) || Boolean(b.board?.next));
  const wide = useWide();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(panelChoice);
  const [drag, setDrag] = useState<BoardDrag | undefined>(undefined);
  const [request, setRequest] = useState<{ dir: BoardDir; id: number; board: string; card: string } | undefined>(undefined);
  const [opening, setOpening] = useState<Opening>('idle');
  // Track the card that received the four-answer hint this visit, whether a three-answer card
  // already showed its hint, and the hint text.
  const [hinted, setHinted] = useState<{ id: string; three: boolean; line: Line | undefined; over: Line | undefined }>({ id: '', three: false, line: undefined, over: undefined });
  // Widen the laptop column for landscape pictures on the top card.
  const [shape, setShape] = useState<{ id: string; aspect: number } | null>(null);
  // The end screen's fill plays on its first draw in this opening, the reveal when the predictions are first shown.
  const endSeen = useRef(false);
  const revealSeen = useRef(b.revealed);
  // Push #results above the board so Back and the iOS edge swipe close it.
  const [results, setResults] = useState<{ open: boolean; seg: 'answers' | 'calls' }>({ open: false, seg: 'answers' });
  // Keep Results mounted through its closing animation.
  const [resultsMounted, setResultsMounted] = useState(false);
  useEffect(() => {
    if (results.open) { setResultsMounted(true); return undefined; }
    const t = setTimeout(() => setResultsMounted(false), 520);
    return () => clearTimeout(t);
  }, [results.open]);
  const openResults = (seg: 'answers' | 'calls'): void => {
    if (!results.open && window.location.hash !== '#results') window.history.pushState(window.history.state, '', '#results');
    // Results ends the pin mode; an open note is kept first, as a lock keeps it.
    if (pinNote) saveNote(draftOf(pinNote));
    pinEvent({ type: 'results' });
    setResults({ open: true, seg });
    setSheetOpen(false);
  };
  const closeResults = (): void => {
    if (window.location.hash === '#results') window.history.back();
    else setResults((r) => ({ ...r, open: false }));
  };
  useEffect(() => {
    const onPop = (): void => { if (window.location.hash !== '#results') setResults((r) => ({ ...r, open: false })); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // A request from N to put the cursor in the panel's comment bar.
  const [noteFocus, setNoteFocus] = useState(0);
  // Placing a pin, writing its note and a picked comment are one mode (pin-mode.ts). The note is a saved pin or a
  // new one (x, y) that is kept only once its note has words.
  const [mode, pinEvent] = useReducer(pinMode, IDLE);
  const pinNote = noteOf(mode);
  const placing = placingOf(mode);
  const selectedPin = selectedOf(mode);
  const detailsOpen = wide ? panelOpen : sheetOpen;
  const setDetails = (open: boolean): void => {
    if (wide) {
      if (open !== panelOpen) track('deck_details', { shown: open });
      setPanelOpen(open);
      keepPanelChoice(open);
    } else setSheetOpen(open);
    if (!open && pinNote?.inline) pinEvent({ type: 'done' });
  };
  const held = b.top ? b.votes.get(b.top.id) : undefined;
  // Report deck_opened once per board.
  useEffect(() => {
    if (b.board) track('deck_opened', { wide, cards: b.cards.length > 0 });
  }, [b.board?.boardId]);
  // The drawer answers 280 ms after its button, from that render's closure; a board that locked meanwhile has no
  // card to fly, so the tap is saved as it is (the page keeps the board's hidden flag on the write).
  const lockedNow = useRef(locked);
  lockedNow.current = locked;
  // A different board or voter can have the same card ID. Cancel during commit, before a waiting timer can
  // fire on the new card. A Hidden lock on the same card still saves the tap as above.
  const drawerAnswer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => () => clearTimeout(drawerAnswer.current), [boardId, b.board?.voterId, b.top?.id]);
  // The card on top now, for a tap that answers later: it answers the card it was made on, or nothing.
  const topNow = useRef(b.top?.id);
  topNow.current = b.top?.id;
  const cardMenuOpen = useRef(false);
  const ask = (dir: BoardDir, onCard?: string): void => {
    if (!b.top || !b.answers?.answers.some((a) => a.dir === dir)) return;
    if (onCard !== undefined && topNow.current !== onCard) return;
    if (lockedNow.current) b.answer(dir);
    else setRequest({ dir, id: Date.now(), board: boardId, card: b.top.id });
  };

  // Handle board shortcuts in the capture phase, before card shortcuts. Arrows answer new cards.
  // On answered cards, Left and Right navigate and Up and Down do nothing. Digits 1 to 4 select
  // answer strength. S skips, and Z or Backspace rewinds. Space, Enter, I and Down on three-answer
  // boards control details. Escape closes details and N focuses the comment bar in the open panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // Capture runs before Card actions. Focus moves after the menu opens and can linger
      // while it closes. Use the open state for both edges, so Skip then Left still works.
      if (cardMenuOpen.current) {
        if (e.key !== 'Escape' && !(e.target instanceof Element && e.target.closest('[role="menu"]'))) e.preventDefault();
        return;
      }
      if (viewerOpen) {
        // The viewer's picture takes a pin while placing is on; Escape ends placing before it closes the viewer.
        if (zoomUrl && placing && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pinEvent({ type: 'escape' }); return; }
        if (zoomUrl && (e.key === 'c' || e.key === 'C') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !inField(e.target) && pins) { e.preventDefault(); pinEvent({ type: 'place' }); return; }
        // F toggles the picture unless a field has focus.
        if (zoomUrl && (e.key === 'f' || e.key === 'F') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !inField(e.target)) {
          e.preventDefault();
          closeViewer();
        }
        return;
      }
      // During automatic handoff, any key except the three Continue shortcuts stops the countdown.
      if (stint.handoff && !['Enter', ' ', 'ArrowRight', 'Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) stint.stopAuto();
      // Only Z in the grid accepts repeated key presses so holding it keeps undoing votes.
      const gridUndoKey = grid && (e.key === 'z' || e.key === 'Z' || e.key === 'Backspace');
      if ((e.repeat && !gridUndoKey) || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.isComposing || pinNote) return;
      if (e.shiftKey && ARROWS[e.key]) return;
      if (inField(e.target)) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      // A locked board takes no keys: I does not open its details, and S, Z and the arrows do not move its cards.
      if (locked) return;
      if (results.open) {
        if (e.key === 'Escape') { e.preventDefault(); closeResults(); }
        return;
      }
      // Grid buttons submit votes. R opens Results and Z or Backspace undoes the last grid vote.
      if (grid) {
        if ((e.key === 'r' || e.key === 'R') && b.board) { e.preventDefault(); openResults('answers'); }
        else if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && b.board) {
          e.preventDefault();
          if (!b.undoGrid()) showToast('Nothing to undo.', 2600);
        }
        return;
      }
      if ((e.key === 'r' || e.key === 'R') && b.board) { e.preventDefault(); openResults('answers'); return; }
      // Enter, Space or Right continues at a handoff. Focused links and buttons keep Enter and Space.
      if (stint.handoff && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) {
        const tag = e.target instanceof HTMLElement ? e.target.tagName : '';
        if ((e.key === 'Enter' || e.key === ' ') && (tag === 'A' || tag === 'BUTTON')) return;
        e.preventDefault();
        stint.go();
        return;
      }
      if (!b.board || !b.top || !b.answers) {
        if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && b.board) { e.preventDefault(); b.rewind(); }
        return;
      }
      if (placing && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pinEvent({ type: 'escape' }); return; }
      if ((e.key === 'c' || e.key === 'C') && pins && topFace?.picture) { e.preventDefault(); e.stopPropagation(); pinEvent({ type: 'place' }); return; }
      if (!wide && sheetOpen) {
        if (e.key === 'Escape') { e.preventDefault(); setDetails(false); }
        return;
      }
      // Leave keyboard activation to the focused control.
      if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element && e.target.closest('a, button, summary, [role="button"]')) return;
      const done = (): void => { e.preventDefault(); e.stopPropagation(); };
      const four = b.answers.answers.length === 4 || b.answers.answers.some((a) => a.dir === 'down');
      const dir = ARROWS[e.key];
      if (dir && !(dir === 'down' && !four)) {
        done();
        if (held) { if (dir === 'left') b.previous(); else if (dir === 'right') b.skip(); return; }
        ask(dir);
        return;
      }
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const digit = /^[1-9]$/.test(k) ? Number(k) : 0;
      if (digit) {
        const a = b.answers.byStrength[digit - 1];
        if (a) { done(); ask(a); }
        return;
      }
      if (k === 's') { done(); b.skip(); return; }
      if (k === 'f') { if (topFace?.picture) { done(); showPicture(); } return; }
      if (k === 'z' || k === 'Backspace') { done(); b.rewind(); return; }
      if (k === 'n' && wide && detailsOpen) { done(); setNoteFocus(Date.now()); return; }
      if (k === ' ' || k === 'Enter' || k === 'i' || k === 'ArrowDown' || (k === 'Escape' && wide && detailsOpen)) {
        done();
        setDetails(wide ? !detailsOpen : true);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // Dropping a new pin opens its note. Dragging a pin saves its new position. A tap or a hold
  // without movement opens its note.
  const cardPins = b.top ? (b.pins.get(b.top.id) ?? []) : [];
  const marks: BoardPinMark[] = [
    ...cardPins.flatMap((p) => (p.x !== undefined && p.y !== undefined ? [{ n: p.n, x: p.x, y: p.y, text: p.text, revision: JSON.stringify([boardId, b.board?.voterId, b.top?.id, p.t]) }] : [])),
    ...(pinNote && !pinNote.saved && pinNote.x !== undefined && pinNote.y !== undefined && b.top && pinNote.cardId === b.top.id ? [{ n: pinNote.n, x: pinNote.x, y: pinNote.y, text: '' }] : []),
  ];
  // Track draft text as it changes. Closing the full-screen viewer with Done, F or an edge swipe
  // remounts the note on the board, where the draft restores any unsaved text.
  const pinText = useRef<{ key: string; text: string } | null>(null);
  const draftOf = (p: { cardId: string; n: number; text: string }): string => (pinText.current?.key === noteKey(p) ? pinText.current.text : p.text);
  const inlineNote = pinNote?.inline && pinNote.cardId === b.top?.id ? pinNote : null;
  // If another device deletes the comment during an edit, keep the row until Save or Cancel.
  const thread = [...cardPins];
  if (inlineNote && !thread.some((p) => p.n === inlineNote.n)) thread.push(inlineNote);
  const comments: BoardComment[] = thread.sort((a, c) => a.n - c.n).map((p) => ({
    n: p.n, text: p.text, ...(p.x !== undefined && p.y !== undefined ? { x: p.x, y: p.y } : {}), ...(p.t ? { time: { label: when(p.t), iso: p.t } } : {}),
  }));
  const openPin = (n: number, inline = false): void => {
    const p = b.top ? cardPins.find((x) => x.n === n) : undefined;
    if (b.top && p) pinEvent({ type: 'open', pin: { ...p, cardId: b.top.id, saved: true, ...(inline ? { inline: true as const } : {}) } });
    else pinEvent({ type: 'select', n });
  };
  const pins = b.top && !signedOut && b.read !== 'signedOut' ? {
    marks,
    comments,
    placing,
    onPlace: (on: boolean) => pinEvent({ type: 'place', on }),
    ...(pinNote && b.top && pinNote.cardId === b.top.id ? { active: pinNote.n } : selectedPin !== null ? { active: selectedPin } : {}),
    ...(selectedPin !== null ? { selected: selectedPin } : {}),
    onSelect: (n: number | null) => pinEvent({ type: 'select', n }),
    onRemove: (n: number) => {
      // Delete from the editor must check the version the reader opened.
      const editing = inlineNote?.n === n;
      const original = editing ? inlineNote : cardPins.find((p) => p.n === n);
      if (!b.top || !original) return;
      b.pinRemove(b.top.id, original);
      pinEvent(editing ? { type: 'remove' } : { type: 'select', n: null });
    },
    onOpen: (n: number) => openPin(n),
    onEdit: (n: number) => openPin(n, true),
    ...(inlineNote ? { edit: {
      n: inlineNote.n,
      text: draftOf(inlineNote),
      onSave: (text: string) => { saveNote(text, true); pinEvent({ type: 'done' }); },
      onCancel: () => pinEvent({ type: 'done' }),
    } } : {}),
    onDrop: (d: BoardPinDrop) => {
      const id = b.top?.id;
      if (!id) return;
      if (d.n === null) pinEvent({ type: 'drop', draft: { cardId: id, n: b.nextPin(id), text: '', saved: false, x: d.x, y: d.y } });
      else if (d.moved) {
        const original = cardPins.find((p) => p.n === d.n);
        if (original) b.pinMove(id, original, d.x, d.y);
      } else openPin(d.n);
    },
  } : undefined;
  // Only the thread's Save action can commit an inline edit. A blank edit cannot delete a comment.
  const saveNote = (text: string, explicit = false): void => {
    if (!pinNote || (pinNote.inline && (!explicit || !text.trim()))) return;
    const { cardId, x, y, saved } = pinNote;
    if (!saved) { b.pinAdd(cardId, x, y, text); return; }
    // Compare with the words we opened, even if another device has since changed this comment.
    // A textarea normalizes line endings and the Board trims before sending.
    const words = (s: string): string => s.replace(/\r\n?/g, '\n').trim();
    if (words(text) !== words(pinNote.text)) b.pinEdit(cardId, pinNote, text);
  };
  const pinBar = pinNote && !pinNote.inline ? (
    <BoardPinNote
      key={noteKey(pinNote)}
      n={pinNote.x !== undefined ? pinNote.n : 0}
      card={b.cards.find((c) => c.id === pinNote.cardId)?.n ?? 0}
      text={draftOf(pinNote)}
      saved={pinNote.saved}
      onDone={(text) => {
        saveNote(text);
        pinEvent({ type: 'done' });
      }}
      onRemove={() => {
        if (pinNote.saved) b.pinRemove(pinNote.cardId, pinNote);
        pinEvent({ type: 'remove' });
      }}
    />
  ) : null;
  // While a pin is being placed the bar says so and ends it; an open note takes its place.
  const note = pinBar ?? (placing && pins ? <BoardPlacingBar onCancel={() => pinEvent({ type: 'escape' })} /> : null);
  // Placing and a picked comment belong to one card.
  useLayoutEffect(() => { pinEvent({ type: 'card' }); }, [boardId, b.board?.voterId, b.top?.id]);
  // Give this render one chance to start the motion. All cards can take the stage away without
  // changing the top card. Opening any tile later must never replay an interrupted edit.
  useEffect(() => { if (request) setRequest(undefined); }, [request]);
  // This preview belongs to the departing card even when All cards interrupts an edit.
  useLayoutEffect(() => {
    cardMenuOpen.current = false;
    setDrag(undefined);
  }, [grid, locked, boardId, b.top?.id]);
  // Closing the viewer ends placing and a picked comment; an open note stays and is drawn on the board.
  const viewerWas = useRef(viewerOpen);
  useEffect(() => {
    if (viewerWas.current && !viewerOpen) pinEvent({ type: 'viewer-close' });
    viewerWas.current = viewerOpen;
  }, [viewerOpen]);
  // The phone's drawer takes the focus, so a note opened while it is up is drawn inside it.
  const noteInDrawer = Boolean(note) && !wide && sheetOpen;
  // The viewer showing this card's picture: its pins go over the picture, and an open note is drawn over the viewer.
  const topPicture = b.top ? b.faces.get(b.top.id)?.picture?.url : undefined;
  const zoomOn = zoomUrl !== null && topPicture === zoomUrl && Boolean(pins);
  useEffect(() => { setViewerLayer(zoomOn ? zoomPinsLayer : null); }, [zoomOn]);
  useEffect(() => {
    publishZoomPins(zoomOn && pins ? { marks: pins.marks, placing, onOpen: pins.onOpen, onDrop: pins.onDrop, ...(pins.active ? { active: pins.active } : {}), ...(note ? { note } : {}) } : null);
  });
  // A pin's note open when the board locks: the bar goes at once (it shows the pin's words), and what its field held
  // is saved as Done would save it. The field's words are followed here because the bar is gone by the time the
  // effect below runs.
  useEffect(() => {
    pinText.current = pinNote ? { key: noteKey(pinNote), text: pinNote.text } : null;
    if (!pinNote) return undefined;
    const key = noteKey(pinNote);
    const onInput = (e: Event): void => {
      if (e.target instanceof HTMLTextAreaElement && e.target.closest('[data-slot="board-pin-note"], [data-slot="card-comment-edit"]')) pinText.current = { key, text: e.target.value };
    };
    document.addEventListener('input', onInput, true);
    return () => document.removeEventListener('input', onInput, true);
  }, [pinNote]);
  // Words in the comment bar when the board locks are sent as a comment at once, with the hidden flag they were typed under.
  useEffect(() => { if (locked) b.sendDraft(false); }, [locked]);
  // The mode ends with the lock; the effect below saves an open note first, from this render's value.
  useEffect(() => { if (locked) pinEvent({ type: 'lock' }); }, [locked]);
  useEffect(() => {
    if (!locked || !pinNote) return;
    saveNote(draftOf(pinNote));
    // Once, when the board locks.
  }, [locked]);

  // On four-answer boards, show hints on the first four unanswered cards across boards on this device.
  // Also handle the first three-answer card during this visit.
  const fourBoard = b.board?.spec && typeof b.board.spec.meta === 'object' && b.board.spec.meta !== null && (b.board.spec.meta as { answers?: unknown }).answers === 4;
  const threeHere = Boolean(fourBoard && b.answers && !b.answers.answers.some((a) => a.dir === 'up'));
  const hintFor = b.top && fourBoard && !held && !signedOut && b.read !== 'signedOut'
    && (hinted.id === b.top.id || hintSeen() < HINT_MAX || (threeHere && !hinted.three)) ? b.top.id : '';
  const hint = hintFor && b.answers ? {
    id: hintFor,
    onHint: (shown: boolean) => {
      if (!b.answers || hinted.id === hintFor) return;
      const first = !hinted.id;
      hintBump();
      const word = (d: BoardDir): string => b.answers?.answers.find((a) => a.dir === d)?.label ?? '';
      let line: Line | undefined;
      if (!shown) {
        const order: BoardDir[] = ['left', 'down', 'up', 'right'];
        line = { text: '', parts: order.flatMap((d) => {
          const a = b.answers?.answers.find((x) => x.dir === d);
          if (!a) return [];
          return [{ text: d === 'right' ? `${a.label} →` : `${{ left: '←', down: '↓', up: '↑' }[d]} ${a.label}`, tone: a.tone }];
        }) };
      } else if (threeHere && !hinted.three) line = { text: 'Three answers on this card: left, down or right.' };
      else if (first) line = { text: word('up') ? `Up is ${word('up')} now. ${word('down')} moved down.` : `${word('down')} moved down.` };
      // The hint's line replaces the line that was showing, until the next answer, skip or rewind says something.
      setHinted({ id: hintFor, three: hinted.three || threeHere, line, over: b.last });
    },
  } : undefined;
  const hintLine = hinted.line && b.top && hinted.id === b.top.id && b.last === hinted.over ? hinted.line : undefined;

  // Open the top card's picture in the feed's viewer without Share (lib/viewer.ts).
  const showPicture = (): void => {
    const p = topFace?.picture;
    if (!p) return;
    if (!wide) setSheetOpen(false);
    openViewer([{ kind: 'image', url: p.url, title: topFace.title || `#${topFace.n}` }], 0, null, { share: false });
  };

  const chip = held && b.answers ? b.answers.answers.find((a) => a.dir === b.answers?.dirOf(held)) : undefined;

  const r = b.board && resultsMounted ? resultsOf(b.board, b.round, b.votes, b.pins, b.revealed, b.predictor) : null;
  const resultsView = r ? (
    <BoardResults
      open={results.open}
      onClose={closeResults}
      segment={results.seg}
      onSegment={(seg) => setResults((x) => ({ ...x, seg }))}
      predictionsLabel={r.calls ? (r.many ? 'Predictions' : `${r.agent}’s predictions`) : null}
      answers={{ heading: r.heading, rows: r.rows }}
      {...(r.calls ? { calls: r.calls.sealed ? { sealed: true as const, text: r.calls.text, button: r.many ? 'Show the predictions' : `Show ${r.agent}’s predictions`, onShow: () => b.reveal() } : { ...r.calls, agent: r.agent } } : {})}
      onJump={(id) => { closeResults(); b.jumpTo(id); }}
      {...(r.calls && b.each.possible ? { each: { on: b.each.on, onChange: b.each.set, text: `Off, ${b.each.agent ? `${b.each.agent}’s predictions` : 'the predictions'} stay sealed until you show them. On, each one turns over after your answer; seeing them can sway the answers that follow, so those votes are marked.` } } : {})}
    />
  ) : null;

  const title = locked || !b.board ? '' : barTitle(b.board);
  const total = b.cards.length;
  // Prefetch pictures for the two cards after the three already rendered.
  const ahead = b.cards.slice(b.index + 3, b.index + 5).map((c) => b.faces.get(c.id)?.picture?.url).filter((u): u is string => Boolean(u));
  const stack = b.cards.slice(b.index, b.index + 3).map((c) => b.faces.get(c.id)).filter((c): c is BoardCardData => Boolean(c));
  const topFace = b.top ? b.faces.get(b.top.id) : undefined;
  const ended = Boolean(b.board) && !b.top;
  // Refresh the streak after the round's writes complete so today's arc includes the last answer.
  const [streakDays, setStreakDays] = useState<Record<string, Day> | null>(null);
  const [streakFailed, setStreakFailed] = useState(false);
  useEffect(() => {
    setStreakDays(null);
    setStreakFailed(false);
    if (!ended || run) return undefined;
    let live = true;
    const stop = whenIdle(b.writing, () => {
      void api.tasteProfile().then((r) => { if (!live) return; if (r.ok) setStreakDays(daysOf(r.data.profile.hours)); else setStreakFailed(true); });
    });
    return () => { live = false; stop(); };
  }, [ended, Boolean(run)]);
  const endPlay = { fill: ended && !endSeen.current, reveal: ended && b.revealed && !revealSeen.current };
  useEffect(() => {
    if (ended) endSeen.current = true;
    if (ended && b.revealed) revealSeen.current = true;
  });
  // Reveal predictions once per completed round unless Settings keeps them sealed (hub:end-sealed).
  // Run handoffs skip the reveal. Results and unfinished rounds stay sealed. predictorsOf counts
  // only the current voter's predictions and shared predictions.
  const autoShown = useRef<string | null>(null);
  // Report the first prediction tooltip once per board. Keep the board ID because navigation
  // can reuse this screen.
  const tipTold = useRef<string | null>(null);
  useEffect(() => {
    if (!ended || run || locked || !b.board || b.revealed || endSealedGet()) return;
    const key = `${boardId}:${b.board.sitting}`;
    if (autoShown.current === key) return;
    if (!predictorsOf(b.board).some((p) => b.round.some((c) => p.calls.has(c.id)))) return;
    autoShown.current = key;
    b.reveal();
    track('deck_predictions_shown', { by: 'default' });
  }, [ended, run, locked, b.board, b.revealed]);

  // Open a finished board in the grid only on the first visit to it in this screen. Finishing here
  // keeps the end screen, and selecting a grid card opens that card. A board with another round
  // waiting is still unfinished and offers Start round N on the end screen.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    // A copy of the board is not the first look: the board as the server holds it decides.
    if (!b.board || b.copied || b.board.boardId !== boardId || opened.current === boardId) return;
    opened.current = boardId;
    if (ended && !b.board.next && !grid && !run && !locked && !b.pass) go({ screen: 'board', boardId, view: 'grid' }, 'replace');
  }, [b.board, b.copied, boardId]);

  // Show controls and progress only for an available board. Locked, missing or loading boards show a status line.
  const live = Boolean(b.board) && !locked && b.read !== 'missing' && !signedOut && b.read !== 'signedOut';
  // The grid replaces the swipe board. Temporary overlays hide Stop, but a laptop's side panel leaves it usable.
  const drawer = !wide && (infoOpen || Boolean(sheetOpen && topFace && b.answers));
  const talk = useTalk({
    boardId, topCard: b.top?.id ?? '', grid, ended, hidden: b.board?.hidden === true,
    cover: results.open ? 'results' : viewerOpen ? 'viewer' : drawer ? 'drawer' : pinNote ? 'pin' : null,
    ready: b.board?.boardId === boardId,
    cardNumber: (id) => b.board?.cardList.find((c) => c.id === id)?.n ?? null,
    find: (id) => { b.jumpTo(id); setDetails(true); },
    away: locked || b.read === 'missing' || signedOut || b.read === 'signedOut' || (!b.board && b.read === 'failed'),
  });
  const slow = useSlow(!b.board && b.read === 'loading');
  let stage: ReactNode;
  if (signedOut || b.read === 'signedOut') stage = <EmptyState title={SIGN_IN_LINE} />;
  else if (locked) stage = <HiddenLink what="board" />;
  else if (b.read === 'missing') stage = <EmptyState title="No such board" detail="It may have been removed. Go back to Taste." />;
  // If loading fails without a cached board, offer a retry.
  else if (!b.board && b.read === 'failed') stage = <Notice title="Can not load this board" text="The connection dropped or the server did not answer." action={{ label: 'Try again', onPress: b.reload }} />;
  // Delay the card placeholder by 200 ms to avoid a flash on fast loads. Flag a slow connection
  // after a few seconds.
  else if (!b.board) stage = <><BoardCardSkeleton />{slow ? <Notice title={SLOW_LINE} text="The board is on its way." /> : null}</>;
  else if (ended && b.board && stint.handoff) stage = <RunHandoff {...stint.handoff} more={[...stint.handoff.more, ...(b.canRewind ? [{ label: endRewindLabel(b), onClick: () => { stint.stopAuto(); b.rewind(); } }] : [])]} />;
  else if (ended && b.board) {
    const end = endProps(b, opening, setOpening, endPlay, openResults)!;
    stage = <BoardEnd {...end} {...(streakDays ? { top: <StreakTop compact days={streakDays} titleOf={(id) => (id === boardId ? b.board?.title ?? null : null)} /> } : !run ? { top: emptyStreakTop(), topHold: streakFailed ? 'gone' as const : 'loading' as const } : {})} {...(!end.next && queue ? { next: queue } : {})} onTip={() => { if (tipTold.current !== boardId) { tipTold.current = boardId; track('deck_end_tip', {}); } }} />;
  }
  else {
    stage = (
      <ContextMenu label="Card actions" touch={false} targetKey={JSON.stringify([boardId, b.top?.id, held])}
        onOpenChange={(open) => { cardMenuOpen.current = open; }}
        items={locked ? [] : cardMenu(held ? [] : (b.answers?.answers ?? []), {
          ask, skip: b.skip, rewind: b.rewind, canRewind: b.canRewind, rewindLabel: b.rewindStep?.label,
          ...(held && b.index > 0 ? { previous: b.previous } : {}),
        })}>
      <BoardCard
        cards={stack}
        answers={b.answers?.answers ?? []}
        onAnswer={(dir, by) => {
          // The card says what asked. A swipe has no request: on a card that holds an answer it moves on (right) or
          // back (left) and writes nothing, as the arrow keys do. A button or digit that asks for an answer keeps
          // changing it.
          const swiped = by !== 'request';
          if (held && swiped) { if (dir === 'left') b.previous(); else if (dir === 'right') b.skip(); return; }
          b.answer(dir);
        }}
        onOpenDetails={() => setDetails(true)}
        onOpenPicture={showPicture}
        onDragChange={setDrag}
        {...(request && request.board === boardId && request.card === b.top?.id ? { request } : {})}
        {...(pins ? { pins } : {})}
        {...(b.enter ? { enter: b.enter } : {})}
        {...(chip ? { chip } : {})}
        answered={Boolean(held)}
        canPrevious={b.index > 0}
        onShape={(aspect) => { if (b.top) setShape({ id: b.top.id, aspect }); }}
        {...(hint ? { hint } : {})}
        ahead={ahead}
      />
      </ContextMenu>
    );
  }

  if (grid && b.board && live) {
    return (
      <BoardGrid
        view={gridView(b.board, b.faces, b.votes, b.notes, filters, b.revealed)}
        {...(b.unsaved.size ? { banner: { text: notSavingText(b.unsaved), action: { label: 'Retry saving', onPress: b.retrySaving } } } : {})}
        filters={filters}
        onFilters={(f) => {
          setFilters(f);
          try { window.localStorage.setItem(gridKey(boardId), JSON.stringify(f)); } catch { /* storage off: the filters hold for this page */ }
        }}
        onVote={b.voteOn}
        onOpen={(id) => { b.jumpTo(id); go({ screen: 'board', boardId }); }}
        onResults={() => openResults('answers')}
        rail={rail}
        overlay={resultsView}
      />
    );
  }

  // Keep the last slip mounted while it turns back after 1.8 seconds.
  return (
    <BoardShell
      subject={JSON.stringify([boardId, b.board?.voterId, b.top?.id])}
      overlay={<>{boardMarks && b.board && !locked ? <BoardInfoSheet open={infoOpen} onOpenChange={setInfoOpen} boardId={boardId} marks={boardMarks} fallback={boardMarks.projectSet ? null : b.board.project} hidden={Boolean(b.board.hidden)} onSaved={(m) => setMyMarks({ board: boardId, marks: m })} onArchived={() => back({ screen: 'taste' })} /> : null}{locked ? null : resultsView}{note && !noteInDrawer && !locked && !zoomOn ? note : null}</>}
      land={Boolean(b.top && shape && shape.id === b.top.id && shape.aspect > 0 && shape.aspect < 0.8)}
      {...(stint.section ? { section: stint.section } : {})}
      {...(slipShown ? { slip: <BoardSlip key={slipShown.id} agent={slipShown.agent} answer={{ label: slipShown.label, ...(slipShown.tone ? { tone: slipShown.tone } : {}) }} word={slipShown.word} {...(slipShown.why ? { why: slipShown.why } : {})} {...(slipShown.more ? { more: slipShown.more.map((x) => ({ agent: x.agent, answer: { label: x.label, ...(x.tone ? { tone: x.tone } : {}) }, word: x.word })) } : {})} on={Boolean(b.slip)} /> } : {})}
      panelOpen={wide && detailsOpen && Boolean(topFace) && !locked}
      rail={rail}
      bar={<NavBar variant="board" title={title} count={b.board && !locked ? (b.pass ? `pass ${b.pass.at} / ${b.pass.of}` : `${b.done} / ${total}`) : undefined} countRoll={!b.pass} back={{ label: boardBack(), onClick: () => back({ screen: 'taste' }) }} {...(talk.button || live || (boardMarks && !locked) ? { actions: <>{talk.button ? <TalkButton {...talk.button} /> : null}{live ? <NavBarTextButton label="Results" onClick={() => openResults('answers')} /> : null}{boardMarks && !locked ? <IconButton variant="bar" glyph="gear" title="Settings" label="Settings" onClick={() => setInfoOpen(true)} /> : null}</> } : {})} />}
      progress={live ? <ProgressBar variant="board" done={b.done} total={Math.max(1, total)} label={`${b.done} of ${total} answered`} /> : null}
      talk={live && talk.report ? <TalkReport {...talk.report} /> : null}
      stage={stage}
      controls={
        live && !ended ? <BoardControls
          answers={b.answers?.answers ?? []}
          onAnswer={ask}
          onRewind={b.rewind}
          onSkip={b.skip}
          canRewind={b.canRewind}
          {...(b.rewindStep ? { rewindLabel: b.rewindStep.label } : {})}
          ended={ended}
          answered={Boolean(held)}
          {...(drag ? { drag } : {})}
          {...(b.earlier && !detailsOpen ? { last: { text: 'Check comment', action: { label: 'View', onPress: () => setDetails(true) } } } : hintLine ? { last: hintLine } : b.last ? { last: b.last } : held && b.answers ? { last: { text: `#${b.top?.n ?? ''} · ${b.answers.labelOf(held)}`, ...(b.answers.toneOf(held) ? { tone: b.answers.toneOf(held)! } : {}) } } : {})}
        /> : null
      }
      details={
        // Remove the card, details and comment bar when the board locks.
        topFace && b.top && b.answers && !locked ? (
          <BoardDetails
            open={detailsOpen}
            onOpenChange={setDetails}
            card={topFace}
            answers={b.answers.answers}
            {...(held && b.answers.dirOf(held) ? { chosen: b.answers.dirOf(held)! } : {})}
            onAnswer={(dir) => {
              if (wide) { ask(dir); return; }
              setSheetOpen(false);
              const onCard = b.top?.id;
              clearTimeout(drawerAnswer.current);
              drawerAnswer.current = setTimeout(() => ask(dir, onCard), DRAWER_ANSWER_MS);
            }}
            {...(pins ? { comment: { value: b.draft, onChange: b.setDraft, onSend: b.sendDraft, ...(b.earlier ? { earlier: b.earlier } : {}) } } : {})}
            {...(b.board && (b.revealed || b.each.on) ? { predictions: drawerCalls(b.board, b.top, held) } : {})}
            {...(pins ? { pins } : {})}
            {...(noteInDrawer ? { pinNote: note } : {})}
            noteFocus={noteFocus}
            {...(topFace?.picture ? { onOpenPicture: showPicture } : {})}
            {...(topFace?.picture && b.board ? { cover: { on: coverCard === b.top.id, onToggle: () => toggleCover(b.top!.id) } } : {})}
          />
        ) : undefined
      }
    />
  );
}
