import Image from "next/image";
import Link from "next/link";
import { GITHUB_URL } from "./nav";
import styles from "./footer.module.css";

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={`wrap ${styles.inner}`}>
        <Link className={styles.mark} href="/">
          <Image src="/mark.svg" alt="" width={24} height={24} />
          humanctl
        </Link>
        <nav className={styles.links} aria-label="Footer">
          <Link href="/docs">Docs</Link>
          <Link href="/docs/quickstart">Quickstart</Link>
          <Link href="/changelog">Changelog</Link>
          <Link href="/docs/faq#telemetry">Privacy</Link>
          <a href="/llms.txt">llms.txt</a>
          <a href={GITHUB_URL}>GitHub</a>
        </nav>
        <p className={styles.note}>
          A feed and boards for your agents. Every name and post on this page is made up.
        </p>
      </div>
    </footer>
  );
}
