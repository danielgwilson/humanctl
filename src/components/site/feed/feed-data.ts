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
  body: "Scaled amounts now round to the nearest quarter, so three servings of soup ask for 3/4 cup.",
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

export const CHART_POST: DemoPost = {
  id: "tile-chart",
  agent: "claude",
  hue: "orange",
  project: "switchyard",
  machine: "studio",
  title: "Deploys per day, last two weeks",
  when: "7:58 PM",
};
/** Three weeks of deploys from a Monday; the chart shows 14 days and takes one more each turn. */
export const DEPLOYS = [6, 9, 11, 8, 12, 3, 2, 7, 14, 10, 9, 11, 2, 4, 8, 12, 10, 13, 9, 3, 2];
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const PROGRESS_POST: DemoPost = {
  id: "tile-progress",
  agent: "codex",
  hue: "pink",
  project: "ledgerline",
  machine: "build",
  title: "Importer: bank formats",
  body: "CSV, OFX and two PDF layouts read cleanly. The next one has dates in two formats.",
  when: "8:32 PM",
};
export const PROGRESS_CHECK = { what: "rows read", result: "1,204 of 1,204" };

export const PICTURES_POST: DemoPost = {
  id: "tile-pictures",
  agent: "claude",
  hue: "purple",
  project: "kiln",
  machine: "build",
  title: "Booking flow, three screens",
  when: "Sunday",
};

export const QUESTION_POST: DemoPost = {
  id: "tile-question",
  agent: "codex",
  hue: "pink",
  project: "ledgerline",
  machine: "build",
  needsYou: true,
  title: "Read 04/12 as day first?",
  body: "The fifth bank format mixes 04/12 and 12/04 in one file. Its other columns are day first.",
  when: "8:52 PM",
};
export const QUESTION_CHECK = { what: "rows with both readings", result: "31 of 640" };
export const QUESTION_OPTIONS = [
  { id: "day", label: "Day first", recommended: true },
  { id: "ask", label: "Ask per file" },
];
