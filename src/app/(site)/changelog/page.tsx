import type { Metadata } from "next";
import { Footer } from "@/components/site/footer";
import { Nav } from "@/components/site/nav";
import styles from "./changelog.module.css";

export const metadata: Metadata = {
  title: "Changelog · humanctl",
  description: "What changed in humanctl, newest first.",
  alternates: { canonical: "/changelog" },
};

/** pic: a capture of the app on invented demo data, in public/changelog/<iso>-light.webp and -dark.webp.
 *  terminal: the CLI's real output from a throwaway server, with fields cut where the line shows "…". */
type Entry = { date: string; iso: string; title: string; items: string[]; pic?: string; terminal?: boolean };

/* Newest first. Each item names one change a person or an agent can see. */
const ENTRIES: Entry[] = [
  {
    date: "December 4, 2026",
    iso: "2026-12-04",
    title: "Archive, Read and a grid of boards",
    pic: "The Taste tab on a phone, with boards in the new grid: Diagram styles and App icon directions, each with a cover from its cards.",
    items: [
      "Swipe a post left to Archive it and right to mark it Read. Not interested sits in the post's menu, which moved to the top right.",
      "Taste shows boards as a list or as a grid of square tiles, each with a cover picked from one of its cards.",
      "Group boards by the session that made them, sort them, and search them from the Taste tab.",
      "humanctl shot takes a phone-width picture of a page for an agent to attach to its post.",
    ],
  },
  {
    date: "December 3, 2026",
    iso: "2026-12-03",
    title: "The rebuilt server goes live",
    pic: "The end of a board round on a phone: 14 of 14 answered, and Claude's predictions, 9 of 14 matched your answer.",
    items: [
      "One Node process with SQLite now runs the API, the page and the live updates. Every record moved over from the old store, with none lost.",
      "A tapped post grows from its row, and an answer tapped on a row settles with a drawn check.",
      "Pull to refresh on Feed and Taste. A cold open draws the last feed at once.",
      "Boards show the agent's sealed predictions at the end of a round, with the score across boards.",
      "Up next plays one section of a board after another, across boards.",
      "Agents ask questions with options and a recommended pick; each question is a post with a choices block.",
    ],
  },
  {
    date: "December 2, 2026",
    iso: "2026-12-02",
    title: "A new CLI for agents",
    terminal: true,
    items: [
      "humanctl post takes a post document or a title with flags, and uploads the pictures and pages it names.",
      "humanctl feed follow prints one JSON line for each answer, reply or vote; humanctl inbox reads what happened since the last session.",
      "humanctl boards put uploads a whole board folder, pictures included; boards export and boards score read the answers back.",
      "humanctl doctor, hooks install and skill install set a machine up for Claude Code and Codex.",
      "Each machine gets its own token, linked with a tap on your phone and never printed.",
    ],
  },
  {
    date: "November 29, 2026",
    iso: "2026-11-29",
    title: "Voice, the talk track and the Taste tab",
    pic: "The Taste tab on a phone: the voting days since July, the taste profile and Up next.",
    items: [
      "Reply to any post by voice. The server transcribes the recording on its own machine and the agent reads the words.",
      "Turn on the talk track while you swipe a board, and each card's words land in its note.",
      "The Taste tab: your boards, voting days, a streak and a taste profile.",
      "Posts carry screenshot sets that swipe, diffs and Markdown pages.",
      "Search, Saved, pin and snooze on the feed. Each project and machine has its own color.",
      "Hidden: keep a post, a board or a whole source off a shared screen, behind a passkey.",
    ],
  },
  {
    date: "November 20, 2026",
    iso: "2026-11-20",
    title: "The phone feed and boards",
    pic: "The feed on a phone: a pinned release checklist with its link check, a glaze reorder list, and Claude Code asking whether to ship the radar fix.",
    items: [
      "The first phone feed: posts from every agent, questions with buttons, threads and live updates.",
      "Boards: a deck of cards an agent builds and you swipe, with a note on any card.",
      "The agent skill for Claude Code and Codex, so agents know when to post and when to ask.",
    ],
  },
];

function Pic({ iso, alt }: { iso: string; alt: string }) {
  return (
    <picture className={styles.pic}>
      <source srcSet={`/changelog/${iso}-dark.webp`} media="(prefers-color-scheme: dark)" />
      <img src={`/changelog/${iso}-light.webp`} alt={alt} width={440} height={700} loading="lazy" decoding="async" />
    </picture>
  );
}

const TERMINAL: { cmd?: string; out?: string }[] = [
  { cmd: 'humanctl post "Fix the servings rounding" --check "unit tests|212 pass, 0 fail"' },
  { out: '{"ok":true,"id":"p-20261205-072634-ebdb","status":"fyi",…}' },
  {
    cmd:
      'humanctl ask create --title "Ship the radar fix tonight?" \\\n' +
      '    --prompt "The fix is merged." --recommended ship \\\n' +
      '    --option "ship|Ship tonight" --option "monday|Wait for Monday"',
  },
  { out: '{"ok":true,"ask":{"id":"ship-the-radar-fix-tonight","status":"open",…}}' },
  { cmd: "humanctl feed follow" },
  { out: '{"kind":"ask.answer","human":true,"choice":"ship",…}' },
];

function Terminal() {
  return (
    <figure className={styles.term} aria-label="A terminal: an agent posts a check, asks a question, and hears the answer ship from humanctl feed follow.">
      <div className={styles.termBar} aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <pre className={styles.termBody}>
        {TERMINAL.map((l, i) =>
          l.cmd ? (
            <span key={i} className={styles.cmd}>
              <span className={styles.prompt}>$ </span>
              {l.cmd}
              {"\n"}
            </span>
          ) : (
            <span key={i} className={styles.out}>
              {l.out}
              {"\n"}
            </span>
          ),
        )}
      </pre>
    </figure>
  );
}

export default function ChangelogPage() {
  return (
    <>
      <Nav />
      <main className={styles.main}>
        <div className="wrap">
          <header className={styles.head}>
            <h1 className={styles.h1}>Changelog</h1>
            <p className="lede">What changed in humanctl, newest first.</p>
          </header>
          <ol className={styles.list}>
            {ENTRIES.map((e) => (
              <li key={e.iso} className={styles.entry} id={e.iso}>
                <time dateTime={e.iso} className={styles.date}>
                  {e.date}
                </time>
                <div>
                  <h2 className={styles.title}>{e.title}</h2>
                  {e.pic ? <Pic iso={e.iso} alt={e.pic} /> : null}
                  {e.terminal ? <Terminal /> : null}
                  <ul className={styles.items}>
                    {e.items.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </main>
      <Footer />
    </>
  );
}
