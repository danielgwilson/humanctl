"use client";

import { track } from "@/lib/site-events";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { POSTS, RADAR_REPLY, type DemoPost } from "@/components/app-ui/demo";
import { G } from "@/components/app-ui/icons";
import { StatusBar, TabBar } from "@/components/app-ui/phone";
import { Post, SettledLine, Tile } from "@/components/app-ui/post";
import { sleep, useInView } from "@/components/site/use-in-view";
import { grow, settle } from "./motion";
import s from "./phone.module.css";

const RADAR = POSTS.radar as DemoPost;
const SERVINGS = POSTS.servings as DemoPost;
/** Already in the feed when the page opens, newest first. */
const RESTING = [POSTS.importer, POSTS.deploys, POSTS.glaze, POSTS.release].filter((p): p is DemoPost => Boolean(p));
const OPTIONS = RADAR.blocks?.flatMap((b) => (b.type === "question" ? b.options : [])) ?? [];

/** Arrivals, after the phone comes on screen: the done post, then the question. */
const FIRST_ARRIVAL_MS = 700;
const SECOND_ARRIVAL_MS = 1500;
/** An untouched question invites a tap after this long. */
const INVITE_MS = 3000;
/** From the settled line to the post opening, and from the open post to the agent's reply. */
const OPEN_AFTER_MS = 600;
const REPLY_AFTER_MS = 900;

type View = "feed" | "opening" | "post" | "closing";

/** A post that drops in at the top of the feed and pushes the rows down (the app's arrive motion). */
function Arrive({ animate, children }: { animate: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!animate);
  useEffect(() => {
    if (open) return undefined;
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => setOpen(true));
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
  }, [open]);
  if (!animate) return <>{children}</>;
  return (
    <div className={`a-arr${open ? " a-open" : ""}`}>
      <div>{children}</div>
    </div>
  );
}

/** A count that rolls to its new value: the old number lifts out as the new one rises in. */
function Roll({ value, still }: { value: number; still: boolean }) {
  const [shown, setShown] = useState({ now: value, was: value });
  if (shown.now !== value) setShown({ now: value, was: shown.now });
  return (
    <span className={s.roll}>
      {!still && shown.was !== shown.now ? (
        <span key={`o${shown.was}-${shown.now}`} className={s.rollOut} aria-hidden="true">
          {shown.was}
        </span>
      ) : null}
      <span key={`i${shown.now}`} className={still || shown.was === shown.now ? undefined : s.rollIn}>
        {shown.now}
      </span>
    </span>
  );
}

function Header({ posts, need, still }: { posts: number; need: number; still: boolean }) {
  return (
    <div className="a-fh">
      <div className="a-fh-meta">
        Dec 4 · {posts} posts ·{" "}
        <span className="a-nu">
          <Roll value={need} still={still} /> need you
        </span>
      </div>
      <div className="a-fh-row">
        <p className="a-fh-title">Friday night</p>
        <div className="a-hb" aria-hidden="true">
          <span className="a-hbtn">
            <G name="eyeOff" />
            <i className="a-rd" />
          </span>
          <span className="a-hbtn">
            <G name="gear" />
          </span>
        </div>
      </div>
    </div>
  );
}

type Props = {
  reduced: boolean;
  onAnswer: () => void;
  onReply: () => void;
};

/**
 * The hero's working phone. Posts arrive while it is on screen; the question waits for the visitor. A tap settles
 * the answer in place, the post grows open into its thread, and the agent's reply lands.
 */
export function HeroPhone({ reduced, onAnswer, onReply }: Props) {
  const { ref: region, inView } = useInView<HTMLDivElement>({ threshold: 0.3 });
  const screen = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const view$ = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const backBtn = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const alive = useRef(true);

  const [stage, setStage] = useState(0);
  const [choice, setChoice] = useState<string | null>(null);
  const [limited, setLimited] = useState(false);
  const [settled, setSettled] = useState(false);
  const [view, setView] = useState<View>("feed");
  const [opened, setOpened] = useState(false);
  const [replied, setReplied] = useState(false);
  const [invite, setInvite] = useState(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Arrivals run only while the phone is on screen, and pause when it leaves.
  const shown = reduced ? 2 : stage;
  useEffect(() => {
    if (reduced || !inView || stage >= 2) return undefined;
    const t = setTimeout(() => setStage((n) => n + 1), stage === 0 ? FIRST_ARRIVAL_MS : SECOND_ARRIVAL_MS);
    return () => clearTimeout(t);
  }, [reduced, inView, stage]);

  // An untouched question invites a tap on the recommended option.
  useEffect(() => {
    if (shown < 2 || choice || !inView || invite) return undefined;
    const t = setTimeout(() => setInvite(true), INVITE_MS);
    return () => clearTimeout(t);
  }, [shown, choice, inView, invite]);

  // The agent replies once the post has been opened, even if the visitor goes back first.
  useEffect(() => {
    if (!opened || replied) return undefined;
    const t = setTimeout(() => {
      setReplied(true);
      track("demo_reply_shown");
      onReply();
    }, REPLY_AFTER_MS);
    return () => clearTimeout(t);
  }, [opened, replied, onReply]);

  // The post grows open from its row, or shrinks back into it.
  useLayoutEffect(() => {
    if (view !== "opening" && view !== "closing") return undefined;
    const opening = view === "opening";
    const sc = screen.current;
    const row = feed.current?.querySelector<HTMLElement>(`[data-id="${RADAR.id}"]`);
    const v = view$.current;
    const inn = inner.current;
    const fd = feed.current;
    let gone = false;
    const run = async () => {
      if (sc && row && v && inn && fd) await grow(sc, row, v, inn, fd, opening);
      if (gone) return;
      setView(opening ? "post" : "feed");
      if (opening) {
        setOpened(true);
        backBtn.current?.focus({ preventScroll: true });
      } else {
        region.current?.focus({ preventScroll: true });
      }
    };
    void run();
    return () => {
      gone = true;
    };
  }, [view, region]);

  const answer = async (id: string, index: number) => {
    if (busy.current || choice) return;
    busy.current = true;
    setInvite(false);
    setChoice(id);
    track(limited ? "demo_answered_with_condition" : "demo_answered");
    onAnswer();
    if (!reduced && screen.current && zone.current) await settle(screen.current, zone.current, index);
    if (!alive.current) return;
    setSettled(true);
    if (reduced) {
      setView("post");
      setOpened(true);
      requestAnimationFrame(() => backBtn.current?.focus({ preventScroll: true }));
      return;
    }
    await sleep(OPEN_AFTER_MS);
    if (alive.current) setView("opening");
  };

  const back = () => {
    if (view !== "post") return;
    if (reduced) {
      setView("feed");
      requestAnimationFrame(() => region.current?.focus({ preventScroll: true }));
      return;
    }
    setView("closing");
  };

  const label = OPTIONS.find((o) => o.id === choice)?.label ?? "";
  const need = 6 + (shown >= 2 && !settled ? 1 : 0);
  const posts = 193 + Math.min(shown, 2);
  const condition = "Only the first 5 testers";
  const settledLine = `You chose ${label}${limited ? " · " + condition : ""}`;
  const replyAction = !settled ? (
    <button
      type="button"
      className={s.condition}
      aria-pressed={limited}
      onClick={() => { if (!busy.current) setLimited((v) => !v); }}
    >
      <G name="bubble" className="a-ic" />
      {limited ? condition : "Add condition · 5 testers"}
      {limited ? <span aria-hidden="true">×</span> : null}
    </button>
  ) : undefined;

  const ask = settled ? (
    <div className={reduced ? undefined : s.settledIn}>
      <SettledLine text={settledLine} draw={!reduced} />
    </div>
  ) : (
    <div className="a-askb" ref={zone}>
      {OPTIONS.map((o, i) => (
        <button
          key={o.id}
          type="button"
          className={[o.recommended ? "a-pri" : "", o.recommended && invite && inView ? s.invite : ""].filter(Boolean).join(" ") || undefined}
          aria-label={o.recommended ? `${o.label} (recommended)` : undefined}
          onClick={() => void answer(o.id, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  const open = view !== "feed";
  return (
    <div
      ref={region}
      className={`a-phone ${s.phone}`}
      role="region"
      aria-label="Interactive preview with a sample condition and simulated replies. No work is sent."
      tabIndex={-1}
    >
      <div ref={screen} className={`a-screen a-app ${s.screen}`}>
        <span className="a-island" aria-hidden="true" />
        <div className={s.sbar}>
          <StatusBar />
        </div>

        <div ref={feed} className={s.feed} inert={view === "post"}>
          <Header posts={posts} need={need} still={reduced} />
          <div className="a-feed">
            {shown >= 2 ? (
              <Arrive animate={!reduced && stage >= 2}>
                <Post post={RADAR} blocks={ask} replyAction={replyAction} dotGone={settled} replies={replied ? 1 : 0} />
              </Arrive>
            ) : null}
            {shown >= 1 ? (
              <Arrive animate={!reduced && stage >= 1}>
                <Post post={SERVINGS} />
              </Arrive>
            ) : null}
            {RESTING.map((p) => (
              <Post key={p.id} post={p} />
            ))}
          </div>
        </div>

        <div className={s.tabs} data-off={view === "opening" || view === "post"}>
          <TabBar on="feed" badge={1} />
        </div>

        {open ? (
          <div ref={view$} className={s.view}>
            <div className={`a-navc a-hair-b ${s.nb}`}>
              <button ref={backBtn} type="button" className={`a-bk ${s.back}`} onClick={back}>
                <G name="chevLeft" />
                Feed
              </button>
              <span>Post</span>
              <span className="a-rt" aria-hidden="true">
                <G name="bookmark" />
                <G name="moreRing" />
              </span>
            </div>
            <div ref={inner} className={s.inner}>
              <Post post={RADAR} blocks={<SettledLine text={settledLine} />} dotGone replies={replied ? 1 : 0} />
              <div aria-live="polite">
                {replied && choice ? (
                  <div className={`a-agentr ${reduced ? "" : s.land}`}>
                    <Tile agent={RADAR.agent} hue={RADAR.hue} />
                    <div>
                      <div className="a-h">
                        <b>Claude Code</b>
                        <time>Just now</time>
                      </div>
                      <p>{limited
                        ? choice === "ship"
                          ? "I’ll send build 214 to the first 5 testers tonight at 9 PM. The other 35 will wait."
                          : "I’ll wait until Monday at 9 AM and send build 214 to the first 5 testers only."
                        : RADAR_REPLY[choice]}</p>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="a-reply-row">
              <Link className={s.realFeed} href="/docs/quickstart">Add your own condition in a local Feed <G name="chev" /></Link>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
