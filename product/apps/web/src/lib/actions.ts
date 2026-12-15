// The post menu and Tapback picker are shared across screens (screens/actions.tsx). Save, Pin and Snooze
// update immediately and offer Undo while the server confirms the change. The menu also handles copying
// and read state.

import { useSyncExternalStore } from 'react';

import { track } from './analytics';
import { archivePost, archivedNow, readNow, refreshAfterWrite, setRead } from './archive';
import { api, type MarkName, type PostView, type ReactionView } from './api';
import { markGlide } from './glide';
import { optimistic } from './optimistic';
import { currentOf, type PostChange, type UpdatePost } from './current-post';
import { agentName, fileUrl, WOKE_SHOWN_MS } from './posts';
import { DAYS, MONTHS, clock } from './time';
import { showToast } from './toast';

// ---- what is open: the post menu or the Tapback picker, for one post ----

export interface Panel { kind: 'menu' | 'tapback'; key: string; anchor: HTMLElement; byKey: boolean; view: 'main' | 'snooze' }
let panel: Panel | null = null;
const listeners = new Set<() => void>();
const set = (next: Panel | null): void => {
  panel = next;
  for (const l of listeners) l();
};
export const usePanel = (): Panel | null => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => panel, () => null);
export const openMenu = (p: PostView, anchor: HTMLElement, byKey = false, view: Panel['view'] = 'main'): void => set({ kind: 'menu', key: p.key, anchor, byKey, view });
export const openTapback = (p: PostView, anchor: HTMLElement): void => {
  if (panel?.kind === 'tapback' && panel.key === p.key) { set(null); return; }
  set({ kind: 'tapback', key: p.key, anchor, byKey: false, view: 'main' });
};
export const closePanel = (): void => set(null);

// ---- times ----

/** A wake time as the menu and the toast say it: a clock today, "tomorrow 9:00 AM", "Mon 9:00 AM", a date (untilLabel). */
export function untilLabel(ts: string | number, now = new Date()): string {
  const d = new Date(ts);
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const n = Math.floor((d.getTime() - day0) / 86_400_000);
  if (n <= 0) return clock(d);
  if (n === 1) return `tomorrow ${clock(d)}`;
  if (n < 7) return `${DAYS[d.getDay()]!.slice(0, 3)} ${clock(d)}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${clock(d)}`;
}

/** Snooze's times (snoozeChoices): in an hour, this morning before 8, this evening before 5, tomorrow, next week. */
export function snoozeChoices(now = new Date()): Array<{ label: string; until: string; hint: string }> {
  const at = (d: number, h: number): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, 0, 0, 0);
  const out: Array<{ label: string; t: Date }> = [{ label: 'In 1 hour', t: new Date(now.getTime() + 3_600_000) }];
  if (now.getHours() < 8) out.push({ label: 'This morning', t: at(0, 9) });
  if (now.getHours() < 17) out.push({ label: 'This evening', t: at(0, 18) });
  out.push({ label: 'Tomorrow', t: at(1, 9) });
  let toMon = (8 - now.getDay()) % 7 || 7;
  if (toMon === 1) toMon = 8;
  out.push({ label: 'Next week', t: at(toMon, 9) });
  return out.map((c) => ({
    label: c.label,
    until: c.t.toISOString(),
    hint: c.label === 'Next week' ? `${DAYS[c.t.getDay()]!.slice(0, 3)}, ${MONTHS[c.t.getMonth()]} ${c.t.getDate()}` : clock(c.t),
  }));
}

/** A snooze whose time has passed reads as woken (marksOf): back at the top, tagged "Back from snooze". */
export const snoozing = (p: PostView, now = Date.now()): boolean => Boolean(p.snoozedUntil && Date.parse(p.snoozedUntil) > now);
export const woke = (p: PostView, now = Date.now()): string | null => (p.snoozedUntil && Date.parse(p.snoozedUntil) <= now && now - Date.parse(p.snoozedUntil) < WOKE_SHOWN_MS ? p.snoozedUntil : null);

// ---- marks ----

const FIELD: Record<MarkName, 'savedAt' | 'pinnedAt' | 'snoozedUntil'> = { saved: 'savedAt', pinned: 'pinnedAt', snoozed: 'snoozedUntil' };

// A live read can land between a tap and its receipt, including in a React
// update that has not drawn yet. Change only the action's part of each copy.
function drawAction(p: PostView, update: UpdatePost, patch: PostChange): void {
  const change = (x: PostView) => x.key === p.key && x.createdAt === p.createdAt ? patch(x) : x;
  update(change(currentOf(p)), change);
}

// Undo can arrive before Save returns. If both fail, roll back to the last
// confirmed value, never to a pending tap. Other marks keep their own state.
const marks = new Map<string, { last: number; saved: string | null; uncertain: boolean }>();
const reactions = new Map<string, { saved: ReactionView[]; uncertain: boolean }>();

function reconcile(): void {
  showToast("Couldn't confirm the change. Checking the Feed.", 3000);
  refreshAfterWrite();
}

/**
 * One mark, shown at once and confirmed by the server (setMark): the post changes in place, the toast says what
 * happened with Undo, and a refused write puts it back and says why.
 */
export async function setMark(p: PostView, mark: MarkName, on: boolean, onUpdate: UpdatePost, opts: { until?: string; quiet?: boolean; byKey?: boolean } = {}): Promise<boolean> {
  const field = FIELD[mark];
  const was = p[field] ?? null;
  const next = on ? (opts.until ?? new Date().toISOString()) : null;
  const key = JSON.stringify([p.key, p.createdAt, field]);
  const group = marks.get(key) ?? { last: 0, saved: was, uncertain: false };
  marks.set(key, group);
  const mine = ++group.last;
  // Tapping a mark animates the rows it moves. A keyboard action moves them immediately.
  if (!opts.byKey) markGlide();
  drawAction(p, onUpdate, (x) => ({ ...x, [field]: next }));
  track('mark_set', { mark, on, item_type: p.kind, by_key: Boolean(opts.byKey) });
  if (!opts.quiet) {
    const undo = (): void => { void setMark({ ...p, [field]: next }, mark, !on, onUpdate, { ...(on ? {} : was ? { until: was } : {}), quiet: true }); };
    const words = mark === 'saved' ? (on ? 'Saved' : 'Removed from Saved')
      : mark === 'pinned' ? (on ? 'Pinned to the top' : 'Unpinned')
        : on && opts.until ? `Snoozed until ${untilLabel(opts.until)}` : 'Unsnoozed';
    showToast(words, 2600, { label: 'Undo', onPress: undo });
  }
  // Serialize writes per post so even a quick Undo reaches the server after the original change.
  // Only the latest write to each field may update the display.
  const { r } = await optimistic(`mark:${p.key}`, () => api.mark(p, mark, on, on ? opts.until : undefined));
  const value = r.ok ? r.data?.marks?.[field] : undefined;
  const confirmed = value === null || typeof value === 'string';
  if (confirmed) { group.saved = value; group.uncertain = false; }
  else if (r.ok || r.status === 0) group.uncertain = true;
  if (mine !== group.last) return confirmed;
  marks.delete(key);
  // A read on this tab can already contain a newer change made elsewhere.
  const current = currentOf(p)[field] ?? null;
  drawAction(p, onUpdate, (x) => (x[field] ?? null) !== next ? x : { ...x, [field]: group.saved });
  if (group.uncertain) reconcile();
  else if (!r.ok) {
    showToast(r.signedOut ? 'Signed out, reload the page to sign in' : `Not saved: ${r.error}`, 2600);
  } else if (current !== next && current !== value) refreshAfterWrite();
  return confirmed;
}

// ---- reactions ----

/** Show a reaction change immediately and confirm it with the server. */
export async function react(shown: PostView, emoji: string, onUpdate: UpdatePost): Promise<void> {
  // From the post as the page holds it, so a burst of taps builds on the one before.
  const p = currentOf(shown);
  const list = p.reactions ?? [];
  const had = list.find((r) => r.emoji === emoji);
  const on = !had?.mine;
  const next: ReactionView[] = on
    ? had ? list.map((r) => (r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r)) : [...list, { emoji, count: 1, mine: true }]
    : list.flatMap((r) => (r.emoji !== emoji ? [r] : r.count > 1 ? [{ ...r, count: r.count - 1, mine: false }] : []));
  const key = JSON.stringify([p.key, p.createdAt]);
  const group = reactions.get(key) ?? { saved: list, uncertain: false };
  reactions.set(key, group);
  drawAction(p, onUpdate, (x) => ({ ...x, reactions: next }));
  track('reaction_set', { emoji, on, item_type: p.kind });
  // One reaction write at a time per post; only the last one's answer is drawn, and it carries the whole list.
  const { r, last } = await optimistic(`react:${key}`, () => api.react(p, emoji, on));
  if (r.ok && Array.isArray(r.data?.reactions)) { group.saved = r.data.reactions; group.uncertain = false; }
  else if (r.ok || r.status === 0) group.uncertain = true;
  if (!last) return;
  reactions.delete(key);
  const current = currentOf(p).reactions;
  drawAction(p, onUpdate, (x) => x.reactions !== next ? x : { ...x, reactions: group.saved });
  if (group.uncertain) reconcile();
  else if (!r.ok) {
    showToast(`Reaction not saved: ${r.error}`, 3000);
  } else if (current !== next) refreshAfterWrite();
}

// ---- copy ----

const abs = (u: string): string => {
  try {
    return new URL(u, window.location.origin).href;
  } catch {
    return u;
  }
};
const when = (ts: string): string => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Format a post as Markdown with its humanctl ID. */
export function mdOf(p: PostView, title: string, text: string): string {
  const L: string[] = [];
  const project = p.origin.project && p.origin.project !== 'fleet' ? p.origin.project : '';
  L.push(`# ${title}`, '');
  L.push(`${[agentName(p), project ? `in ${project}` : '', `on ${p.host}`].filter(Boolean).join(' ')}, ${when(p.createdAt)}`);
  L.push(`humanctl ${p.kind} id: \`${p.id}\` (workspace ${p.workspace} on ${p.host})`);
  L.push(abs(`/i/${[p.host, p.workspace, p.id].map(encodeURIComponent).join('/')}`));
  if (text) L.push('', text);
  const facts: string[] = [];
  for (const b of p.blocks) {
    const v = b as Record<string, unknown>;
    if (b.type === 'check') facts.push(`Check: ${String(v.what)}: ${String(v.result)}`);
    else if (b.type === 'progress') facts.push(`Progress: ${String(v.done)} of ${String(v.total)}${v.label ? ` (${String(v.label)})` : ''}`);
    else if (b.type === 'stats' && Array.isArray(v.items)) facts.push(`Figures: ${v.items.map((it: unknown) => (Array.isArray(it) ? `${String(it[0])} ${String(it[1])}` : `${String((it as Record<string, unknown>).value)} ${String((it as Record<string, unknown>).label)}`)).join(', ')}`);
    else if (b.type === 'chart' && Array.isArray(v.values)) {
      const labels = Array.isArray(v.labels) ? v.labels : [];
      facts.push(`${String(v.unit || 'Chart')}: ${v.values.map((x: unknown, i: number) => `${labels[i] ? `${String(labels[i])} ` : ''}${String(x)}`).join(', ')}`);
    } else if (b.type === 'link') facts.push(`Link: [${String(v.label || v.url)}](${String(v.url)})`);
    else if (b.type === 'board') facts.push(`Board: ${abs(`/taste/${encodeURIComponent(String(v.boardId))}`)}`);
    else if (b.type === 'choices' && Array.isArray(v.options)) {
      facts.push(`Options: ${v.options.map((o: unknown) => { const x = o as Record<string, unknown>; return `${String(x.label)}${v.recommended === x.id ? ' (recommended)' : ''}`; }).join(' / ')}`);
      const a = p.answer;
      if (a) { const o = a.choiceId ? (v.options as Array<Record<string, unknown>>).find((x) => x.id === a.choiceId)?.label ?? a.choiceId : ''; facts.push(`Answered: ${[o, a.note].filter(Boolean).join(', ')}`); }
      else if (p.needsYou) facts.push('Waiting for an answer');
    }
  }
  // The page's own file address: a hidden post's carries ?hidden=1, or the copied link is refused (lib/posts.ts fileUrl).
  for (const m of p.media) facts.push(`Attached: [${m.title ?? m.id}](${abs(fileUrl(p, m.id))})`);
  if (facts.length) L.push('', facts.map((f) => `- ${f}`).join('\n'));
  if (p.replies.length) {
    L.push('', '## Replies', '');
    // Use local time and put a voice reply's duration before its transcript.
    const at = (iso: string): string => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    const clockOf = (sec: number): string => { const n = Math.max(0, Math.floor(sec)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
    for (const x of p.replies) L.push(`**${x.from === 'human' ? 'You' : x.name || agentName(p)}** (${at(x.at)}): ${x.voice ? `[voice note ${clockOf(x.voice.seconds)}] ` : ''}${x.text}`, '');
  }
  return `${L.join('\n').trim()}\n`;
}

/**
 * Give the clipboard a promise during the tap so Safari retains permission.
 * Fall back to writeText, then a selected field and execCommand.
 */
async function copyText(make: () => string): Promise<boolean> {
  try {
    if (typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': Promise.resolve(new Blob([make()], { type: 'text/plain' })) })]);
      return true;
    }
  } catch {
    // Falls through to writeText.
  }
  try {
    await navigator.clipboard.writeText(make());
    return true;
  } catch {
    // Falls through to a selected field and execCommand, for a browser with no clipboard API here.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = make();
    ta.setAttribute('readonly', '');
    ta.className = 'sr-only';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function copyPost(p: PostView, what: 'md' | 'id', title: string, text: string): Promise<void> {
  const ok = await copyText(() => (what === 'id' ? p.id : mdOf(p, title, text)));
  track('post_copied', { what, item_type: p.kind, ok });
  showToast(ok ? (what === 'id' ? 'Copied the post id' : 'Copied as markdown') : 'Could not copy', 2600);
}

// Keyboard shortcuts for a focused or open post

/**
 * Runs the key's action on the post, anchoring a menu or the picker to the post's own buttons under `root` (its
 * row, or the open post). Returns true when the key was one of them.
 */
export function oneKey(key: string, p: PostView, onUpdate: (p: PostView) => void, root: Element | null, title: string, text: string): boolean {
  const k = key.toLowerCase();
  const button = (label: string): HTMLElement | null => root?.querySelector<HTMLElement>(`button[aria-label="${label}"]`) ?? null;
  if (k === 'b') void setMark(p, 'saved', !p.savedAt, onUpdate, { byKey: true });
  else if (k === 'p') void setMark(p, 'pinned', !p.pinnedAt, onUpdate, { byKey: true });
  else if (k === 'z') {
    if (snoozing(p)) void setMark(p, 'snoozed', false, onUpdate, { byKey: true });
    else {
      const a = button('More actions');
      if (!a) return false;
      openMenu(p, a, true, 'snooze');
    }
  } else if (k === 'c') void copyPost(p, 'md', title, text);
  // As in Gmail, E toggles archive and U toggles read status.
  else if (k === 'e') void archivePost(p, !archivedNow(p), onUpdate, { via: 'key', byKey: true });
  else if (k === 'u') void setRead(p, !readNow(p), 'toggle', onUpdate, 'key');
  else if (k === 'r') {
    const a = button('React');
    if (!a) return false;
    openTapback(p, a);
  } else return false;
  return true;
}

/** One reply's words to the clipboard, through the same copy path as Copy as markdown. */
export async function copyReply(text: string): Promise<void> {
  const ok = await copyText(() => text);
  track('reply_copied', { ok });
  showToast(ok ? 'Copied the reply' : 'Could not copy', 2600);
}
