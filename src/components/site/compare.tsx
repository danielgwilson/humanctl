import styles from "./compare.module.css";

const COLS = ["Terminal tabs", "Each agent's own app", "humanctl"] as const;

const ROWS: { k: string; v: [string, string, string] }[] = [
  {
    k: "What you see",
    v: ["One agent per tab, at your desk", "Only that company's agents", "All your agents in one feed"],
  },
  {
    k: "How you answer",
    v: ["Type at your desk", "In that app", "A tap, a few words or your voice"],
  },
  {
    k: "Questions about taste",
    v: ["A long message", "A long message", "A board you swipe"],
  },
  {
    k: "Where answers are kept",
    v: ["Lost as the screen scrolls", "With that company", "On your own computer"],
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
            Claude Code and Codex each have their own app. humanctl puts all your agents in one feed, on a computer you
            own.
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
