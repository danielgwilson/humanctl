// Time and date labels for the feed.

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A clock time, as the page writes one: 9:00 AM. */
export const clock = (d: Date): string => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Now" under a minute, a clock time today, "Yesterday", a weekday within 6 days, then "Nov 3" (with the year when not this year). */
export function when(iso: string, now: Date = new Date()): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  if (Math.abs(now.getTime() - t.getTime()) < 60_000) return 'Now';
  const days = Math.round((startOfDay(now) - startOfDay(t)) / 86_400_000);
  if (days <= 0) return t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  if (days < 7) return DAYS[t.getDay()] ?? '';
  return `${MONTHS[t.getMonth()]} ${t.getDate()}${t.getFullYear() === now.getFullYear() ? '' : `, ${t.getFullYear()}`}`;
}

/** The large title: the weekday and the part of the day ("Sunday evening"). */
export function dayTitle(now: Date = new Date()): string {
  const h = now.getHours();
  const part = h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night';
  return `${DAYS[now.getDay()]} ${part}`;
}

/** "Dec 2". */
export const shortDate = (now: Date = new Date()): string => `${MONTHS[now.getMonth()]} ${now.getDate()}`;

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
