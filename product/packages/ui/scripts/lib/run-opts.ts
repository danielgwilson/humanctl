// Options the browser checks (ui:shots, ui:layout, the key tests) share.

/** Each browser context runs four pages in parallel by default. Set UI_TABS to adjust concurrency.
 *  Each page renders one state at a time with animations stopped. */
export const TABS = Math.max(1, Math.floor(Number(process.env.UI_TABS)) || 4);

/** `--item a,b,c`: the items to limit a run to, or undefined for every item. */
export function itemsArg(argv: string[]): Set<string> | undefined {
  const i = argv.indexOf('--item');
  const v = i >= 0 ? argv[i + 1] : undefined;
  if (!v) return undefined;
  const set = new Set(v.split(',').map((s) => s.trim()).filter(Boolean));
  return set.size ? set : undefined;
}
