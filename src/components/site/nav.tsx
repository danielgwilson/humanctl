import Image from "next/image";
import Link from "next/link";
import { G } from "@/components/app-ui/icons";
import styles from "./nav.module.css";

export const GITHUB_URL = "https://github.com/danielgwilson/humanctl";

/** The page's one glass surface. Docs is a separate app, so it is a plain link (a full page load). */
export function Nav() {
  return (
    <header className={styles.nav}>
      <div className={`wrap ${styles.inner}`}>
        <Link className={styles.mark} href="/" aria-label="humanctl home">
          <Image src="/mark.svg" alt="" width={30} height={30} priority />
          <span>humanctl</span>
        </Link>
        <nav className={styles.links} aria-label="Site">
          <Link href="/docs">Docs</Link>
          <Link href="/changelog">Changelog</Link>
          <a className={styles.gh} href={GITHUB_URL}>
            <G name="github" />
            <span>GitHub</span>
          </a>
        </nav>
      </div>
    </header>
  );
}
