// useStint plays a set of cards at /taste/<board>?run=<ids>. Track the board's turn and answer count.
// At the handoff, add unanswered cards to this board's skip list and request the next plan after writes
// settle. Show the completed work, next board and section, and Continue. Rewind restores the current set.
//
// useQueue offers the next set of cards after a whole board is complete.

import { useEffect, useRef, useState } from 'react';
import type { BoardState } from '@humanctl/board/use-board';
import { stintSection } from '@humanctl/board/run';
import type { BoardEndProps } from '@humanctl/ui/blocks/board-end';
import type { RunHandoffProps } from '@humanctl/ui/blocks/run-handoff';
import { hueOf } from '@humanctl/ui/ios/avatar-tile';

import { track } from '../lib/analytics';
import { runAutoGet } from '../lib/appearance';
import { hiddenOn, useHidden } from '../lib/hidden';
import { back, go } from '../lib/route';
import { askRun, runLoad, runSave, type RunReply } from '../lib/run';

const num = (n: number): string => Number(n || 0).toLocaleString('en-US');
const cards = (n: number): string => `${num(n)} ${n === 1 ? 'card' : 'cards'}`;

/**
 * Wait for 200 ms without pending writes or until four seconds pass. Count 60 ms polls so the
 * timeout still advances with a frozen clock.
 */
export function whenIdle(writing: () => boolean, cb: () => void): () => void {
  let polls = 0;
  let quiet = 0;
  let t: ReturnType<typeof setTimeout> | undefined;
  const poll = (): void => {
    polls += 1;
    quiet = writing() ? 0 : quiet + 1;
    if (quiet > 200 / 60 || polls > 4000 / 60) cb(); else t = setTimeout(poll, 60);
  };
  poll();
  return () => { if (t) clearTimeout(t); };
}

/** Pressing outside Continue, using another key or rewinding cancels automatic opening for this handoff. */
export interface Stint { section: string | null; handoff: RunHandoffProps | null; go: () => void; stopAuto: () => void }

/** Explain on the next board why hidden boards left the run. */
const LOCKED_NOTE = 'Hidden boards are locked here, so this run goes on without them.';
/** A refused ask behind the Hidden lock (routes/hidden-lock gate: 401 with locked: true). */
const lockRefused = (r: { ok: boolean; status: number; data?: unknown }): boolean =>
  !r.ok && r.status === 401 && typeof r.data === 'object' && r.data !== null && (r.data as { locked?: unknown }).locked === true;

/** With Open by itself enabled in Settings, fill Continue for three seconds before moving on. */
const AUTO_MS = 3000;

export function useStint(b: BoardState, boardId: string, run: string[] | null, ended: boolean): Stint {
  const key = run?.join(',') ?? '';
  const [reply, setReply] = useState<{ data: RunReply; hidden: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  const [said, setSaid] = useState<{ did: number; left: number; answered: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const shown = useRef(false);

  // Record the current board and cards so the run can resume.
  useEffect(() => {
    if (!run) return;
    const m = runLoad();
    if (m.played[m.played.length - 1] !== boardId) m.played.push(boardId);
    m.cur = { boardId, cards: run };
    runSave(m);
    shown.current = false;
    setReply(null);
    setSaid(null);
  }, [boardId, key]);

  // Count answers in this run and subtract any that are undone.
  const doneWas = useRef<number | null>(null);
  useEffect(() => {
    if (!run || !b.board) return;
    if (doneWas.current === null) { doneWas.current = b.done; return; }
    const d = b.done - doneWas.current;
    doneWas.current = b.done;
    if (!d) return;
    const m = runLoad();
    m.answered = Math.max(0, m.answered + d);
    runSave(m, true);
  }, [b.done, b.board ? 1 : 0, key]);

  // The end of the stint: the handoff, and one ask for the plan once the writes are in.
  useEffect(() => {
    if (!run || !b.board) return undefined;
    if (!ended) {
      // Rewinding from the handoff resumes the current cards.
      if (shown.current) {
        shown.current = false;
        const m = runLoad();
        m.cur = { boardId, cards: run };
        runSave(m);
      }
      return undefined;
    }
    if (shown.current && !asked) return undefined;
    shown.current = true;
    const again = asked < 0;
    const m = runLoad();
    const left = b.round.filter((c) => !b.votes.get(c.id)).map((c) => c.id);
    // Defer skipped cards until the rest are dealt. Choosing to revisit skipped cards clears the list.
    const skip = (m.skip[boardId] ?? []).filter((id) => !b.votes.get(id) && !left.includes(id)).concat(left);
    if (again) m.skip = {};
    else m.skip = { ...Object.fromEntries(Object.entries(m.skip).filter(([k]) => k !== boardId)), ...(skip.length ? { [boardId]: skip } : {}) };
    m.cur = null;
    runSave(m);
    setSaid({ did: b.round.length - left.length, left: left.length, answered: m.answered });
    if (!asked) track('run_stint_done', { answered: b.round.length - left.length, skipped: left.length });
    setReply(null);
    setFailed(false);
    let live = true;
    const stop = whenIdle(b.writing, () => {
      // Include hidden boards if Hidden was on at the start of the run.
      void askRun({ played: m.played, skip: m.skip, after: boardId, limit: 1 }, m.hidden === true).then((r) => {
        if (!live) return;
        if (r.ok) { setReply({ data: r.data, hidden: m.hidden === true }); return; }
        // On a lock refusal, explain the change and request a new plan without hidden boards.
        if (lockRefused(r)) { dropHidden(); return; }
        setFailed(true);
      });
    });
    return () => { live = false; stop(); };
  }, [ended, b.board ? 1 : 0, key, asked]);

  const section = run && b.board ? stintSection(b.board.spec, run)?.title ?? null : null;
  // As soon as Hidden turns off, remove the plan from the handoff so no hidden title, section or count
  // remains visible. Request a fresh plan without hidden boards.
  const hiddenNow = useHidden().on;
  const stale = Boolean(reply?.hidden) && !hiddenNow;
  const plan = stale ? null : reply?.data ?? null;
  const next = plan?.run.next ?? null;
  // "Open by itself": the deadline is kept, so a redraw of the handoff goes on counting from where it was; a stop holds
  // until the handoff goes (a rewind back into the cards) and comes again.
  // Set the starting fill and duration once per countdown to avoid restarting the animation on a render.
  const auto = useRef<{ at: number; off: boolean; going: boolean; fill?: { from: number; ms: number } }>({ at: 0, off: false, going: false });
  const [, setTick] = useState(0);
  const counting = Boolean(run && ended && next && !failed && runAutoGet() && !auto.current.off && !auto.current.going);
  useEffect(() => {
    if (!ended) { auto.current = { at: 0, off: false, going: false }; setNote(null); }
  }, [ended, key]);
  if (counting && !auto.current.at) { auto.current.at = Date.now() + AUTO_MS; auto.current.fill = { from: 0, ms: AUTO_MS }; }
  // Timer, declared: one 250 ms interval while it counts, which repaints "Opening in N" and goes on at the deadline.
  useEffect(() => {
    if (!counting) return undefined;
    const t = setInterval(() => {
      if (Date.now() >= auto.current.at) { clearInterval(t); goNext(); } else setTick((n) => n + 1);
    }, 250);
    return () => clearInterval(t);
  }, [counting]);
  // Capture pointerdown on the document only during the countdown. Any press outside Continue stops it.
  useEffect(() => {
    if (!counting) return undefined;
    const onDown = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest('[data-slot="run-handoff"] .run-handoff-act.is-auto [data-slot="button"]')) return;
      stopAuto();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [counting]);
  const stopAuto = (): void => {
    if (!counting) return;
    auto.current = { at: 0, off: true, going: false };
    setTick((n) => n + 1);
    track('run_auto_stopped', {});
  };
  /** Remove hidden boards from the run and request a new plan. */
  /** `say`: the next stint was a hidden board, so the handoff says why the run goes on without it. */
  const dropHidden = (say = true): void => {
    const m = runLoad();
    delete m.hidden;
    runSave(m);
    auto.current = { at: 0, off: true, going: false };
    if (say) setNote(LOCKED_NOTE);
    track('run_hidden_locked', {});
    setAsked((n) => (n > 0 ? n + 1 : 1));
  };
  useEffect(() => {
    if (stale) dropHidden(Boolean(reply?.data.run.next?.hidden));
  }, [stale]);
  const goNext = (): void => {
    if (!next || auto.current.going) return;
    // A hidden board's stint opens only while hidden things still show here; else the run goes on without them.
    if (next.hidden && !hiddenOn()) { dropHidden(); return; }
    auto.current.going = true;
    track('run_continue', { cards: next.todo, same_board: next.boardId === boardId });
    go({ screen: 'board', boardId: next.boardId, run: next.cards }, 'replace');
  };
  if (!run || !ended || !b.board || !said) return { section: ended ? null : section, handoff: null, go: goNext, stopAuto };

  const boardDone = plan?.after?.waiting === 0;
  const sub = [`${said.did} answered`];
  if (said.left) sub.push(`${said.left} skipped, ${said.left === 1 ? 'it comes' : 'they come'} back after everything else`);
  else if (!boardDone && said.answered > said.did) sub.push(`${num(said.answered)} in this run`);
  if (boardDone) sub.push('that finishes this board');
  const toTaste = { label: 'Back to Taste', onClick: () => back({ screen: 'taste' }) };
  const see = { label: 'See how this board went', onClick: () => go({ screen: 'board', boardId }) };
  const ways = boardDone ? [see, toTaste] : [toTaste];
  const done = { title: section ?? '', sub: sub.join(' · ') };
  // The beats rise once, when the handoff's element first draws; later draws keep the class and do not replay.
  const rise = true;
  let handoff: RunHandoffProps;
  if (failed) handoff = { done, state: { kind: 'offline' }, main: { label: 'Try again', onClick: () => setAsked((n) => (n > 0 ? n + 1 : 1)) }, more: ways, rise };
  else if (!plan) handoff = { done, state: { kind: 'wait' }, main: { label: 'Continue', onClick: () => undefined, disabled: true }, more: ways, rise };
  else if (!next) {
    const sk = plan.run.skipped;
    handoff = sk
      ? { done, state: { kind: 'end', title: 'That’s everything', text: `${cards(sk)} you skipped ${sk === 1 ? 'is' : 'are'} still open.` }, main: { label: `Go through the skipped ${sk === 1 ? 'card' : 'cards'}`, onClick: () => { track('run_skipped_again', { cards: sk }); setAsked(-1); } }, more: ways, rise }
      : { done, state: { kind: 'end', title: 'That’s everything', text: 'No board has a card left to answer.' }, main: toTaste, more: [], ...(boardDone ? { lead: [see] } : {}), rise };
  } else {
    const rest = plan.run.cards - next.todo;
    const more = plan.run.boards - 1;
    handoff = {
      done,
      state: {
        kind: 'next',
        ...(note ? { note } : {}),
        board: { title: next.title, hue: hueOf(next.project ?? ''), section: next.section.title, cards: `${cards(next.todo)}${next.sectionLeft > next.todo ? ` of the ${num(next.sectionLeft)} left in this section` : ''}` },
        then: rest <= 0 ? 'That is the last of them.' : more > 0 ? `Then ${cards(rest)} on ${num(more)} ${more === 1 ? 'more board' : 'more boards'}.` : `Then ${num(rest)} ${rest === 1 ? 'more card' : 'more cards'} on the same board.`,
      },
      main: { label: 'Continue', onClick: goNext },
      more: ways,
      keyHint: 'return',
      rise,
    };
    if (counting && auto.current.at) {
      const left = Math.max(0, auto.current.at - Date.now());
      handoff.main = { label: `Opening in ${Math.max(1, Math.ceil(left / 1000))}`, onClick: goNext };
      handoff.fill = { ...(auto.current.fill ?? { from: 1 - left / AUTO_MS, ms: Math.max(1, left) }), key: auto.current.at };
    }
  }
  return { section: null, handoff, go: goNext, stopAuto };
}

/** Offer the next set of cards on a completed board's end screen. */
export function useQueue(b: BoardState, boardId: string, run: string[] | null, ended: boolean, waiting: boolean): BoardEndProps['next'] | null {
  const [reply, setReply] = useState<{ data: RunReply; hidden: boolean } | null>(null);
  const asked = useRef('');
  // Hidden boards only while hidden things show; going off asks again without them, and nothing asked with them is drawn.
  const hiddenNow = useHidden().on;
  useEffect(() => {
    const m = runLoad();
    const hidden = m.hidden === true && hiddenNow;
    const k = `${boardId}:${hidden ? 1 : 0}`;
    if (run || !ended || waiting || !b.board || asked.current === k) return;
    asked.current = k;
    void askRun({ played: m.played, skip: m.skip, resume: m.cur, limit: 1 }, hidden).then((r) => { if (r.ok) setReply({ data: r.data, hidden }); });
  }, [ended, waiting, b.board ? 1 : 0, boardId, hiddenNow]);
  const plan = reply && !(reply.hidden && !hiddenNow) ? reply.data : null;
  const next = plan?.run.next;
  if (run || !ended || waiting || !next || next.boardId === boardId) return null;
  const more = plan.run.boards - 1;
  return {
    text: `Up next: ${next.section.title}${more > 0 ? `, with ${more} ${more === 1 ? 'more board' : 'more boards'} behind it` : ''}.`,
    action: { label: `${next.title} · ${cards(next.todo)}`, fill: true, onClick: () => { track('deck_queue_next', {}); go({ screen: 'board', boardId: next.boardId, run: next.cards }); } },
  };
}
