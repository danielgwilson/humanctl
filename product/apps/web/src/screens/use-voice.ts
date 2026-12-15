import { profileHeaders } from '@humanctl/board/storage';
// Voice actions belong to a visible visit. Unsent audio stays in this tab and can only return on its original post.
import { createElement, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ReplyFieldRecorder } from '@humanctl/ui/blocks/reply-field';
import { VoiceNote } from '@humanctl/ui/blocks/voice-note';
import { VoiceRecorder } from '@humanctl/ui/blocks/voice-recorder';

import { PERSON_META } from '@humanctl/api/hidden-filter';
import { keepsNativeMenu } from '@humanctl/ui/primitives/context-menu';
import { Notice } from '@humanctl/ui/ios/notice';
import { hiddenOn } from '../lib/hidden';
import { onRouteChange, parse } from '../lib/route';
import { showToast } from '../lib/toast';
import { track } from '../lib/analytics';
import { api, checkAccount, postPath, refusedAccess, type PostView } from '../lib/api';
import { unlockToken } from '../lib/unlock';
import { browserEnv, canRecord, VoiceRecorderControl, type RecorderHooks } from '../lib/voice';
import { clipUrl, seekVoice, setPlayerHooks, stopVoice, toggleVoice, useVoicePlayer } from '../lib/voice-player';

export interface VoiceClip { id: string; seconds: number; peaks: string }

/** A verified Hidden post needs its existing visibility flag on Send. */
export function voiceUrl(p: Pick<PostView, 'host' | 'workspace' | 'id' | 'kind'>, hidden: boolean): string {
  const q = [...(p.kind !== 'post' ? [`kind=${p.kind}`] : []), ...(hidden ? ['hidden=1'] : [])].join('&');
  return `${postPath(p)}/voice${q ? `?${q}` : ''}`;
}

interface VoiceResponse {
  ok?: boolean; error?: string; text?: string; transcribed?: boolean;
  reply?: { replyId?: string; voice?: { id?: string } }; voice?: { id?: string };
}
type Outcome = 'sent' | 'empty' | 'uncertain';

/** An interrupted or malformed receipt is never permission to discard or retry a recording. */
export function voiceOutcome(status: number, json: VoiceResponse | null): Outcome {
  if (status === 422 && json?.ok === false && json.error === 'nothing was recorded') return 'empty';
  if (status === 200 && json?.ok === true && typeof json.reply?.replyId === 'string' && json.reply.replyId &&
      typeof json.voice?.id === 'string' && json.voice.id && json.reply.voice?.id === json.voice.id) return 'sent';
  return 'uncertain';
}

/** POSTs the recording; the status and the server's answer, or null offline. */
async function sendVoice(p: PostView, blob: Blob, seconds: number, hidden: boolean): Promise<{ status: number; json: VoiceResponse | null } | null> {
  try {
    const account = checkAccount();
    const path = voiceUrl(p, hidden);
    const res = await fetch(path, {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'manual', body: blob,
      // Include the Hidden unlock token for replies on visible hidden posts, as in lib/api.ts.
      headers: { ...profileHeaders(), 'x-humanctl-client': 'page', 'content-type': blob.type || 'audio/webm', 'x-voice-seconds': seconds.toFixed(1), ...(hidden && unlockToken() ? { 'x-humanctl-unlock': unlockToken() } : {}) },
    });
    const status = res.type === 'opaqueredirect' ? 401 : res.status;
    const json = (await res.json().catch(() => null)) as VoiceResponse | null;
    if (!res.ok) refusedAccess(path, status, json, account.refuse);
    return { status, json };
  } catch {
    return null;
  }
}

export interface UseVoice {
  /** Omit recording controls from ReplyField if the browser cannot record. */
  recorder: ReplyFieldRecorder | undefined;
  /** A reply's VoiceNote, when it is a voice reply. */
  noteFor: (reply: { replyId: string; text: string; voice?: VoiceClip | null }) => ReactNode | undefined;
  notice?: ReactNode;
}

const identity = (p: PostView): string => JSON.stringify([p.key, p.kind, p.host, p.workspace, p.id, p.createdAt, p.agent, p.origin]);
const target = (p: PostView, live = false): string => JSON.stringify([
  identity(p), !!p.hidden, p.title, p.summary, p.body, p.details, p.status, p.media, p.closed, p.answer, p.supersededAt, p.needsYou,
  live ? p.blocks.filter((b) => b.type !== 'check' && b.type !== 'progress') : p.blocks,
]);

function person(): string | undefined {
  const markers = document.querySelectorAll<HTMLMetaElement>(`meta[name="${PERSON_META}"]`);
  const id = markers.length === 1 ? markers[0]!.content : '';
  return /^u_[a-f0-9]{20}$/.test(id) ? id : undefined;
}

// A visit owns the gestures and checks. A submitted note and its result belong to the draft.
interface Visit {
  post: PostView;
  busy: boolean;
  typing: boolean;
  active: boolean;
  pointer?: number;
  deciding?: boolean;
  checking: Map<Promise<PostView | undefined>, () => void>;
  confirm: () => Promise<boolean>;
  send: RecorderHooks['send'];
}

class Draft {
  visit?: Visit;
  target = '';
  hidden = false;
  phase?: 'checking' | 'sending' | Outcome;
  uncertain = false;
  readonly control = new VoiceRecorderControl(browserEnv(), {
    notify: showToast, track,
    confirm: async () => !!await this.visit?.confirm(),
    send: (...clip) => {
      if (this.visit?.active) this.visit.send(...clip);
      else this.control.keep(...clip);
    },
  });
}

export interface VoiceTab {
  person?: string;
  drafts: Map<string, Draft>;
  epoch: number;
  closing: boolean;
  away: boolean;
  pause: () => void;
  leave?: () => void;
}

// A reset control can remain in the map until the post closes. A pending
// upload, on the other hand, owns audio even after the control has reset.
export function hasUnsentVoice(tab: VoiceTab): boolean {
  for (const { control, phase } of tab.drafts.values()) {
    if (control.active || phase === 'checking' || phase === 'sending') return true;
  }
  return false;
}

export function useVoiceTab(): VoiceTab {
  const [, repaint] = useState(0);
  const [tab] = useState<VoiceTab>(() => ({
    person: person(), drafts: new Map(), epoch: 0, closing: false, away: false,
    pause: () => { tab.leave?.(); repaint(++tab.epoch); },
  }));
  useLayoutEffect(() => {
    const { pause } = tab;
    const events = new AbortController();
    const { signal } = events;
    const route = onRouteChange(() => { tab.closing = false; pause(); });
    window.addEventListener('pagehide', () => { tab.away = true; pause(); }, { signal });
    window.addEventListener('pageshow', () => { tab.away = false; pause(); }, { signal });
    window.addEventListener('blur', pause, { signal });
    // The native menu guard consumes contextmenu for selected text, fields and links.
    window.addEventListener('pointerdown', (e) => { if ((e.button === 2 || e.ctrlKey) && keepsNativeMenu(e.target)) pause(); }, { signal, capture: true });
    window.addEventListener('keydown', (e) => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) pause(); }, { signal, capture: true });
    document.addEventListener('contextmenu', pause, { signal, capture: true });
    document.addEventListener('visibilitychange', pause, { signal });
    return () => { route(); events.abort(); };
  }, [tab]);
  return tab;
}

export function useVoiceReply(tab: VoiceTab, p: PostView | undefined, busy: boolean, typing: boolean, onSent: (fresh: PostView) => void): UseVoice {
  const player = useVoicePlayer();
  const [blocked, setBlocked] = useState<PostView>();
  const [review, setReview] = useState<{ visit: Visit; same: boolean }>();
  const key = p ? identity(p) : '';
  const draft = useMemo(() => tab.drafts.get(key) ?? new Draft(), [tab, key]);
  const { control } = draft;
  const snap = useSyncExternalStore(control.subscribe, control.snapshot, control.snapshot);
  const visible = (): boolean => !tab.away && !tab.closing && document.visibilityState === 'visible'
    && (!draft.hidden || (!control.active && !draft.phase) || hiddenOn());
  const question = useMemo(() => p && target(p, true), [p]);
  const enabled = visible() && !!p && p !== blocked;
  const visit = useMemo<Visit | undefined>(() => p && enabled ? {
    post: p, busy, typing, active: false, checking: new Map(), confirm: async () => !!await check('exact'), send: deliver,
  } : undefined, [tab.epoch, question, enabled, blocked]);

  function showing(post: PostView | undefined): boolean {
    if (!post || tab.away || tab.closing || document.visibilityState !== 'visible' || (post.hidden && !hiddenOn())) return false;
    const at = parse(window.location.pathname);
    return at.screen === 'feed' && at.post?.host === post.host && at.post.workspace === post.workspace && at.post.id === post.id;
  }

  function here(): boolean {
    return !!visit && draft.visit === visit && visible() && showing(visit.post);
  }

  function leave(): void {
    if (!visit || draft.visit !== visit) return;
    draft.visit = undefined;
    for (const cancel of visit.checking.values()) cancel();
    control.hidden();
    if (!control.active && !draft.phase) tab.drafts.delete(key);
  }

  useEffect(() => { setPlayerHooks({ notify: showToast, track: (e) => track(e) }); }, []);
  useLayoutEffect(() => {
    if (!p) return;
    if (visit) draft.visit = visit;
    // Existing replies can still play if the microphone check failed.
    // Give playback the lifetime of the visible post, even without a visit.
    const end = (): void => { stopVoice(); leave(); };
    tab.leave = end;
    return () => { end(); tab.leave = undefined; };
  }, [visit, key, p?.hidden]);
  useLayoutEffect(() => {
    if (!visit || !p) return;
    Object.assign(visit, { post: p, busy, typing });
    if (typing && visit.active) {
      visit.active = false;
      control.hidden();
      if (draft.phase === 'checking') showToast('Send canceled. Your voice note is still here.');
    }
  });

  // A refusal retires the entire visit, including earlier Delete and Send checks.
  // An action waits for overlapping checks. Separate reads cannot bind the legacy write.
  async function check(mode: 'item' | 'live' | 'exact'): Promise<PostView | undefined> {
    if (!visit || !here()) return;
    const post = visit.post;
    const expected = mode === 'live' ? target(post, true) : draft.target;
    const read = async (): Promise<PostView | undefined> => {
      if (!tab.person || person() !== tab.person) return;
      const r = await api.post(post);
      if (!here() || !r.ok || !Array.isArray(r.data?.blocks) || !Array.isArray(r.data.replies) || identity(r.data) !== key ||
          !!r.data.hidden !== !!post.hidden || (mode !== 'item' && target(r.data, mode === 'live') !== expected)) return;
      const me = await api.me();
      if (me.ok && me.data?.kind === 'user' && me.data.userId === tab.person && person() === tab.person) return r.data;
    };
    let cancel!: () => void;
    const canceled = new Promise<undefined>((done) => { cancel = () => done(undefined); });
    const timer = window.setTimeout(cancel, 10000);
    const task = Promise.race([read().catch(() => undefined), canceled]);
    visit.checking.set(task, cancel);
    const result = await task;
    window.clearTimeout(timer);
    visit.checking.delete(task);
    if (here() && (!result || (mode === 'exact' && target(visit.post) !== expected))) { leave(); setBlocked(post); }
    while (here() && visit.checking.size) await Promise.all(visit.checking.keys());
    return here() ? result : undefined;
  }

  const phase = draft.phase;
  const recovering = !!visit && !visit.active && (control.active || (!!phase && phase !== 'checking'));
  const outcome = phase === 'checking' || phase === 'sending' ? undefined : phase;
  useLayoutEffect(() => {
    if (!visit || (!control.active && !phase)) return;
    const mode = recovering || outcome || phase === 'sending' ? 'item' : snap.state === 'kept' ? 'exact' : 'live';
    const before = outcome && JSON.stringify(visit.post);
    void check(mode).then((item) => {
      if (!item || !here() || draft.phase !== phase) return;
      const same = target(visit.post) === draft.target && target(item) === draft.target;
      if (!outcome) {
        if (recovering && visit.post === p) setReview({ visit, same });
        return;
      }
      // Only a verified, current visit consumes the receipt. Leaving during this read keeps it for the next one.
      draft.phase = undefined;
      draft.uncertain = outcome === 'uncertain';
      if (outcome === 'empty') { control.reset(); showToast('Recording too short or quiet to send', 3500); return; }
      if (outcome === 'sent') control.reset();
      else {
        if (!same || document.activeElement instanceof HTMLTextAreaElement) visit.active = false;
        setReview({ visit, same });
      }
      // A failed request may still have appended a reply. Never replace a newer thread with an older read.
      const last = visit.post.replies.at(-1);
      const previous = last ? item.replies.findIndex((reply) => reply.replyId === last.replyId) : -1;
      // A full thread drops its oldest reply when the new one arrives.
      if (before === JSON.stringify(visit.post) && target(visit.post) === draft.target &&
          (!last || previous !== -1) && (outcome === 'sent' || previous < item.replies.length - 1)) onSent(item);
    });
  }, [visit, p, recovering, outcome]);

  async function deliver(blob: Blob, seconds: number, peaks: string, interrupted: boolean): Promise<void> {
    draft.phase = 'checking';
    const item = await check('exact');
    const current = (): boolean => !!visit?.active && here() && !visit.busy && !visit.typing && !visit.checking.size;
    if (item && current() && visit && target(visit.post) === draft.target) {
      draft.phase = 'sending';
      control.reset();
      const r = await sendVoice(item, blob, seconds, !!item.hidden);
      draft.phase = voiceOutcome(r?.status ?? 0, r?.json ?? null);
      if (draft.phase === 'sent') {
        control.reset();
        track('voice_sent', { item_type: item.kind, seconds: Math.round(seconds), transcribed: !!r?.json?.transcribed, chars: (r?.json?.text ?? '').length });
      } else control.keep(blob, seconds, peaks, interrupted);
      return;
    } else if (visit) visit.active = false;
    draft.phase = undefined;
    control.keep(blob, seconds, peaks, interrupted);
  }

  const recover = async (action: 'resume' | 'delete' | 'finish'): Promise<void> => {
    if (!visit || !here() || control.snapshot() !== snap || draft.phase || visit.deciding) return;
    visit.deciding = true;
    const item = await check(action === 'resume' || (action === 'delete' && visit.active) ? 'exact' : 'item');
    visit.deciding = false;
    if (!item || !here() || visit.checking.size || control.snapshot() !== snap) return;
    if (action === 'finish') { control.finishWaiting(snap); return; }
    if (action === 'delete') { control.drop(); return; }
    if (visit.busy || visit.typing || document.activeElement instanceof HTMLTextAreaElement) {
      showToast('Finish your text reply before resuming the recording');
      return;
    }
    visit.active = true;
    setReview(undefined);
  };

  const removing = (): void => {
    if (!visit?.active || !here() || draft.phase) return;
    if (person() !== tab.person) { leave(); setBlocked(visit.post); return; }
    if (snap.state === 'kept') void recover('delete');
    else control.drop();
  };
  const send = (): void => {
    if (!visit?.active || !here() || draft.phase || visit.busy || visit.typing || visit.deciding || control.finalizing) return;
    if (snap.state === 'lock') draft.target = target(visit.post);
    control.sendNow();
  };
  const claim = (): boolean => {
    if (!visit || !here() || visit.busy || visit.typing || draft.phase || control.active) return false;
    stopVoice();
    tab.drafts.set(key, draft);
    draft.uncertain = false;
    draft.hidden = !!visit.post.hidden;
    draft.target = target(visit.post);
    visit.active = true;
    return true;
  };
  const lift = (e: PointerEvent<HTMLButtonElement>, lost: boolean): void => {
    if (!visit || !here() || visit.pointer !== e.pointerId) return;
    visit.pointer = undefined;
    draft.target = target(visit.post);
    if (lost || visit.busy) control.hidden();
    else control.up(false);
  };
  const cancelStart = (): boolean => {
    if (snap.state !== 'arm' || !here() || !visit?.active || visit.pointer !== undefined) return false;
    tab.pause();
    return true;
  };
  const mic = {
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button || !e.isPrimary || !visit) return;
      if (cancelStart()) { e.preventDefault(); return; }
      if (!claim()) return;
      e.preventDefault();
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { return; }
      visit.pointer = e.pointerId;
      void control.down(e.clientX);
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => { if (visit?.pointer === e.pointerId && here()) control.move(e.clientX); },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => lift(e, false),
    onPointerCancel: (e: PointerEvent<HTMLButtonElement>) => lift(e, true),
    onLostPointerCapture: (e: PointerEvent<HTMLButtonElement>) => lift(e, true),
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        if (!cancelStart() && claim()) void control.press();
      }
    },
  };

  useLayoutEffect(() => {
    if (!visit?.active || (snap.state !== 'lock' && snap.state !== 'hold')) return;
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (!here() || control.finalizing || e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.target !== document.body || document.activeElement !== document.body || window.getSelection()?.isCollapsed === false) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); removing(); }
      if (e.key === 'Enter' && snap.state === 'lock') { e.preventDefault(); e.stopImmediatePropagation(); send(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [visit, snap.state]);

  const ready = recovering && review?.visit === visit;
  const warning = { title: 'Delivery uncertain', text: control.interrupted
    ? 'Recording stopped early. Check the thread before sending again.'
    : 'Check the thread first. Sending again could post a duplicate.' };
  const caution = draft.uncertain ? warning : control.interrupted
    ? { title: 'Recording stopped early', text: 'The end of your note may be missing.' } : undefined;
  const notice = p && visible() && p === blocked ? createElement(Notice, {
    title: 'Voice unavailable', text: 'Could not verify this post.', action: { label: 'Check again', onPress: () => setBlocked(undefined) },
  }) : visit && (visit.active || ready) && draft.phase ? createElement(Notice, {
    title: 'Microphone off', text: draft.phase === 'checking' ? 'Checking before sending.' : 'Sending your voice note.',
  }) : visit && (visit.active || ready) && control.finalizing ? createElement(Notice, {
    key: control.hasAudio ? 'partial' : 'empty', title: 'Microphone off',
    text: !control.waiting ? 'Finishing your recording.' : control.hasAudio
      ? 'Keeping this part discards any audio that arrives later.' : 'No audio yet. Stopping now discards any audio that arrives later.',
    ...(control.waiting && { action: { label: control.hasAudio ? 'Keep available audio' : 'Stop waiting', onPress: () => void recover('finish') } }),
  }) : ready && review && snap.state === 'kept' ? createElement(Notice, review.same ? {
    key: 'resume', ...(caution ?? { title: 'Voice note kept in this tab', text: 'Resume to send or delete it.' }),
    action: { label: 'Resume voice note', onPress: () => void recover('resume') },
  } : {
    key: 'changed', title: 'This post changed', text: draft.uncertain ? 'Delivery uncertain. Check the thread before deleting your copy.' : 'Your recording can’t be sent here.',
    action: { label: 'Delete this recording', onPress: () => void recover('delete') },
  }) : visit?.active && caution && snap.state === 'kept' ? createElement(Notice, caution) : undefined;

  const recorder: ReplyFieldRecorder | undefined = canRecord() && visit && !recovering && !control.finalizing && !draft.phase ? {
    state: snap.state, cancel: snap.cancel, mic, onSend: send,
    strip: createElement(VoiceRecorder, { state: snap.state || 'arm', cancel: snap.cancel, seconds: snap.seconds, levels: snap.levels, onDelete: removing }),
  } : undefined;

  const note = (id: string, v: { seconds: number; peaks: string }, transcript: string): ReactNode => {
    const playable = (): boolean => showing(p) && (!control.active || control.snapshot().state === 'kept');
    const on = player.id === id;
    const src = clipUrl(id, hiddenOn());
    return createElement(VoiceNote, {
      peaks: v.peaks, seconds: v.seconds, transcript,
      playing: on && player.playing,
      progress: on && v.seconds > 0 ? Math.min(1, player.at / v.seconds) : 0,
      at: on ? player.at : 0,
      onToggle: () => { if (playable()) toggleVoice(id, src); },
      onSeek: (f: number) => { if (playable()) seekVoice(id, f, v.seconds, src); },
    });
  };

  return {
    recorder,
    noteFor: (r) => (r.voice ? note(r.voice.id, r.voice, r.text) : undefined),
    notice,
  };
}
