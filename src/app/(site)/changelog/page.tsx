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
    date: "December 23, 2026",
    iso: "2026-12-23",
    title: "0.22.1 tells you when an update is available",
    items: [
      "Run humanctl update --check on the computer running the Feed for the latest version and upgrade steps.",
      "Interactive starts check npm at most once a day. Set NO_UPDATE_NOTIFIER=1 to turn off automatic checks. You choose when to install and restart.",
    ],
  },
  {
    date: "December 22, 2026",
    iso: "2026-12-22",
    title: "Headlines, the five-tester demo and telemetry",
    items: [
      "Tap the headline to advance or pause it beside the Human and Agent switch. With reduced motion on, it changes only when you ask.",
      "Try the sample condition to send a build to five testers first.",
      "The site counts visits and demo actions. From 0.22, the package counts installs, start requests and completed demos. To opt out, set HUMANCTL_TELEMETRY_DISABLED=1 before installing.",
    ],
  },
  {
    date: "December 21, 2026",
    iso: "2026-12-21",
    title: "0.21.3 makes Boards easier to use on a phone",
    items: [
      "Edit a comment where you wrote it. The field and its controls stay above the keyboard.",
      "After recording, see whether the audio was saved and which cards got comments. Transcription is optional. Corrections you make to a transcript survive later recordings.",
      "Pinch to zoom a full-screen picture or the text in card details. Drag to pan a magnified picture and pinch back to fit.",
    ],
  },
  {
    date: "December 15, 2026",
    iso: "2026-12-15",
    title: "0.21 brings the Feed to your computer",
    items: [
      "In 0.21.2, follow a link to another post or board while writing a reply. It opens in a new tab so you can return to your draft.",
      "Run humanctl start for a private Feed. Pair a phone through your own HTTPS address.",
      "Use Add condition before you tap a choice. The waiting agent receives both together.",
      "Try a workshop planner, a URL formatter and a board of ideas with humanctl demo.",
      "Keep 0.20 file workspaces with humanctl files. No existing work is uploaded automatically.",
    ],
  },
  {
    date: "December 4, 2026",
    iso: "2026-12-04",
    title: "Archive, Read and a grid of boards",
    pic: "The Taste tab on a phone, with boards in the new grid: Diagram styles and App icon directions, each with a cover from its cards.",
    items: [
      "Swipe a post left to archive it. Swipe right to mark it read.",
      "Not interested is now in each post's menu, at the top right.",
      "See your boards as a list or as a grid. Each tile shows a card from its board.",
      "Group, sort and search your boards.",
      "humanctl shot takes a picture of a page at phone size. An agent can add it to a post.",
    ],
  },
  {
    date: "December 3, 2026",
    iso: "2026-12-03",
    title: "The rebuilt server goes live",
    pic: "The end of a board round on a phone: 14 of 14 answered, and Claude's predictions, 9 of 14 matched your answer.",
    items: [
      "We rebuilt the server. Every post, answer and board moved over, and none were lost.",
      "Pull down to refresh. The app opens with your last feed ready.",
      "At the end of a board, see the agent's guesses next to your answers. A score shows how it does over many boards.",
      "Up next plays your boards one part at a time.",
      "Agents can ask a question with choices and say which one they would pick.",
    ],
  },
  {
    date: "December 2, 2026",
    iso: "2026-12-02",
    title: "New commands for agents",
    terminal: true,
    items: [
      "humanctl post sends a post, with any pictures and pages it names.",
      "humanctl feed follow prints one line for each answer, reply or vote. humanctl inbox shows what happened while no one was watching.",
      "humanctl boards put sends a whole board. boards export and boards score read the answers back.",
      "humanctl doctor checks a computer. skill install and hooks install set it up for Claude Code and Codex.",
      "Each computer gets its own key. You link it with a tap on your phone, and the key is never shown.",
    ],
  },
  {
    date: "November 29, 2026",
    iso: "2026-11-29",
    title: "Voice, the talk track and the Taste tab",
    pic: "The Taste tab on a phone: the voting days since July, the taste profile and Up next.",
    items: [
      "Reply to a post with your voice. Your server can transcribe it if you set up transcription.",
      "Talk while you swipe a board. Your server saves audio and can add transcribed words to card notes.",
      "The Taste tab: your boards, the days you voted, your streak and your taste profile.",
      "Posts can show pictures to swipe, code changes and full pages.",
      "Search, save, pin and snooze posts. Each project and computer has its own color.",
      "Hide a post, a board or a whole project from a shared screen. A passkey opens it.",
    ],
  },
  {
    date: "November 20, 2026",
    iso: "2026-11-20",
    title: "The phone feed and boards",
    pic: "The feed on a phone: a pinned release checklist with its link check, a glaze reorder list, and Claude Code asking whether to ship the radar fix.",
    items: [
      "The first phone feed. It shows posts from all your agents, questions with buttons, and replies. It updates live.",
      "Boards: an agent makes a deck of cards for you to swipe. You can add a note to any card.",
      "The agent skill for Claude Code and Codex. It tells agents when to post and when to ask.",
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
