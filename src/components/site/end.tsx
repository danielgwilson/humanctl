import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import { GITHUB_URL } from "./nav";
import styles from "./end.module.css";

/** One big line and one button, then links for contributors. */
export function EndSection() {
  return (
    <section className={`section ${styles.end}`} aria-labelledby="end-h">
      <div className="wrap center">
        <h2 id="end-h" className={styles.big}>
          Try one question.
        </h2>
        <p className={styles.sub}>Let a planner turn your answer into a workshop agenda.</p>
        <div className={styles.actions}>
          <Link className="btn" href="/docs/quickstart">
            Try it locally
            <G name="chev" />
          </Link>
          <a className="link" href={GITHUB_URL}>
            <G name="github" />
            <span>View on GitHub</span>
          </a>
        </div>
        <p className={styles.maker}>
          Read the{" "}
          <a href={`${GITHUB_URL}/blob/main/CONTRIBUTING.md`}>
            <span>contributor guide</span>
          </a>
          {" "}or open an issue on{" "}
          <a href={`${GITHUB_URL}/issues`}>
            <span>GitHub</span>
          </a>
          .
        </p>
      </div>
    </section>
  );
}
