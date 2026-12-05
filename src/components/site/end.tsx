import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import { GITHUB_URL } from "./nav";
import styles from "./end.module.css";

/** One big line and one button, then the maker's handle. */
export function EndSection() {
  return (
    <section className={`section ${styles.end}`} aria-labelledby="end-h">
      <div className="wrap center">
        <h2 id="end-h" className={styles.big}>
          Your human is the bottleneck.
        </h2>
        <p className={styles.sub}>Give your agents one place to reach you.</p>
        <div className={styles.actions}>
          <a className="btn" href={GITHUB_URL}>
            <G name="github" />
            View on GitHub
          </a>
          <Link className="link" href="/docs">
            <span>Read the docs</span>
            <G name="chev" />
          </Link>
        </div>
        <p className={styles.maker}>
          Made by{" "}
          <a href="https://github.com/danielgwilson">
            <span>@danielgwilson</span>
          </a>
          . Questions and ideas go to{" "}
          <a href={`${GITHUB_URL}/issues`}>
            <span>GitHub issues</span>
          </a>
          .
        </p>
      </div>
    </section>
  );
}
