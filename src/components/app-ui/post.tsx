import type { CSSProperties, ReactNode } from "react";
import { G } from "./icons";
import { AGENT_NAME, MACHINES, PROJECT_HUE, type Agent, type Block, type DemoPost, type Hue } from "./demo";

/* The app's agent tile: an iOS squircle in the project color with the agent's mark. */
const SQUIRCLE =
  "M13.76 0L26.24 0C30.2 0 32.18 0 34.32 0.67C36.64 1.52 38.48 3.36 39.33 5.68C40 7.82 40 9.8 40 13.76L40 26.24C40 30.2 40 32.18 39.33 34.32C38.48 36.64 36.64 38.48 34.32 39.33C32.18 40 30.2 40 26.24 40L13.76 40C9.8 40 7.82 40 5.68 39.33C3.36 38.48 1.52 36.64 0.67 34.32C0 32.18 0 30.2 0 26.24L0 13.76C0 9.8 0 7.82 0.67 5.68C1.52 3.36 3.36 1.52 5.68 0.67C7.82 0 9.8 0 13.76 0Z";
const MARK: Record<Agent, string> = {
  claude:
    "M23.9 20.0L31.0 20.0M22.8 22.8L26.6 26.6M20.0 23.9L20.0 31.0M17.2 22.8L13.4 26.6M16.1 20.0L9.0 20.0M17.2 17.2L13.4 13.4M20.0 16.1L20.0 9.0M22.8 17.2L26.6 13.4",
  codex: "M11.8 13.6l7.4 6.4-7.4 6.4M21.8 26.8h6.8",
};

export function Tile({ agent, hue, dot, dotGone }: { agent: Agent; hue: Hue; dot?: boolean; dotGone?: boolean }) {
  return (
    <span className="a-tile">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d={SQUIRCLE} fill={`var(--p-${hue})`} />
        <g fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d={MARK[agent]} />
        </g>
        <path d={SQUIRCLE} fill="none" stroke="var(--a-tile-edge)" strokeWidth="1" />
      </svg>
      {dot ? <i className={`a-nd${dotGone ? " a-gone" : ""}`} /> : null}
    </span>
  );
}

export function Who({ post }: { post: DemoPost }) {
  const m = MACHINES[post.machine];
  return (
    <div className="a-who">
      <b>{AGENT_NAME[post.agent]}</b> <span className="a-in">in</span>{" "}
      <span className="a-proj" style={{ "--c": `var(--p-${PROJECT_HUE[post.project]})` } as CSSProperties}>
        {post.project}
      </span>{" "}
      <span className="a-in">·</span>{" "}
      <span className="a-mach" style={{ "--c": `var(--p-${m.hue})` } as CSSProperties}>
        <G name={m.glyph} />
        {m.name}
      </span>
      <span className="a-more">
        <G name="more" />
      </span>
    </div>
  );
}

export function SettledLine({ text, draw }: { text: string; draw?: boolean }) {
  return (
    <p className={`a-settled${draw ? " a-draw" : ""}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          pathLength={1}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M5.2 12.6l4.3 4.3 9.3-9.8"
        />
      </svg>
      <span>{text}</span>
    </p>
  );
}

/** Draws one block. A question renders inert buttons unless the caller passes its own node. */
export function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "check":
      return (
        <div className="a-chk">
          <span>{block.label}</span>
          <span>{block.value}</span>
        </div>
      );
    case "progress":
      return (
        <div className="a-prog">
          <div className="a-prog-top">
            <b>{block.percent}%</b>
            <span>{block.of}</span>
          </div>
          <div className="a-segs">
            {Array.from({ length: block.total }, (_, i) => (
              <i key={i} className={i < block.done ? "a-on" : i === block.done ? "a-run" : undefined} />
            ))}
          </div>
        </div>
      );
    case "chart": {
      const max = Math.max(...block.values, 1);
      return (
        <div className="a-chart">
          <div className="a-chart-l">
            <span>{block.label}</span>
            {block.note ? <span>{block.note}</span> : null}
          </div>
          <div className="a-bars">
            {block.values.map((v, i) => (
              <i
                key={i}
                className={i === block.values.length - 1 ? "a-hi" : undefined}
                style={{ height: `${Math.round((v / max) * 100)}%` }}
              />
            ))}
          </div>
        </div>
      );
    }
    case "stats":
      return (
        <div className="a-stats">
          {block.items.map((s) => (
            <div key={s.label}>
              <b>{s.value}</b>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      );
    case "diff":
      return (
        <div className="a-diff">
          <div className="a-diff-h">
            <span>{block.file}</span>
            <em>
              <span className="a-plus">+{block.plus}</span> <span className="a-minus">−{block.minus}</span>
            </em>
          </div>
          <div className="a-diff-l">
            {block.lines.map((l, i) => (
              <div key={i} className={l.kind === "add" ? "a-add" : l.kind === "del" ? "a-del" : undefined}>
                {l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  "}
                {l.text}
              </div>
            ))}
          </div>
        </div>
      );
    case "question":
      return (
        <div className="a-askb">
          {block.options.map((o) => (
            <button key={o.id} type="button" tabIndex={-1} className={o.recommended ? "a-pri" : undefined}>
              {o.label}
            </button>
          ))}
        </div>
      );
    case "settled":
      return <SettledLine text={block.text} />;
    case "quiet":
      return <p className="a-quiet">{block.text}</p>;
  }
}

type PostProps = {
  post: DemoPost;
  /** Replaces the post's own blocks, for interactive questions. */
  blocks?: ReactNode;
  dotGone?: boolean;
  replyAction?: ReactNode;
  replies?: number;
  className?: string;
};

/** One feed row, drawn as the app draws it. */
export function Post({ post, blocks, dotGone, replyAction, replies, className }: PostProps) {
  const n = replies ?? post.replies;
  return (
    <article className={["a-post", className].filter(Boolean).join(" ")} data-id={post.id}>
      <Tile agent={post.agent} hue={post.hue} dot={post.needsYou} dotGone={dotGone} />
      <div>
        <Who post={post} />
        <p className="a-ttl">{post.title}</p>
        {post.body ? <p className="a-bd">{post.body}</p> : null}
        {blocks ?? post.blocks?.map((b, i) => <BlockView key={i} block={b} />)}
        <div className="a-foot" aria-hidden={replyAction ? undefined : true}>
          {replyAction ?? <span className={`a-rp${n ? " a-has" : ""}`}>
            <G name="bubble" className="a-ic" />
            {n ? `${n} ${n === 1 ? "reply" : "replies"}` : "Reply"}
          </span>}
          <span className="a-icons" aria-hidden="true">
            <G name="smile" className="a-ic" />
            <G name="bookmark" className="a-ic" />
          </span>
        </div>
        <div className="a-when">{post.when}</div>
      </div>
    </article>
  );
}
