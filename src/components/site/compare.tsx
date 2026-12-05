import styles from "./compare.module.css";

const COLS = ["Terminal tabs", "An agent's own phone app", "humanctl"] as const;

const ROWS: { k: string; v: [string, string, string] }[] = [
  {
    k: "What you see",
    v: ["One session per tab, at the desk", "That vendor's sessions", "Every agent and script in one feed"],
  },
  {
    k: "How you answer",
    v: ["Type in the terminal", "In that app", "A tap, a few words or a voice note"],
  },
  {
    k: "Taste questions",
    v: ["Described in prose", "Described in prose", "A board you swipe, with the agent's predictions"],
  },
  {
    k: "Where answers live",
    v: ["In scrollback", "In that vendor's history", "On your server, for any agent you link"],
  },
];

export function CompareSection() {
  return (
    <section id="compare" className="section">
      <div className="wrap">
        <div className={styles.head}>
          <span className="kicker">Compared</span>
          <h2 className="h2">How you hear from agents today.</h2>
          <p className="lede">
            Claude Code and Codex each have their own apps for their own sessions. humanctl puts every agent you run in one
            feed, on a server you run.
          </p>
        </div>
        <div className={styles.scroller}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Question</span>
                </th>
                {COLS.map((c, i) => (
                  <th key={c} scope="col" className={i === 2 ? styles.us : undefined}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.k}>
                  <th scope="row">{r.k}</th>
                  {r.v.map((v, i) => (
                    <td key={i} className={i === 2 ? styles.us : undefined} data-col={COLS[i]}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
