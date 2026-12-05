import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import styles from "./faq.module.css";

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "Which agents work with it?",
    a: (
      <>
        Claude Code and Codex, with the skill and the hooks. Any other agent or script that can run a command can use the{" "}
        <code>humanctl</code> command too.
      </>
    ),
  },
  {
    q: "How does the agent hear my answer?",
    a: (
      <>
        The agent waits with <code>humanctl feed follow</code>. Each answer, reply or vote comes back to it as one line of
        JSON. A new session reads what it missed with <code>humanctl inbox</code>.
      </>
    ),
  },
  {
    q: "Where does my data live?",
    a: <>On the computer that runs the server, in one SQLite file and a folder of pictures. There is no humanctl cloud.</>,
  },
  {
    q: "How does my phone reach the server?",
    a: (
      <>
        Through a tunnel or a private network, with a sign-in page in front. Each computer that posts gets its own key. A
        key can only do what you allowed.
      </>
    ),
  },
  {
    q: "Is there an iPhone app?",
    a: <>Not yet. Your phone uses the server&apos;s web page. An iPhone app, with answers from the Lock Screen, comes later.</>,
  },
  {
    q: "Is there a hosted version?",
    a: <>Not yet. A hosted version, so you don&apos;t have to run a server, comes later.</>,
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
