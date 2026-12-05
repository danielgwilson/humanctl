"use client";

import type { Ref } from "react";
import { G } from "@/components/app-ui/icons";
import { FeedHeader } from "@/components/app-ui/phone";
import { Tile, Who } from "@/components/app-ui/post";
import { AGENT_NAME } from "@/components/app-ui/demo";
import { BASE_NEED_YOU, BASE_POSTS } from "./screens-data";
import { Answer, FeedList, needYou, questionAt, standing, type Sync } from "./sync-feed";
import s from "./screens.module.css";

/*
 * A thin MacBook drawn in CSS, with the app's wide layout inside as DOM at 1280 x 800 (900 x 562 on a phone-width
 * page), scaled with zoom so text stays sharp. The layout copies the app from 900 px: the floating rail with Feed
 * and Taste at the top left, Search under it, the feed column, and a panel beside the column for the open post
 * (the board's Details panel, from 1000 px).
 */
export function Laptop({ sync, wide, screenRef }: { sync: Sync; wide: boolean; screenRef: Ref<HTMLDivElement> }) {
  const paneOpen = wide && sync.cur >= 0 && sync.phase !== "out";
  return (
    <div className={s.mac}>
      <div className={s.lid}>
        <div ref={screenRef} className={s.screen}>
          <div className={`a-app ${s.app}`} data-pane={paneOpen ? "1" : "0"}>
            <div className={s.rail}>
              <span className={s.railRow} data-on="1">
                <G name="tabFeed" />
                Feed
              </span>
              <span className={s.railRow}>
                <G name="tabTaste" />
                Taste
                <b className={s.badge}>1</b>
              </span>
            </div>
            <div className={s.search}>
              <G name="search" />
              Search
              <kbd>/</kbd>
            </div>
            <div className={s.col}>
              <FeedHeader posts={BASE_POSTS + sync.cur + 1} needYou={needYou(sync, BASE_NEED_YOU)} />
              <FeedList sync={sync} />
            </div>
            {wide ? <Pane sync={sync} /> : null}
          </div>
        </div>
      </div>
      <div className={s.base} />
    </div>
  );
}

/** The open question beside the feed: the post, its options with what each does, then the agent's reply. */
function Pane({ sync }: { sync: Sync }) {
  if (sync.cur < 0) return <aside className={s.pane} />;
  const q = questionAt(sync.cur);
  const st = standing(sync, sync.cur);
  const name = AGENT_NAME[q.post.agent];
  return (
    <aside className={s.pane}>
      <div className={s.paneHead}>
        <span>Post</span>
        <i className={s.close}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </i>
      </div>
      <div className={s.paneBody} key={sync.cur}>
        <div className={s.panePost}>
          <Tile agent={q.post.agent} hue={q.post.hue} dot={q.post.needsYou} dotGone={st === "settled" || st === "replied"} />
          <div>
            <Who post={q.post} />
            <h4 className="a-ttl">{q.post.title}</h4>
            <p className="a-bd">{q.post.body}</p>
          </div>
        </div>
        <Answer q={q} state={st} detail draw={!sync.instant} />
        <div className={s.thread} data-on={st === "replied" ? "1" : "0"}>
          <div className="a-agentr">
            <Tile agent={q.post.agent} hue={q.post.hue} />
            <div>
              <div className="a-h">
                <b>{name}</b>
                <time>{q.replyAt}</time>
              </div>
              <p>{q.reply}</p>
            </div>
          </div>
        </div>
      </div>
      <div className={s.paneReply}>
        <span>Reply to {name}</span>
        <i>
          <G name="mic" />
        </i>
      </div>
    </aside>
  );
}
