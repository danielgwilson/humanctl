// The feed, tab bar and command palette share search terms and scope (All, Needs you, Saved, Pinned).
// Project, machine and agent filters live in lib/narrow.ts. Search only loaded posts, so hidden posts
// omitted by the server cannot surface in results. On phones the tab bar collapses during search.

import { useEffect, useState, useSyncExternalStore } from 'react';
import { focusSearchField } from '@humanctl/ui/ios/search-bar';
import { breakpoints } from '@humanctl/ui/tokens/values';

import { track } from './analytics';
import { api, type BoardHit, type PostView } from './api';
import { agentName, feedPostOf, machineLabel } from './posts';

export type Scope = 'all' | 'needs' | 'saved' | 'pinned' | 'archived';
export interface SearchState {
  /** The field is open (on a phone the button has widened into it). */
  open: boolean;
  q: string;
  scope: Scope;
}

let state: SearchState = { open: false, q: '', scope: 'all' };
const listeners = new Set<() => void>();
const set = (next: Partial<SearchState>): void => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};

export const searchState = (): SearchState => state;
export function useSearch(): SearchState {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state, () => state);
}

let field: HTMLInputElement | null = null;
/** The feed's search field registers here, so "/" and the palette can put the cursor in it. */
export const searchField = (el: HTMLInputElement | null): void => { field = el; };

/** Search is active with an open field, a query, or a Saved or Pinned filter. */
export const searchOn = (s: SearchState = state): boolean => s.open || Boolean(s.q) || s.scope === 'saved' || s.scope === 'pinned';

/** Open and focus the search field, optionally changing the scope. */
export function openSearch(scope?: Scope): void {
  set({ open: true, ...(scope ? { scope } : {}) });
  // From Taste the feed, and its field, mount on the next frame.
  if (field) focusSearchField(field);
  else requestAnimationFrame(() => focusSearchField(field));
  track('search_opened', { scope: scope ?? state.scope });
}

/** The field opened without the cursor being moved there by the page: a tap on the field, or the phone's button. */
export function searchOpened(): void {
  if (state.open) return;
  set({ open: true });
  track('search_opened', { scope: state.scope });
}

/** Clear the query, reset the scope to All and restore the tab bar. */
export function endSearch(): void {
  const had = Boolean(state.q) || state.scope !== 'all';
  set({ open: false, q: '', scope: 'all' });
  field?.blur();
  if (had) window.scrollTo(0, 0);
}

export function setQuery(q: string): void {
  set({ q, open: true });
  window.scrollTo(0, 0);
}

/** Saved and Pinned also open the bar so the round tab button can end the search. */
export function setScope(scope: Scope): void {
  set({ scope, ...(scope === 'saved' || scope === 'pinned' ? { open: true } : {}) });
}

/** On wide screens, close an empty search on blur if the scope is All. */
export function searchBlurred(): void {
  if (window.innerWidth >= breakpoints.wide && state.open && !state.q && state.scope === 'all') set({ open: false });
}

export const searchTerms = (q: string): string[] => q.toLowerCase().split(/\s+/).filter(Boolean);

// Taste has its own search terms so each tab keeps an independent query. Both searches collapse
// the phone tab bar while open.
export interface TasteSearchState { open: boolean; q: string }
let taste: TasteSearchState = { open: false, q: '' };
const tasteListeners = new Set<() => void>();
const setTaste = (next: Partial<TasteSearchState>): void => {
  taste = { ...taste, ...next };
  for (const l of tasteListeners) l();
};
export function useTasteSearch(): TasteSearchState {
  return useSyncExternalStore((cb) => { tasteListeners.add(cb); return () => tasteListeners.delete(cb); }, () => taste, () => taste);
}
let tasteField: HTMLInputElement | null = null;
export const tasteSearchField = (el: HTMLInputElement | null): void => { tasteField = el; };
export function tasteSearchOpened(): void {
  if (taste.open) return;
  setTaste({ open: true });
  track('search_opened', { scope: 'all', tab: 'taste' });
}
export function setTasteQuery(q: string): void {
  setTaste({ q, open: true });
  window.scrollTo(0, 0);
}
export function endTasteSearch(): void {
  const had = Boolean(taste.q);
  setTaste({ open: false, q: '' });
  tasteField?.blur();
  if (had) window.scrollTo(0, 0);
}
export function tasteSearchBlurred(): void {
  if (window.innerWidth >= breakpoints.wide && taste.open && !taste.q) setTaste({ open: false });
}
/** Match every word against the board title, project or tags, ignoring a leading #. */
export const boardMatches = (b: { title: string; project: string | null; tags?: string[] | undefined }, terms: string[]): boolean => {
  const hay = `${b.title} ${b.project ?? ''} ${(b.tags ?? []).join(' ')}`.toLowerCase();
  terms = terms.map((t) => t.replace(/^#+/, '') || t);
  return terms.every((t) => hay.includes(t));
};

/**
 * Request matching cards and notes shortly after typing stops. Ignore stale responses.
 * An empty query or failed request yields no results.
 */
export function useBoardHits(q: string, hidden: boolean): BoardHit[] {
  const [got, setGot] = useState<{ q: string; hidden: boolean; hits: BoardHit[] } | null>(null);
  const words = q.trim();
  useEffect(() => {
    if (!words) return undefined;
    let live = true;
    const t = window.setTimeout(() => {
      void api.searchBoards(words, hidden).then((r) => { if (live && r.ok) setGot({ q: words, hidden, hits: r.data.hits }); });
    }, 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [words, hidden]);
  return words && got && got.q === words && got.hidden === hidden ? got.hits : [];
}

// Use the Mac model inferred from the host name when possible, otherwise the host name.
const MACS: Array<[RegExp, string]> = [[/macbook-?pro/, 'MacBook Pro'], [/macbook-?air/, 'MacBook Air'], [/macbook/, 'MacBook'], [/mac-?mini/, 'Mac mini'], [/mac-?studio/, 'Mac Studio'], [/imac/, 'iMac'], [/mac-?pro/, 'Mac Pro']];
const model = (host: string): string => MACS.find(([re]) => re.test(host.toLowerCase()))?.[1] ?? '';

/** A machine as the palette and the narrowing name it: its label, its host and its model (machineOf). */
export function machineOf(p: PostView): { label: string; host: string; full: string; kind: 'laptop' | 'cloud' } | null {
  if (p.host === 'hub' || p.host === 'github' || p.origin.harness === 'github') return null;
  const m = model(p.host);
  return { label: p.machine?.name || machineLabel(p.host), host: p.host, full: m || p.host, kind: m ? 'laptop' : 'cloud' };
}

const texts = new WeakMap<PostView, string>();
/**
 * The words a post is searched by, lower case (hayOf): its title, its text, the agent, the project, the machine's
 * label, host and model, the item type, and the last reply's text.
 */
export function searchText(p: PostView): string {
  const hit = texts.get(p);
  if (hit !== undefined) return hit;
  const fp = feedPostOf(p);
  const words = fp.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : []));
  const m = machineOf(p);
  const text = [fp.title, ...words, agentName(p), fp.author.project?.name ?? '', m ? `${m.label} ${m.host} ${m.full}` : '', p.kind, p.replies.at(-1)?.text ?? '']
    .join(' ').toLowerCase();
  texts.set(p, text);
  return text;
}

export const matchesTerms = (p: PostView, terms: string[]): boolean => {
  if (!terms.length) return true;
  const hay = searchText(p);
  return terms.every((t) => hay.includes(t));
};
