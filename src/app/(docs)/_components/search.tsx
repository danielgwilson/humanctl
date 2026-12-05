"use client";

import { useStaticSearch } from "fumadocs-core/search/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { CloseIcon, HashIcon, PageIcon, SearchIcon, TextIcon } from "./icons";

export interface SearchPage {
  title: string;
  url: string;
  group: string;
}

interface Row {
  id: string;
  url: string;
  kind: "page" | "heading" | "text";
  text: string;
  /** The page a heading or a line sits on. */
  page?: string;
}

const LIMIT = 14;

/** Search results arrive as Markdown; the list shows them as text. */
function plain(md: string): string {
  return md
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function marked(text: string, query: string): ReactNode {
  const words = query
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return text;
  const re = new RegExp(`(${words.join("|")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>));
}

const noop = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * Search in the header. On a laptop it is a field whose results drop below it, beside the page and over nothing
 * else; on a phone a button opens the field and the results under the header. Cmd K, Ctrl K or / focuses it.
 * The index is built at build time (/docs/search.json) and searched in the browser.
 */
export function Search({ pages }: { pages: SearchPage[] }) {
  const router = useRouter();
  const { search, onSearchChange, data, error } = useStaticSearch({ from: "/docs/search.json", delayMs: 80 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const keyHint = useSyncExternalStore(noop, () => (isMac() ? "⌘K" : "Ctrl K"), () => "⌘K");

  const query = search.trim();
  const titleOf = (url: string) => pages.find((p) => p.url === url.split("#")[0])?.title;
  const rows: Row[] = !query
    ? pages.map((p) => ({ id: p.url, url: p.url, kind: "page", text: p.title, page: p.group }))
    : (data?.items ?? [])
        .flatMap((item) => (item.type === "table" ? item.rows : [item]))
        .slice(0, LIMIT)
        .map((r) => ({ id: r.id, url: r.url, kind: r.type, text: plain(r.content), page: titleOf(r.url) }));
  const current = Math.min(active, Math.max(rows.length - 1, 0));

  const close = () => {
    setOpen(false);
    input.current?.blur();
  };
  const go = (row: Row | undefined) => {
    if (!row) return;
    setOpen(false);
    onSearchChange("");
    input.current?.blur();
    router.push(row.url);
  };
  const openNow = () => {
    flushSync(() => setOpen(true));
    input.current?.focus();
  };

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        flushSync(() => setOpen(true));
        input.current?.focus();
        input.current?.select();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((current + 1) % Math.max(rows.length, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current - 1 + rows.length) % Math.max(rows.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(rows[current]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [open, current, listId]);

  return (
    <div className="d-search" data-open={open} ref={box}>
      <button type="button" className="d-icon-btn d-search-trigger" aria-label="Search the docs" onClick={openNow}>
        <SearchIcon />
      </button>
      <div className="d-search-box">
        <label className="d-search-field">
          <SearchIcon className="d-search-glyph" />
          <span className="d-sr">Search the docs</span>
          <input
            ref={input}
            type="search"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && rows.length ? `${listId}-${current}` : undefined}
            placeholder="Search docs"
            autoComplete="off"
            spellCheck={false}
            value={search}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
          />
          <kbd className="d-search-kbd" aria-hidden>
            {keyHint}
          </kbd>
          <button type="button" className="d-search-cancel" onClick={close}>
            <CloseIcon />
            <span className="d-sr">Close search</span>
          </button>
        </label>
        {open ? (
          <div className="d-search-panel">
            <p className="d-search-head">{query ? (error ? "Search did not load. Reload the page to try again." : rows.length ? "Results" : `Nothing matches “${query}”`) : "Pages"}</p>
            <ul id={listId} role="listbox" aria-label="Search results" className="d-search-list">
              {rows.map((row, i) => (
                <li key={`${row.id}-${i}`} role="presentation">
                  <Link
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === current}
                    href={row.url}
                    className="d-search-row"
                    data-kind={row.kind}
                    onMouseMove={() => i !== current && setActive(i)}
                    onClick={(e) => {
                      e.preventDefault();
                      go(row);
                    }}
                  >
                    <span className="d-search-icon">{row.kind === "page" ? <PageIcon /> : row.kind === "heading" ? <HashIcon /> : <TextIcon />}</span>
                    <span className="d-search-text">
                      <span className="d-search-title">{marked(row.text, query)}</span>
                      {row.page && (row.kind !== "page" || !query) ? <span className="d-search-page">{row.page}</span> : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="d-search-foot" aria-hidden>
              <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
              <span><kbd>↵</kbd> open</span>
              <span><kbd>esc</kbd> close</span>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
