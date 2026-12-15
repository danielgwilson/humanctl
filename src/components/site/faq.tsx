import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import styles from "./faq.module.css";

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "Which agents work with it?",
    a: (
      <>
        Any agent or script that can run a shell command. The optional skill supports Claude Code and Codex. Try the included planner without a model or an account.
      </>
    ),
  },
  {
    q: "How does the agent hear my answer?",
    a: (
      <>
        A waiting agent gets the choice and note together with <code>humanctl ask get ID --wait</code>. A new session can read missed replies with <code>humanctl inbox</code>.
      </>
    ),
  },
  {
    q: "Where does my data live?",
    a: <>On the computer that runs the server, in a SQLite database and attachments. Your browser may also keep recent items on the device.</>,
  },
  {
    q: "How does my phone reach the server?",
    a: (
      <>
        Use ngrok or your own HTTPS proxy, then scan the private code from <code>humanctl open --phone</code>. The proxy can see traffic to your Feed. Follow the <Link href="/docs/self-hosting">phone guide</Link> to pair and revoke access.
      </>
    ),
  },
  {
    q: "Is there an iPhone app?",
    a: <>Use the web app on your phone. You can add it to your Home Screen.</>,
  },
  {
    q: "Is there a hosted version?",
    a: <>You run humanctl on your own computer. This website is an interactive example with fictional data.</>,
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
