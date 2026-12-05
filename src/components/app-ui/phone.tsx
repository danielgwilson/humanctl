import type { CSSProperties, ReactNode } from "react";
import { G } from "./icons";

type PhoneProps = {
  /** Drawn screen width in CSS px. The screen is laid out at 440 x 956 and scaled to fit. */
  width?: number;
  /** "dark" keeps the screen dark whatever the page's setting. */
  tone?: "auto" | "dark";
  className?: string;
  screenClassName?: string;
  label?: string;
  /** The screen holds working controls: expose it as a labelled region instead of one image. */
  interactive?: boolean;
  children: ReactNode;
};

/** A thin phone frame around an app screen. */
export function Phone({ width = 372, tone = "auto", className, screenClassName, label, interactive, children }: PhoneProps) {
  const style = { "--w": width } as CSSProperties;
  return (
    <div className={["a-phone", className].filter(Boolean).join(" ")} style={style} role={interactive ? "region" : "img"} aria-label={label}>
      <div className={["a-screen a-app", tone === "dark" ? "a-dark" : "", screenClassName].filter(Boolean).join(" ")}>
        <span className="a-island" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

export function StatusBar() {
  return (
    <div className="a-sbar" aria-hidden="true">
      <span>9:41</span>
      <G name="sbIcons" />
    </div>
  );
}

export function TabBar({ on = "feed", badge }: { on?: "feed" | "taste"; badge?: number }) {
  return (
    <>
      <div className="a-tabbar" aria-hidden="true">
        <span className={`a-tab${on === "feed" ? " a-on" : ""}`}>
          <G name="tabFeed" />
          Feed
        </span>
        <span className={`a-tab${on === "taste" ? " a-on" : ""}`}>
          <G name="tabTaste" />
          Taste
          {badge ? <b className="a-bdg">{badge}</b> : null}
        </span>
      </div>
      <span className="a-searchb" aria-hidden="true">
        <G name="search" />
      </span>
    </>
  );
}

/** The feed's large title and its count line. */
export function FeedHeader({
  posts,
  needYou,
  title = "Friday night",
}: {
  posts: number;
  needYou: ReactNode;
  title?: string;
}) {
  return (
    <div className="a-fh">
      <div className="a-fh-meta">
        Dec 4 · {posts} posts · <span className="a-nu">{needYou} need you</span>
      </div>
      <div className="a-fh-row">
        <h3 className="a-fh-title">{title}</h3>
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
