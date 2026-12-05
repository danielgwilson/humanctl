import Image from "next/image";
import Link from "next/link";
import { GITHUB_URL, navGroups, orderedPages } from "../_lib/source";
import { GitHubIcon } from "./icons";
import { MobileNav } from "./mobile-nav";
import { Search } from "./search";

/** The docs' top bar: the mark and name, Docs, search, and the site's links. The site has its own root layout, so a
 *  Link to / is a full page load and no docs CSS reaches it. */
export function DocsHeader() {
  const groups = navGroups();
  const pages = orderedPages();
  return (
    <header className="d-header">
      <div className="d-header-in">
        <div className="d-brand">
          <Link className="d-brand-home" href="/" aria-label="humanctl home">
            <Image src="/mark.svg" alt="" width={28} height={28} priority />
            <span>humanctl</span>
          </Link>
          <Link className="d-brand-docs" href="/docs">
            Docs
          </Link>
        </div>
        <Search pages={pages} />
        <nav className="d-links" aria-label="Site">
          <Link href="/">Home</Link>
          <a href="/changelog">Changelog</a>
          <a className="d-gh" href={GITHUB_URL}>
            <GitHubIcon />
            <span>GitHub</span>
          </a>
        </nav>
        <MobileNav groups={groups} github={GITHUB_URL} />
      </div>
    </header>
  );
}
