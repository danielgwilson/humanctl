"use client";

import { useEffect, useState, type ReactNode } from "react";
import { G } from "@/components/app-ui/icons";
import { Tile, Who } from "@/components/app-ui/post";
import type { DemoPost } from "@/components/app-ui/demo";
import { useInView } from "../use-in-view";
import s from "./feed.module.css";

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * A tile's loop state. The server draws the finished state, so a reader without scripts or with reduced motion
 * sees the result. With motion allowed, `toStart` puts the tile at its starting state once it mounts (the section
 * is below the first screen), and `live` turns true while at least 35% of the tile is on screen.
 */
export function useTile<T>(finished: T, start: T) {
  const { ref, inView } = useInView<HTMLDivElement>({ threshold: 0.35 });
  const [state, setState] = useState<T>(finished);
  const [still, setStill] = useState(true);
  useEffect(() => {
    if (window.matchMedia(MOTION_QUERY).matches) return;
    const frame = requestAnimationFrame(() => {
      setState(start);
      setStill(false);
    });
    return () => cancelAnimationFrame(frame);
    // Runs once on mount. `start` is a constant per tile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ref, live: inView && !still, still, state, setState };
}

type FragProps = {
  post: DemoPost;
  /** What the picture shows, for screen readers. Omit when the tile holds real controls. */
  label?: string;
  dotGone?: boolean;
  replies?: number;
  /** Replaces the post's title, for posts whose title changes. */
  title?: ReactNode;
  children: ReactNode;
  live?: boolean;
  frameRef?: React.Ref<HTMLDivElement>;
};

/** One post from the feed on an app surface: the agent's tile, who and where, the title, a block, the footer. */
export function Frag({ post, label, dotGone, replies, title, children, live, frameRef }: FragProps) {
  const n = replies ?? 0;
  return (
    <div
      ref={frameRef}
      className={`a-app ${s.card}`}
      data-live={live ? "1" : "0"}
      {...(label ? { role: "img", "aria-label": label } : {})}
    >
      <div className={s.post}>
        <Tile agent={post.agent} hue={post.hue} dot={post.needsYou} dotGone={dotGone} />
        <div className={s.main}>
          <Who post={post} />
          <p className="a-ttl">{title ?? post.title}</p>
          {post.body ? <p className="a-bd">{post.body}</p> : null}
          {children}
          <div className={s.foot} aria-hidden="true">
            <div className="a-foot">
              <span className={`a-rp${n ? " a-has" : ""}`}>
                <G name="bubble" className="a-ic" />
                {n ? `${n} ${n === 1 ? "reply" : "replies"}` : "Reply"}
              </span>
              <span className="a-icons">
                <G name="smile" className="a-ic" />
                <G name="bookmark" className="a-ic" />
              </span>
            </div>
            <div className="a-when">{post.when}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
