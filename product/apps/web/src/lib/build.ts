// The build this page was made from (vite.config.ts): the checkout's short commit and its date, or "dev".

export const BUILD = String(import.meta.env.VITE_HUMANCTL_BUILD ?? 'dev');
const BUILD_DATE = String(import.meta.env.VITE_HUMANCTL_BUILD_DATE ?? '');

/** Show the build ID with its localized date when available. */
export function buildLine(id: string = BUILD, date: string = BUILD_DATE): string {
  const t = Date.parse(date);
  return Number.isFinite(t) ? `${id} · ${new Date(t).toLocaleDateString([], { dateStyle: 'medium' })}` : id;
}
