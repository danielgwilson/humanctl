/*
 * Invented demo posts for the feed chapter's six tiles. Same world as app-ui/demo.ts: Robin's projects,
 * the Studio laptop and the Build box. Each tile loops one change a real post goes through.
 */
import type { DemoPost } from "@/components/app-ui/demo";

export const CHECK_POST: DemoPost = {
  id: "tile-check",
  agent: "codex",
  hue: "indigo",
  project: "orchard",
  machine: "studio",
  title: "Fix the servings rounding",
  body: "Amounts now round to the nearest quarter. Three servings of soup now ask for 3/4 cup.",
  when: "Just now",
};
export const CHECK_ROWS = [
  { what: "typecheck", result: "0 errors" },
  { what: "lint", result: "0 warnings" },
];
export const CHECK_RUN = { what: "unit tests", running: "running", done: "212 pass, 0 fail" };

export const DIFF_POST: DemoPost = {
  id: "tile-diff",
  agent: "codex",
  hue: "indigo",
  project: "orchard",
  machine: "studio",
  title: "Round amounts to quarters",
  when: "Just now",
};
export const DIFF = {
  files: 2,
  plus: 8,
  minus: 1,
  open: { dir: "src/", name: "scale.ts", plus: 2, minus: 1, hunk: "Line 12", ctx: "export function scale(" },
  shut: { dir: "test/", name: "scale.test.ts", plus: 6 },
  lines: [
    { kind: "ctx", text: "const per = amount * factor;" },
    { kind: "del", text: "return per;" },
    { kind: "add", text: "const q = Math.round(per * 4);" },
    { kind: "add", text: "return q / 4;" },
  ] as { kind: "add" | "del" | "ctx"; text: string }[],
};

export const PICTURES_POST: DemoPost = {
  id: "tile-pictures",
  agent: "claude",
  hue: "purple",
  project: "kiln",
  machine: "build",
  title: "Booking flow, three screens",
  when: "Sunday",
};

