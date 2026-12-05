"use client";

/*
 * The board a visitor can play. Until someone touches it, it swipes the answers already given on cards 1 to
 * 8 by itself, shows the hints on card 9, and loops. The first touch, click or key press stops that for
 * good; the visitor answers from the card they are on, and after card 14 the round ends with the agent's
 * sealed predictions scored against their answers.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { G } from "@/components/app-ui/icons";
import { StatusBar } from "@/components/app-ui/phone";
import { useInView, useReducedMotion } from "../use-in-view";
import { ANSWER, BOARD_TITLE, CARDS, FIRST_OPEN, TOTAL, givenAnswers, scoreOf, type Answer, type BoardCard, type Dir } from "./board-data";
import { BoardEngine, wait } from "./board-engine";
import { CardPicture } from "./board-faces";
import { PredictionsBlock } from "./predictions";
import b from "./board.module.css";

/** Same name as BOARD_ANSWER_EVENT in the hero, which ticks its third step on it. */
const BOARD_ANSWER_EVENT = "humanctl:board-answer";

type State = {
  round: number;
  n: number;
  answers: (Answer | null)[];
  history: number[];
  last: { n: number; a: Answer } | null;
  enter: { n: number; from: Answer } | null;
};
type Action = { t: "answer"; a: Answer } | { t: "rewind" } | { t: "reset"; to: number };

function start(to: number, round: number): State {
  const given = to === FIRST_OPEN;
  return {
    round,
    n: to,
    answers: given ? givenAnswers() : CARDS.map(() => null),
    history: given ? CARDS.filter((c) => c.n < FIRST_OPEN).map((c) => c.n) : [],
    last: null,
    enter: null,
  };
}

function reducer(s: State, a: Action): State {
  if (a.t === "reset") return start(a.to, s.round + 1);
  if (a.t === "answer") {
    if (s.n > TOTAL) return s;
    const answers = s.answers.slice();
    answers[s.n - 1] = a.a;
    return { ...s, n: s.n + 1, answers, history: [...s.history, s.n], last: { n: s.n, a: a.a }, enter: null };
  }
  const h = s.history[s.history.length - 1];
  if (h === undefined) return s;
  const answers = s.answers.slice();
  const from = answers[h - 1] ?? "skip";
  answers[h - 1] = null;
  return { ...s, n: h, answers, history: s.history.slice(0, -1), last: null, enter: { n: h, from } };
}

const DIRS: Dir[] = ["up", "right", "down", "left"];
const KEY: Record<string, Dir> = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };

function Fx() {
  return (
    <div className={b.fx} data-fx="" data-dir="">
      {DIRS.map((d) => (
        <div key={d} className={b.wash} data-w={d} style={{ "--c": ANSWER[d].color } as CSSProperties} />
      ))}
      {DIRS.map((d) => (
        <div key={d} className={b.badge} data-b={d} style={{ "--c": ANSWER[d].color } as CSSProperties}>
          <span className={b.disc}>
            <G name={ANSWER[d].glyph} />
          </span>
          <b className={b.word}>{ANSWER[d].word}</b>
        </div>
      ))}
    </div>
  );
}

function Hints({ on }: { on: boolean }) {
  return (
    <div className={b.hint} data-on={on || undefined} aria-hidden="true">
      {DIRS.map((d) => (
        <span key={d} data-h={d} style={{ "--c": ANSWER[d].color } as CSSProperties}>
          {d !== "right" ? <G name={d} /> : null}
          {ANSWER[d].word}
          {d === "right" ? <G name="right" /> : null}
        </span>
      ))}
    </div>
  );
}

function Card({ card, depth, hints }: { card: BoardCard; depth: number; hints: boolean }) {
  const top = depth === 0;
  return (
    <div
      className={`${b.card}${card.text ? ` ${b.cText}` : ""}`}
      data-depth={depth}
      tabIndex={top ? 0 : -1}
      role={top ? "group" : undefined}
      aria-roledescription={top ? "card" : undefined}
      aria-label={
        top
          ? `Card ${card.n} of ${TOTAL}, ${card.section}: ${card.title}. ${card.prompt}. Drag it or use the arrow keys: up Love, right Like, down Mixed, left Dislike.`
          : undefined
      }
      aria-hidden={top ? undefined : true}
    >
      <div className={b.cTop}>
        {card.section}
        <span>#{card.n}</span>
      </div>
      {card.text ? null : <CardPicture face={card.face} />}
      <div className={b.cFoot}>
        <div className={b.cTitle}>{card.title}</div>
        <div className={b.cPrompt}>{card.prompt}</div>
      </div>
      <G name="info" className={b.cInfo} />
      <Fx />
      {top ? <Hints on={hints} /> : null}
    </div>
  );
}

const BUTTONS: { label: string; dir?: Dir; act?: "rewind" | "skip"; glyph: "rewind" | "skip" | "no" | "mixed" | "love" | "yes"; big?: boolean }[] = [
  { label: "Rewind", act: "rewind", glyph: "rewind" },
  { label: "Dislike", dir: "left", glyph: "no", big: true },
  { label: "Mixed", dir: "down", glyph: "mixed" },
  { label: "Love", dir: "up", glyph: "love" },
  { label: "Like", dir: "right", glyph: "yes", big: true },
  { label: "Skip", act: "skip", glyph: "skip" },
];

export function BoardPhone() {
  const reduce = useReducedMotion();
  const [state, dispatch] = useReducer(reducer, 1, (to: number) => start(to, 0));
  const [engaged, setEngaged] = useState(false);
  const [hints, setHints] = useState(false);
  const [endIn, setEndIn] = useState(false);
  const [minutes, setMinutes] = useState(1);
  const { ref: viewRef, inView } = useInView<HTMLDivElement>({ threshold: 0.35 });

  const screenRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const againRef = useRef<HTMLButtonElement>(null);
  const stateRef = useRef(state);
  const engagedRef = useRef(false);
  const reduceRef = useRef(reduce);
  const refocus = useRef(false);
  const startedAt = useRef(0);
  const engineRef = useRef<BoardEngine | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    reduceRef.current = reduce;
  }, [reduce]);

  const takeover = useCallback(() => {
    if (engagedRef.current) return;
    engagedRef.current = true;
    startedAt.current = performance.now();
    setEngaged(true);
    setHints(false);
    engineRef.current?.release();
  }, []);

  useEffect(() => {
    const eng = new BoardEngine({
      screen: () => screenRef.current,
      stage: () => stageRef.current,
      ctrl: () => ctrlRef.current,
      dot: () => dotRef.current,
      reduce: () => reduceRef.current,
      engaged: () => engagedRef.current,
      takeover,
      hold: () => setHints(false),
      answer: (a, visitor) => {
        // Tells the hero's "try it" steps that a visitor answered a card. The self-play never sends it.
        if (visitor && a !== "skip") {
          const card = CARDS[stateRef.current.n - 1];
          if (card)
            window.dispatchEvent(
              new CustomEvent(BOARD_ANSWER_EVENT, { detail: { card: card.n, answer: ANSWER[a].word.toLowerCase() } }),
            );
        }
        const sc = screenRef.current;
        refocus.current = !!sc && sc.contains(document.activeElement);
        if (stateRef.current.n >= TOTAL) setMinutes(Math.max(1, Math.round((performance.now() - startedAt.current) / 60000)));
        dispatch({ t: "answer", a });
      },
    });
    engineRef.current = eng;
    eng.attach();
    return () => {
      eng.detach();
      engineRef.current = null;
    };
  }, [takeover]);

  // Reduced motion: no self-play. The board opens on card 9 with the answers before it in place.
  useEffect(() => {
    if (!reduce || engagedRef.current) return;
    dispatch({ t: "reset", to: FIRST_OPEN });
  }, [reduce]);

  // After each change of cards: clear the old top card's pose, bring a rewound card back, keep focus.
  useLayoutEffect(() => {
    const eng = engineRef.current;
    const stage = stageRef.current;
    stage?.querySelectorAll<HTMLElement>("[data-depth]").forEach((c) => {
      if (c.dataset.depth !== "0") {
        c.style.transform = "";
        c.style.opacity = "";
      }
    });
    if (eng) {
      eng.settle();
      if (state.enter) void eng.enter(state.enter.from);
    }
    if (refocus.current) {
      refocus.current = false;
      if (state.n > TOTAL) againRef.current?.focus({ preventScroll: true });
      else if (!screenRef.current?.contains(document.activeElement)) eng?.top()?.focus({ preventScroll: true });
    }
  }, [state]);

  const ended = state.n > TOTAL;
  useEffect(() => {
    if (!ended || reduceRef.current) return;
    const id = requestAnimationFrame(() => setEndIn(true));
    return () => cancelAnimationFrame(id);
  }, [ended]);

  // The self-play: while on screen and untouched, swipe cards 1 to 8 with their given answers, show the
  // hints on card 9, then fade back to card 1.
  useEffect(() => {
    if (!inView || reduce || engaged) return;
    let live = true;
    const alive = () => live && !engagedRef.current;
    const idle = async (ms: number) => {
      const t0 = performance.now();
      while (alive() && performance.now() - t0 < ms) await wait(100);
    };
    void (async () => {
      await wait(700);
      while (alive()) {
        const eng = engineRef.current;
        if (!eng || eng.held || eng.busy) {
          await wait(200);
          continue;
        }
        const { n } = stateRef.current;
        if (n < FIRST_OPEN) {
          const ok = await eng.demo(CARDS[n - 1].given ?? "right");
          await wait(ok ? 1100 : 500);
          continue;
        }
        setHints(true);
        await idle(4800);
        if (!alive()) break;
        setHints(false);
        await idle(700);
        if (!alive() || eng.held) continue;
        await eng.fade(true);
        if (alive() && !eng.held) dispatch({ t: "reset", to: 1 });
        await wait(80);
        await eng.fade(false);
        await idle(800);
      }
    })();
    return () => {
      live = false;
    };
  }, [inView, reduce, engaged]);

  const press = (d: Dir) => {
    takeover();
    void engineRef.current?.press(d);
  };
  const act = (a: "rewind" | "skip") => {
    takeover();
    const eng = engineRef.current;
    if (!eng || eng.busy || eng.held) return;
    if (a === "skip") void eng.skip();
    else dispatch({ t: "rewind" });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = KEY[e.key];
    if (!d || stateRef.current.n > TOTAL) return;
    e.preventDefault();
    if (e.repeat) return;
    press(d);
  };
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLElement && e.target.matches(":focus-visible")) takeover();
  };
  const again = () => {
    refocus.current = true;
    startedAt.current = performance.now();
    setHints(false);
    setEndIn(false);
    dispatch({ t: "reset", to: FIRST_OPEN });
  };

  const shown = CARDS.filter((c) => c.n >= state.n && c.n < state.n + 3).reverse();
  const count = Math.min(state.n, TOTAL);
  const score = scoreOf(CARDS.map((c, i) => ({ predict: c.predict, section: c.section, answer: state.answers[i] })));

  return (
    <div ref={viewRef} className={b.wrap}>
      <div className={`a-phone ${b.phone}`}>
        <div
          ref={screenRef}
          className={`a-screen a-app a-dark ${b.screen}`}
          role="region"
          aria-label={`A board you can play: ${BOARD_TITLE}`}
          onKeyDown={onKey}
          onFocus={onFocus}
        >
          <span className="a-island" aria-hidden="true" />
          <div className={b.chrome} aria-hidden="true" />
          <div className={b.sbar}>
            <StatusBar />
          </div>
          <div className={b.nav}>
            <span className={b.back} aria-hidden="true">
              <G name="chevLeft" />
              Taste
            </span>
            <span className={b.title}>
              {BOARD_TITLE}{" "}
              <span>
                · {count} / {TOTAL}
              </span>
            </span>
            <span className={b.res} aria-hidden="true">
              <G name="mic" />
              Results
            </span>
          </div>
          <div className={b.prog} aria-hidden="true">
            <i style={{ transform: `scaleX(${ended ? 1 : (state.n - 1) / TOTAL})` }} />
          </div>

          {ended ? (
            <div className={b.end} data-in={reduce ? undefined : endIn ? "1" : "0"}>
              <p className={b.endMeta}>
                {score.answered} of {TOTAL} answered
              </p>
              <h3 className={b.endH}>That&rsquo;s the board.</h3>
              <div className={b.stats}>
                <div style={{ "--c": "var(--a-tint)" } as CSSProperties}>
                  <small>Answered</small>
                  <b>{score.answered}</b>
                  <span>of {TOTAL}</span>
                </div>
                <div style={{ "--c": "var(--p-teal)" } as CSSProperties}>
                  <small>Skipped</small>
                  <b>{score.skipped}</b>
                  <span>{score.skipped === 1 ? "card" : "cards"}</span>
                </div>
                <div style={{ "--c": "var(--a-label)" } as CSSProperties}>
                  <small>Minutes</small>
                  <b>{minutes}</b>
                  <span>voting</span>
                </div>
              </div>
              <div data-reveal={reduce ? undefined : endIn ? "1" : "0"}>
                <PredictionsBlock
                  items={CARDS.map((c, i) => ({ predict: c.predict, section: c.section, answer: state.answers[i] }))}
                />
              </div>
              <button ref={againRef} type="button" className={b.again} onClick={again}>
                Play again
              </button>
            </div>
          ) : (
            <>
              <div ref={stageRef} className={b.stage} data-engaged={engaged || undefined}>
                {shown.map((c) => (
                  <Card key={`${state.round}-${c.n}`} card={c} depth={c.n - state.n} hints={hints || (reduce && !engaged)} />
                ))}
              </div>
              <div ref={ctrlRef} className={b.ctrl} data-drag="">
                <p className={b.last} aria-live="polite">
                  {state.last ? (
                    <span
                      key={`${state.round}-${state.history.length}`}
                      style={{ color: state.last.a === "skip" ? undefined : ANSWER[state.last.a].color }}
                    >
                      #{state.last.n} · {state.last.a === "skip" ? "Skipped" : ANSWER[state.last.a].word}
                    </span>
                  ) : (
                    " "
                  )}
                </p>
                <div className={b.row}>
                  {BUTTONS.map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      className={b.ab}
                      data-dir={btn.dir}
                      data-big={btn.big || undefined}
                      disabled={btn.act === "rewind" && state.history.length === 0}
                      style={btn.dir ? ({ "--c": ANSWER[btn.dir].color } as CSSProperties) : undefined}
                      onClick={() => (btn.dir ? press(btn.dir) : btn.act ? act(btn.act) : undefined)}
                    >
                      <i>
                        <G name={btn.glyph} />
                      </i>
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <span ref={dotRef} className={b.dot} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
