"use client";

import type { Ref } from "react";
import { G } from "@/components/app-ui/icons";
import { FeedHeader } from "@/components/app-ui/phone";
import { BASE_NEED_YOU, BASE_POSTS } from "./screens-data";
import { FeedList, needYou, type Sync } from "./sync-feed";
import s from "./screens.module.css";

/*
 * A thin MacBook drawn in CSS, with the app's wide layout inside as DOM at 1280 x 800 (900 x 562 on a phone-width
 * page), scaled with zoom so text stays sharp. The layout copies the app from 900 px: the floating rail card with
 * Feed and Taste at the top left, Search under it, and the one feed column, centered in the space right of the rail.
 */
export function Laptop({ sync, screenRef }: { sync: Sync; screenRef: Ref<HTMLDivElement> }) {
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
            <div className={s.col}>
              <FeedHeader posts={BASE_POSTS + sync.cur + 1} needYou={needYou(sync, BASE_NEED_YOU)} />
              <FeedList sync={sync} />
            </div>
          </div>
        </div>
      </div>
      <div className={s.base} />
    </div>
  );
}
