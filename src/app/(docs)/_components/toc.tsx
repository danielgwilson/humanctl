"use client";

import { AnchorProvider, TOCItem, type TOCItemType } from "fumadocs-core/toc";
import type { ReactNode } from "react";

/** Tracks which heading is on screen, for the page's "On this page" list. */
export function TocProvider({ toc, children }: { toc: TOCItemType[]; children: ReactNode }) {
  return (
    <AnchorProvider toc={toc} single>
      {children}
    </AnchorProvider>
  );
}

/** The page's headings beside the text, with the one being read marked. */
export function Toc({ toc }: { toc: TOCItemType[] }) {
  if (toc.length < 2) return null;
  return (
    <nav className="d-toc" aria-label="On this page">
      <p className="d-toc-label">On this page</p>
      <ul>
        {toc.map((item) => (
          <li key={item.url} data-depth={item.depth}>
            <TOCItem href={item.url} className="d-toc-link">
              {item.title}
            </TOCItem>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Under 1200 px the same list folds into the page header. */
export function TocFold({ toc }: { toc: TOCItemType[] }): ReactNode {
  if (toc.length < 2) return null;
  return (
    <details className="d-tocfold">
      <summary>On this page</summary>
      <ul>
        {toc.map((item) => (
          <li key={item.url} data-depth={item.depth}>
            <a href={item.url}>{item.title}</a>
          </li>
        ))}
      </ul>
    </details>
  );
}
