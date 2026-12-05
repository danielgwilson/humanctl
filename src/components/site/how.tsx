import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import { CopyLine } from "./copy-line";
import styles from "./how.module.css";

/* Lines from three sources meet at the server, then reach the phone. Dots ride the lines: posts go in
   (indigo), the answer comes back (pink). Paths are shared by the drawn line and the dot's offset-path. */
const WIDE = {
  view: "0 0 1120 360",
  sources: [
    { y: 70, label: "Claude Code", sub: "on Studio", mark: "claude", hue: "var(--src-1)" },
    { y: 180, label: "Codex", sub: "on Build box", mark: "codex", hue: "var(--src-2)" },
    { y: 290, label: "A script", sub: "nightly backup", mark: "script", hue: "var(--src-3)" },
  ],
  paths: [
    "M 262 70 C 380 70, 400 180, 498 180",
    "M 262 180 L 498 180",
    "M 262 290 C 380 290, 400 180, 498 180",
  ],
  toPhone: "M 742 180 L 900 180",
  back: "M 900 180 L 742 180 L 498 180 C 400 180, 380 70, 262 70",
};

const NARROW = {
  view: "0 0 360 640",
  paths: ["M 60 110 C 60 200, 180 190, 180 262", "M 180 110 L 180 262", "M 300 110 C 300 200, 180 190, 180 262"],
  toPhone: "M 180 378 L 180 488",
  back: "M 180 488 L 180 378 L 180 262 C 180 190, 60 200, 60 110",
};

function Mark({ kind }: { kind: string }) {
  if (kind === "claude")
    return (
      <path d="M23.9 20H31M22.8 22.8l3.8 3.8M20 23.9V31M17.2 22.8l-3.8 3.8M16.1 20H9M17.2 17.2l-3.8-3.8M20 16.1V9M22.8 17.2l3.8-3.8" />
    );
  if (kind === "codex") return <path d="M11.8 13.6l7.4 6.4-7.4 6.4M21.8 26.8h6.8" />;
  return <path d="M11 14h18M11 20h12M11 26h15" />;
}

function SourceTile({ x, y, hue, kind }: { x: number; y: number; hue: string; kind: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width="40" height="40" rx="11" fill={hue} />
      <g fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <Mark kind={kind} />
      </g>
    </g>
  );
}

function Wide() {
  return (
    <svg className={styles.wide} viewBox={WIDE.view} role="img" aria-labelledby="how-wide-t">
      <title id="how-wide-t">
        Claude Code, Codex and a script each post to the humanctl server; the server shows it on your phone, and your answer
        goes back to the agent that asked.
      </title>
      {WIDE.sources.map((s) => (
        <g key={s.label}>
          <rect className={styles.chip} x="24" y={s.y - 34} width="238" height="68" rx="18" />
          <SourceTile x={40} y={s.y - 20} hue={s.hue} kind={s.mark} />
          <text className={styles.label} x="96" y={s.y - 3}>
            {s.label}
          </text>
          <text className={styles.sub} x="96" y={s.y + 19}>
            {s.sub}
          </text>
        </g>
      ))}
      {WIDE.paths.map((d) => (
        <path key={d} className={styles.line} d={d} />
      ))}
      <path className={styles.line} d={WIDE.toPhone} />

      <rect className={styles.server} x="498" y="124" width="244" height="112" rx="24" />
      <image href="/mark.svg" x="538" y="150" width="34" height="34" />
      <text className={styles.serverT} x="586" y="174">
        humanctl
      </text>
      <text className={styles.sub} x="538" y="210">
        your server
      </text>

      <g transform="translate(900 96)">
        <rect className={styles.phone} width="96" height="168" rx="22" />
        <rect className={styles.screen} x="3.5" y="3.5" width="89" height="161" rx="18.5" />
        <rect className={styles.island} x="35" y="10" width="26" height="8" rx="4" />
        <rect className={styles.row} x="16" y="36" width="64" height="9" rx="4.5" />
        <rect className={styles.rowDim} x="16" y="52" width="48" height="7" rx="3.5" />
        <rect className={styles.btnA} x="16" y="70" width="30" height="16" rx="6" />
        <rect className={styles.btnB} x="50" y="70" width="30" height="16" rx="6" />
        <rect className={styles.rowDim} x="16" y="104" width="64" height="7" rx="3.5" />
        <rect className={styles.rowDim} x="16" y="118" width="40" height="7" rx="3.5" />
      </g>
      <text className={styles.label} x="1018" y="174">
        Your
      </text>
      <text className={styles.label} x="1018" y="198">
        phone
      </text>

      {WIDE.paths.map((d, i) => (
        <circle key={`in-${i}`} className={styles.dot} r="5" style={{ offsetPath: `path("${d}")`, animationDelay: `${i * 1.1}s` }} />
      ))}
      <circle className={`${styles.dot} ${styles.dotOut}`} r="5" style={{ offsetPath: `path("${WIDE.toPhone}")` }} />
      <circle className={`${styles.dot} ${styles.dotBack}`} r="5.5" style={{ offsetPath: `path("${WIDE.back}")` }} />
    </svg>
  );
}

function Narrow() {
  const xs = [60, 180, 300];
  const src = WIDE.sources;
  return (
    <svg className={styles.narrow} viewBox={NARROW.view} role="img" aria-labelledby="how-narrow-t">
      <title id="how-narrow-t">
        Claude Code, Codex and a script each post to the humanctl server; the server shows it on your phone, and your answer
        goes back to the agent that asked.
      </title>
      {src.map((s, i) => (
        <g key={s.label}>
          <SourceTile x={xs[i] - 22} y={18} hue={s.hue} kind={s.mark} />
          <text className={styles.label} x={xs[i]} y={86} textAnchor="middle">
            {s.label}
          </text>
        </g>
      ))}
      {NARROW.paths.map((d) => (
        <path key={d} className={styles.line} d={d} />
      ))}
      <path className={styles.line} d={NARROW.toPhone} />
      <rect className={styles.server} x="70" y="262" width="220" height="116" rx="24" />
      <image href="/mark.svg" x="100" y="288" width="32" height="32" />
      <text className={styles.serverT} x="144" y="311">
        humanctl
      </text>
      <text className={styles.sub} x="100" y="348">
        your server
      </text>
      <g transform="translate(140 488)">
        <rect className={styles.phone} width="80" height="140" rx="19" />
        <rect className={styles.screen} x="3" y="3" width="74" height="134" rx="16" />
        <rect className={styles.island} x="29" y="8" width="22" height="7" rx="3.5" />
        <rect className={styles.row} x="13" y="30" width="54" height="8" rx="4" />
        <rect className={styles.btnA} x="13" y="50" width="25" height="13" rx="5" />
        <rect className={styles.btnB} x="42" y="50" width="25" height="13" rx="5" />
        <rect className={styles.rowDim} x="13" y="80" width="54" height="6" rx="3" />
      </g>
      {NARROW.paths.map((d, i) => (
        <circle key={`in-${i}`} className={styles.dot} r="5" style={{ offsetPath: `path("${d}")`, animationDelay: `${i * 1.1}s` }} />
      ))}
      <circle className={`${styles.dot} ${styles.dotOut}`} r="5" style={{ offsetPath: `path("${NARROW.toPhone}")` }} />
      <circle className={`${styles.dot} ${styles.dotBack}`} r="5.5" style={{ offsetPath: `path("${NARROW.back}")` }} />
    </svg>
  );
}

type Step = { t: string; p: string; cmds: { c: string; s: string }[] };

/* Each step says what to do in plain words, with the commands beside it. */
const STEPS: Step[] = [
  {
    t: "Run the server.",
    p: "Pick a computer that stays on. It needs Node 24. Your phone reaches it through a tunnel with a sign-in page.",
    cmds: [
      { c: "humanctl-server init --owner-email you@example.net --owner-name Robin", s: "Run once. It makes a folder for your data." },
      { c: "humanctl-server serve", s: "Starts the server." },
    ],
  },
  {
    t: "Link each computer your agents use.",
    p: "Run these on each one. Tap Allow on your phone, and that computer can post.",
    cmds: [
      { c: "humanctl login", s: "Shows a link. Open it and tap Allow." },
      { c: "humanctl skill install", s: "Teaches Claude Code and Codex when to post and when to ask." },
      { c: "humanctl hooks install", s: "Each new session reads your latest answers." },
    ],
  },
  {
    t: "Answer from your phone.",
    p: "Work and questions show up in your feed. The agent that asked hears you in about a second.",
    cmds: [{ c: "humanctl feed follow", s: "What an agent runs to wait for you. The skill sets this up." }],
  },
];

export function HowSection() {
  return (
    <section id="how" className="section alt">
      <div className="wrap">
        <div className="center" style={{ maxWidth: 820 }}>
          <span className="kicker">How it works</span>
          <h2 className="h2">One server links your agents to your phone.</h2>
          <p className="lede">It runs on a computer you own. Your posts, answers and boards stay there.</p>
        </div>
        <div className={styles.diagram}>
          <Wide />
          <Narrow />
        </div>
        <ol className={styles.steps}>
          {STEPS.map((s, i) => (
            <li key={s.t} className={styles.step}>
              <div className={styles.say}>
                <span className={styles.n}>{i + 1}</span>
                <h3>{s.t}</h3>
                <p>{s.p}</p>
              </div>
              <div className={styles.cmds}>
                {s.cmds.map((r) => (
                  <div key={r.c} className={styles.cmd}>
                    <CopyLine command={r.c} />
                    <span>{r.s}</span>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ol>
        <p className={styles.note}>
          This version is not on npm yet. npm still has the old one, 0.20.{" "}
          <Link className="link" href="/docs/quickstart">
            <span>Full setup in the docs</span>
            <G name="chev" />
          </Link>
        </p>
      </div>
    </section>
  );
}
