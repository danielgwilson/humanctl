"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import type { NavGroup } from "../_lib/source";
import { CloseIcon, MenuIcon } from "./icons";
import { Sidebar } from "./sidebar";

/** Under 860 px the sidebar folds into a menu that drops from the header and covers the page until a link is tapped. */
export function MobileNav({ groups, github }: { groups: NavGroup[]; github: string }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const id = useId();

  // A new page closes the menu.
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.documentElement.dataset.lock = "menu";
    window.addEventListener("keydown", onKey);
    return () => {
      delete document.documentElement.dataset.lock;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="d-mnav">
      <button
        type="button"
        className="d-icon-btn"
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? "Close the menu" : "Open the menu"}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <CloseIcon /> : <MenuIcon />}
      </button>
      <div id={id} className="d-mnav-panel" data-open={open} hidden={!open}>
        <Sidebar groups={groups} onNavigate={() => setOpen(false)} />
        <div className="d-mnav-site">
          <Link href="/" onClick={() => setOpen(false)}>Home</Link>
          <a href="/changelog">Changelog</a>
          <a href={github}>GitHub</a>
        </div>
      </div>
    </div>
  );
}
