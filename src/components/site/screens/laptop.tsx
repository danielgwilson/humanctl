"use client";

import type { Ref } from "react";
import { G } from "@/components/app-ui/icons";
import { FeedHeader } from "@/components/app-ui/phone";
import { Post, SettledLine, Tile } from "@/components/app-ui/post";
import { AGENT_NAME } from "@/components/app-ui/demo";
import { BASE_NEED_YOU, BASE_POSTS } from "./screens-data";
import { FeedList, needYou, pick, questionAt, type Sync } from "./sync-feed";
import s from "./screens.module.css";

/*
 * A thin MacBook drawn in CSS, with the app's wide layout inside as DOM at 1280 x 800 (900 x 562 on a phone-width
 * page), scaled with zoom so text stays sharp. The layout copies the app from 900 px: the floating rail card with
 * Feed and Taste at the top left, Search under it, and the one feed column, centered in the space right of the rail.
 * Opening a post replaces the column with the post and its thread, as the app does.
 */
export function Laptop({ sync, screenRef }: { sync: Sync; screenRef: Ref<HTMLDivElement> }) {
  const open = sync.cur >= 0 && (sync.phase === "open" || sync.phase === "replied");
  return (
    <div className={s.mac}>
      <div className={s.lid}>
        <div ref={screenRef} className={s.screen}>
          <div className={`a-app ${s.app}`}>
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
            <div className={s.col} data-off={open ? "1" : "0"}>
              <FeedHeader posts={BASE_POSTS + sync.cur + 1} needYou={needYou(sync, BASE_NEED_YOU)} />
              <FeedList sync={sync} />
            </div>
            <div className={s.view} data-on={open ? "1" : "0"}>
              {sync.cur >= 0 ? <PostView sync={sync} /> : null}
            </div>
          </div>
        </div>
      </div>
      <div className={s.base} />
    </div>
  );
}

/** The open post: the nav bar, the post with its answer settled, the agent's reply in the thread, the reply field. */
function PostView({ sync }: { sync: Sync }) {
  const q = questionAt(sync.cur);
  const replied = sync.phase === "replied" || sync.phase === "back";
  const name = AGENT_NAME[q.post.agent];
  return (
    <>
      <div className={`a-hair-b ${s.navBar}`}>
        <div className={`a-navc ${s.nav}`}>
          <span className="a-bk">
            <G name="chevLeft" />
            Feed
          </span>
          <span>Post</span>
          <span className="a-rt">
            <G name="bookmark" />
            <G name="moreRing" />
          </span>
        </div>
      </div>
      <div className={s.inner}>
        <Post post={q.post} blocks={<SettledLine text={`You chose ${pick(q).label}`} />} dotGone replies={replied ? 1 : 0} />
        {replied ? (
          <div className={`a-agentr ${sync.instant ? "" : s.land}`}>
            <Tile agent={q.post.agent} hue={q.post.hue} />
            <div>
              <div className="a-h">
                <b>{name}</b>
                <time>Just now</time>
              </div>
              <p>{q.reply}</p>
            </div>
          </div>
        ) : null}
      </div>
      <div className={`a-reply-row ${s.replyRow}`}>
        <span className="a-fld">Reply to {name}</span>
        <span className="a-mic">
          <G name="mic" />
        </span>
      </div>
    </>
  );
}
