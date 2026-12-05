import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import styles from "./faq.module.css";

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "Which agents work with it?",
    a: (
      <>
        Claude Code and Codex, through the agent skill and the session hooks. Any other agent or script that can run a shell
        command can post and ask with the <code>humanctl</code> CLI.
      </>
    ),
  },
  {
    q: "How does the agent hear my answer?",
    a: (
      <>
        An agent waiting on <code>humanctl feed follow</code> gets one JSON line for each thing you do: an answer, a reply, a
        vote. A session that starts later reads the same lines from <code>humanctl inbox</code>, and the session hook does
        that at startup.
      </>
    ),
  },
  {
    q: "Where does my data live?",
    a: <>On the machine that runs the server: one SQLite file and a folder of uploaded pictures. There is no humanctl cloud.</>,
  },
  {
    q: "How does my phone reach the server?",
    a: (
      <>
        Through a tunnel or a private network, with sign-in in front of the page. Agents on other machines use a token per
        machine, which carries only what it was given: post, put boards, read answers, follow the feed.
      </>
    ),
  },
  {
    q: "Is there an iPhone app?",
    a: <>The phone uses the server&apos;s web page. A native iPhone app, with answers from the Lock Screen, comes later.</>,
  },
  {
    q: "Is there a hosted version?",
    a: <>Not yet. A hosted humanctl, for people who would rather not run a server, comes later.</>,
  },
  {
    q: "What goes on a board?",
    a: (
      <>
        Anything an agent wants your taste on: looks, names, directions, plans, copy. Each card is a picture or a claim, and
        the agent seals a prediction of your answer on every one.
      </>
    ),
  },
  {
    q: "How do you say the name?",
    a: <>Human control.</>,
  },
];

export function FaqSection() {
  return (
    <section id="faq" className="section">
      <div className={`wrap ${styles.wrap}`}>
        <div>
          <span className="kicker">Questions</span>
          <h2 className="h2">FAQ</h2>
          <p className={styles.more}>
            <Link className="link" href="/docs">
              <span>More in the docs</span>
              <G name="chev" />
            </Link>
          </p>
        </div>
        <div className={styles.list}>
          {FAQ.map((f) => (
            <details key={f.q} className={styles.item}>
              <summary>
                <span>{f.q}</span>
                <G name="chev" />
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
