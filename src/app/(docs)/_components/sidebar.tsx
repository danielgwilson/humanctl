"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavGroup } from "../_lib/source";

/** The page list, in meta.json's groups. The open page is marked for screen readers and in color with a weight change. */
export function Sidebar({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="d-side" aria-label="Docs">
      {groups.map((g) => (
        <div className="d-side-group" key={g.name || "top"}>
          {g.name ? <p className="d-side-label">{g.name}</p> : null}
          <ul>
            {g.items.map((item) => {
              const active = pathname === item.url;
              return (
                <li key={item.url}>
                  <Link
                    href={item.url}
                    className="d-side-link"
                    aria-current={active ? "page" : undefined}
                    onClick={onNavigate}
                  >
                    {item.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
