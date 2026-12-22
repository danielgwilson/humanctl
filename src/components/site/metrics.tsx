"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { track } from "@/lib/site-events";

export function Metrics() {
  const path = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (path !== last.current) track("$pageview");
    last.current = path;
  }, [path]);
  useEffect(() => {
    function link(event: MouseEvent) {
      const a = event.target instanceof Element && event.target.closest("a");
      if (!a) return;
      if (a.origin === location.origin && a.pathname === "/docs/quickstart") track("quickstart_clicked");
      if (a.hostname === "github.com") track("github_clicked");
    }
    document.addEventListener("click", link, true);
    return () => document.removeEventListener("click", link, true);
  }, []);
  return null;
}
