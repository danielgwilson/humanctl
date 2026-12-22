import docs from "../../content/docs/meta.json";

export const pages = [
  "/", "/changelog", "/docs",
  ...docs.pages.filter((p) => p !== "index" && !p.startsWith("---")).map((p) => "/docs/" + p),
];

export const siteEvents = [
  "$pageview", "headline_advanced", "agent_view_opened", "human_view_opened",
  "demo_answered", "demo_answered_with_condition", "demo_reply_shown", "board_voted",
  "quickstart_clicked", "github_clicked", "install_copied", "command_copied", "guide_copied",
] as const;

let tab: string | undefined;
function tabId() {
  if (tab) return tab;
  try {
    const saved = sessionStorage.getItem("humanctl-visit");
    tab = saved || crypto.randomUUID();
    sessionStorage.setItem("humanctl-visit", tab);
  } catch {
    tab = crypto.randomUUID();
  }
  return tab;
}

// Only explicit interactions on public routes. No cookies, query, hash,
// referrer, DOM text, or cross-site/CLI identity.
export function track(event: typeof siteEvents[number]) {
  const { hostname, pathname } = window.location;
  if (!["humanctl.com", "www.humanctl.com"].includes(hostname) || !pages.includes(pathname)) return;
  if (navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return;
  try {
    void fetch("/api/metrics", {
      method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "site", event, path: pathname, id: tabId() }),
    }).catch(() => {});
  } catch { /* Tracking must never block an interaction. */ }
}
