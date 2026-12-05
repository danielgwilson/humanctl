import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import { CopyLine } from "./copy-line";
import styles from "./selfhost.module.css";

const NEEDS = [
  { t: "Node 24", s: "The server is one Node process with a SQLite file." },
  { t: "A machine that stays on", s: "A desktop, a small server or a cloud VM." },
  { t: "A way for your phone to reach it", s: "A tunnel or a private network, with sign-in in front of the page." },
];

const ON_SERVER = [
  { c: "humanctl-server init --owner-email you@example.net --owner-name Robin", s: "Once. Makes the data folder." },
  { c: "humanctl-server serve", s: "Starts the server on 127.0.0.1." },
];

const ON_EACH = [
  { c: "humanctl login", s: "Prints a link. Tap Allow on your phone; the token is saved and never printed." },
  { c: "humanctl skill install", s: "Teaches Claude Code and Codex when to post and when to ask." },
  { c: "humanctl hooks install", s: "Reads your new answers into each session as it starts." },
];

export function SelfHostSection() {
  return (
    <section id="self-host" className="section alt">
      <div className="wrap">
        <div className={styles.head}>
          <span className="kicker">Run it yourself</span>
          <h2 className="h2">Run it on a machine you own.</h2>
          <p className="lede">
            Posts, answers and boards stay in one SQLite file on that machine. Every machine that posts to it gets its own
            token, linked with a tap on your phone.
          </p>
        </div>
        <div className={styles.grid}>
          <div className={styles.panel}>
            <h3>You need</h3>
            <ul className={styles.needs}>
              {NEEDS.map((n) => (
                <li key={n.t}>
                  <G name="check" />
                  <span>
                    <b>{n.t}</b>
                    <small>{n.s}</small>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.panel}>
            <h3>On the server</h3>
            <div className={styles.cmds}>
              {ON_SERVER.map((r) => (
                <div key={r.c} className={styles.cmd}>
                  <CopyLine command={r.c} />
                  <span>{r.s}</span>
                </div>
              ))}
            </div>
            <h3 className={styles.h3b}>On each machine your agents use</h3>
            <div className={styles.cmds}>
              {ON_EACH.map((r) => (
                <div key={r.c} className={styles.cmd}>
                  <CopyLine command={r.c} />
                  <span>{r.s}</span>
                </div>
              ))}
            </div>
            <p className={styles.note}>
              The server and this CLI ship in the next npm release. npm has humanctl 0.20, the older CLI.{" "}
              <Link className="link" href="/docs/quickstart">
                <span>Full setup in the docs</span>
                <G name="chev" />
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
