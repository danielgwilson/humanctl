// An open post sits above the feed with its blocks, reactions, replies and a fixed reply field.
// On an ask, send the text as a note with a selected answer or as the answer itself. On other
// posts, send it as a reply.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { AnswerButtons } from '@humanctl/ui/blocks/answer-buttons';
import { answerControl, AnswerStrip, stripChoiceReady } from '@humanctl/ui/blocks/answer-strip';
import { KeepPostTab } from '@humanctl/ui/blocks/post-text';
import { PostCard } from '@humanctl/ui/blocks/post-card';
import { Reactions } from '@humanctl/ui/blocks/reactions';
import { ReplyField } from '@humanctl/ui/blocks/reply-field';
import { ReplyThread } from '@humanctl/ui/blocks/reply-thread';
import { PostDetails } from '@humanctl/ui/blocks/post-details';
import { NavBar } from '@humanctl/ui/ios/nav-bar';
import { Notice } from '@humanctl/ui/ios/notice';
import { IconButton } from '@humanctl/ui/primitives/icon-button';
import { PushScreen } from '@humanctl/ui/ios/push-screen';

import { oneKey, openMenu, openTapback, react, setMark, usePanel } from '../lib/actions';
import { postMenu, replyMenu } from '../lib/menus';
import { ContextMenu } from '@humanctl/ui/primitives/context-menu';
import { track } from '../lib/analytics';
import { api, type PostView } from '../lib/api';
import { currentOf, type UpdatePost } from '../lib/current-post';
import { answerable, barTitle, choicesOf, detailsOf, feedPostOf, picturesAt, withChoicePrompt } from '../lib/posts';
import { narrowFromPost, narrowKey } from '../lib/narrow';
import { growClose, growClosed, growOpen } from '../lib/grow';
import { back, go, openPage, parse, takeTapped } from '../lib/route';
import { when } from '../lib/time';
import { useHidden } from '../lib/hidden';
import { openViewer } from '../lib/viewer';
import { showToast } from '../lib/toast';
import { HiddenEye, HiddenLink, HiddenPostRows } from './hidden';
import { questionOf, useAnswer } from './use-answer';
import { hasUnsentVoice, useVoiceReply, type VoiceTab } from './use-voice';
import { readNow, readOnOpen, readStamped, setRead } from '../lib/archive';

export interface PostScreenProps {
  /** The Feed underneath shares the same link behavior, even between visits to a post. */
  children: (covered: boolean) => ReactNode;
  voice: VoiceTab;
  canRecord: boolean;
  signedOut: boolean;
  post: PostView | undefined;
  /** Requested host, workspace and post id, or an empty string on the Feed. */
  address: string;
  /** The feed has loaded once, so a post missing from it is gone. */
  loaded: boolean;
  onUpdate: UpdatePost;
}

/**
 * Mark a post read after three seconds of uninterrupted visibility. Automatic reads leave requests
 * for attention open. They can still count toward Needs you until an explicit acknowledgement,
 * answer, close or snooze. Mark as unread suspends automatic reads until the post closes.
 */
const READ_AFTER_MS = 3000;
const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);

// Back ends a visit even if the same post opens again before a receipt arrives.
interface Composer { visit: { thread?: string; address?: string }; draft: { text: string; question?: string }; held: string[] }
const emptyComposer = (thread?: string, address = ''): Composer => ({ visit: thread ? { thread, address } : {}, draft: { text: '' }, held: [] });

export function PostScreen({ children, voice: tab, canRecord, signedOut, post, address, loaded, onUpdate }: PostScreenProps): ReactElement {
  const wanted = Boolean(address);
  // The last post shown stays drawn while the screen slides away.
  const last = useRef<PostView | undefined>(undefined);
  if (signedOut) last.current = undefined;
  else if (post) last.current = post;
  // Remove a hidden post as soon as Hidden turns off, without waiting for the slide.
  const hiddenNow = useHidden().on;
  const hiddenLeft = !post && Boolean(last.current?.hidden) && !hiddenNow;
  if (hiddenLeft || (wanted && !post)) last.current = undefined;
  // The close animation has finished. A Hide from Archived can leave before the old post gets its hidden flag.
  if (!wanted && last.current?.archivedAt) last.current = undefined;
  const p = post ?? last.current;
  // Every edit starts a new draft, even if the words end up the same. A late answer
  // can clear only the draft that went with it.
  const [{ visit, draft, held }, setComposer] = useState<Composer>(emptyComposer);
  // A post can gain a new question without changing its URL. Previous words are
  // available for review, but only an edit on this question goes with a choice.
  const question = post && answerable(post) ? questionOf(post) : undefined;
  const changed = !!question && !!draft.text && draft.question !== question;
  const reply = changed ? '' : draft.text;
  const edit = (text: string) => question ? { text, question } : { text };
  const setReply = (text: string): void => setComposer((live) => ({ ...live, draft: edit(text) }));
  const finishAnswer = (saved: boolean): void => {
    if (saved) setComposer((live) => live.draft === draft ? { ...live, draft: { text: '' } } : live);
  };
  const [pending, setPending] = useState<{ visit: Composer['visit']; text: string } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const restore = (): void => {
    const text = held[0];
    if (!text || reply) return;
    setComposer((live) => live.draft !== draft || live.held !== held ? live :
      { visit, draft: edit(text), held: held.slice(1) });
    // Keep the next number in the field, away from the choice shortcuts.
    inputRef.current?.focus();
  };
  // Scroll to the end of the thread after sending a reply.
  const [toEnd, setToEnd] = useState(0);
  const activeVisit = useRef(visit);
  useLayoutEffect(() => { activeVisit.current = visit; }, [visit]);
  // The post marked unread here: the 3 seconds do not read it again until it is closed.
  const [skipAuto, setSkipAuto] = useState<string | null>(null);
  const busy = !!pending;
  const { state: answering, busy: sendingAnswer, choose, say } = useAnswer(onUpdate, true);
  // For a direct link missing from the feed, distinguish a hidden item from a missing one.
  const [lockedRead, setLocked] = useState(false);
  // Show the lock message immediately when Hidden turns off.
  const [wasHidden, setWasHidden] = useState(false);
  useEffect(() => {
    if (post) setWasHidden(Boolean(post.hidden));
    else if (!wanted) setWasHidden(false);
  }, [post, wanted]);
  const locked = lockedRead || (wanted && !post && (wasHidden || hiddenLeft));
  const open = !signedOut && wanted && (Boolean(post) || locked);

  // The copy drawn for the closing animation never owns a recording.
  const panel = usePanel();
  const writing = busy || (!!p && answering(p).kind === 'sending');
  // A direct link can still be loading or offline. Leave the Feed's retry button
  // reachable, and reuse the list during edits to the reply.
  const feed = useMemo(() => children(open), [children, open]);
  const active = wanted && !locked && canRecord && !panel && (!post?.hidden || hiddenNow);
  const voice = useVoiceReply(tab, active ? post : undefined, writing, !!reply.trim(), (fresh) => {
    onUpdate(fresh);
    setToEnd((n) => n + 1);
  });
  // A touch long press can open either menu without a native contextmenu event.
  const menuChanged = (showing: boolean): void => { if (showing) tab.pause(); };

  // Return to the feed if the post is missing after the feed loads.
  useEffect(() => {
    if (signedOut) return;
    if (!address || !loaded || post) { setLocked(false); return undefined; }
    let gone = false;
    const at = parse(window.location.pathname);
    const where = at.screen === 'feed' ? at.post : undefined;
    void (async () => {
      for (const kind of ['post', 'ask', 'note'] as const) {
        if (!where) break;
        const r = await api.item({ ...where, kind });
        if (gone) return;
        if (!r.ok && r.status === 403 && r.data && typeof r.data === 'object' && 'hidden' in r.data) { setLocked(true); return; }
      }
      if (!gone) go({ screen: 'feed' }, 'replace');
    })();
    return () => { gone = true; };
  }, [signedOut, address, loaded, post]);
  // A new post clears the draft and focuses Back unless Reply already focused the input.
  // An item can disappear from both lists before the server tells us it's hidden.
  // Keep the draft off screen only while this same address is still requested.
  const owner = wanted && post ? JSON.stringify([post.key, post.createdAt])
    : wanted && address === visit.address ? visit.thread : undefined;
  useLayoutEffect(() => {
    if (owner !== visit.thread) setComposer(emptyComposer(owner, address));
    else if (changed) setComposer((live) => live.draft === draft
      ? { visit, draft: { text: '' }, held: [draft.text, ...live.held] }
      : live);
  }, [owner, address, visit, changed, draft]);
  useEffect(() => {
    const typingHere = document.activeElement instanceof HTMLTextAreaElement && document.activeElement.closest('[data-slot="push-screen"]');
    if (open && !typingHere) document.querySelector<HTMLElement>('[data-slot="push-screen"] [data-slot="nav-bar"] button')?.focus({ preventScroll: true });
  }, [open, post?.key]);
  // Count links, reloads and history navigation as item_opened with from_link. The feed already
  // counts taps on its rows.
  useEffect(() => {
    if (!open || !post || locked) return;
    if (!takeTapped(post.key)) track('item_opened', { item_type: post.kind, harness: post.origin.harness || 'unknown', needs_you: post.needsYou, from_link: true });
    // Once per post opened.
  }, [open, post?.key]);

  // Tapping a feed row expands it into a post. Back reverses the animation (lib/grow.ts).
  // Run before paint so the first frame is clipped to the row and closing releases retained frames.
  const screen = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (open && p) growOpen(screen.current, p.key);
    else if (!open) growClosed();
  }, [open, p?.key]);
  const close = (): void => {
    tab.closing = true;
    tab.leave?.();
    growClose(screen.current, p?.key, () => back({ screen: 'feed' }));
  };
  const asks = p ? answerable(p) : false;
  const choices = p ? choicesOf(p) : undefined;
  // Back leaves the old question on screen while it shrinks. Its buttons
  // can already be invisible before the route changes. Neither a tap nor
  // a number key should answer the question we just left.
  const pick = (id: string): void => {
    if (!open || !post || tab.closing) return;
    void choose(post, id, reply.trim() || undefined).then(finishAnswer);
  };

  const send = async (): Promise<void> => {
    if (!p) return;
    const text = reply.trim();
    if (!text) return;
    if (asks) {
      finishAnswer(await say(p, text));
      return;
    } else {
      const cleared = { text: '' };
      setPending({ visit, text });
      setComposer((live) => ({ ...live, draft: cleared }));
      setToEnd((n) => n + 1);
      const r = await api.reply(p, text);
      if (r.ok && r.data.reply?.replyId) {
        // A refresh can show this exact reply before Send finishes. The same words can be sent twice.
        const { reply } = r.data;
        const now = currentOf(p);
        const samePost = (x: PostView): boolean => x.createdAt === p.createdAt;
        const saved = (x: PostView): boolean => x.replies.some((row) => row.replyId === reply.replyId);
        if (samePost(now)) {
          // As before, use the current post, including a Hide or unhide that landed during Send.
          const confirmed = saved(now) ? now : { ...now, replies: [...now.replies, reply] };
          // A copy that already has this reply may also have later ones. An older copy needs the
          // question and answer together. The archive marks still cover any newer Hide.
          onUpdate(confirmed, (x) => !samePost(x) || saved(x) ? x : confirmed);
        }
        track('reply_sent', { item_type: p.kind, chars: text.length });
        if (activeVisit.current === visit) setToEnd((n) => n + 1);
      } else {
        // Only the untouched field left by this send can take the words back.
        // Never insert a failed reply in another visit, a new edit or a new question.
        const stillReplying = !answerable(currentOf(p));
        setComposer((live) => {
          if (live.visit !== visit) return live;
          if (stillReplying && live.draft === cleared) return { ...live, draft: { text } };
          return { ...live, held: [...live.held, text] };
        });
        if (r.ok || !r.status || r.status >= 500) showToast('Reply unconfirmed. Check the thread before sending again.');
        else showToast(`Not sent: ${r.error}`);
      }
      setPending(null);
    }
  };
  /** Read or unread by hand (the S key, the menu): unread holds the 3 seconds off until the post is closed. */
  const toggleRead = (): void => {
    if (!p) return;
    const read = readNow(p);
    if (read) setSkipAuto(p.key);
    void setRead(p, !read, 'toggle', onUpdate, 'key');
  };

  // The 3 seconds, for every kind of post. The timer starts again from zero each time the page comes back into view.
  const autoKey = open && p && !locked && !readStamped(p) && skipAuto !== p.key ? p.key : null;
  const fire = useRef<() => void>(() => undefined);
  fire.current = () => {
    if (p && p.key === autoKey && document.visibilityState === 'visible') readOnOpen(p, onUpdate);
  };
  useEffect(() => {
    if (!autoKey) return undefined;
    let timer = 0;
    const arm = (): void => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') timer = window.setTimeout(() => fire.current(), READ_AFTER_MS);
    };
    arm();
    document.addEventListener('visibilitychange', arm);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', arm);
    };
  }, [autoKey]);
  // Closing the post ends the Mark unread hold.
  useEffect(() => {
    if (!open) setSkipAuto(null);
  }, [open]);

  // Outside text fields, digits 1 to 9 answer, S toggles read status and Escape closes the post.
  useEffect(() => {
    if (!open || !p) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      // Disable post shortcuts while Settings is open.
      if (parse(window.location.pathname).screen === 'settings') return;
      if (typing(e.target)) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      const n = Number(e.key);
      const opt = choices && asks && n >= 1 ? choices.options[n - 1] : undefined;
      if (opt) {
        e.preventDefault();
        if (stripChoiceReady(screen.current, n)) pick(opt.id);
        return;
      }
      // Apply B, P, Z, C and R to the open post.
      const lead = fp?.blocks[0]?.type === 'text' ? fp.blocks[0].text : '';
      if (oneKey(e.key, p, onUpdate, screen.current, fp?.title ?? '', lead)) { e.preventDefault(); return; }
      if (e.key === 's' || e.key === 'S') { e.preventDefault(); toggleRead(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Keep this visit in memory during reauthentication, with no post or field in the document.
  if (signedOut) return <>{feed}</>;
  const fp = p ? feedPostOf(p, new Date(), 'open') : undefined;
  const keepTab = reply || held.length || busy || sendingAnswer || hasUnsentVoice(tab) ? tab.pause : undefined;
  const detail = (
    <PushScreen
      ref={screen}
      pressTarget={(target) => {
        // A reply can become an answer, and an option can keep its id but change meaning.
        const hit = answerControl(target);
        if (!hit || !p) return null;
        if (hit.recording) return { control: hit.control, meaning: JSON.stringify([p.key, tab.epoch, voice.recorder?.state, hit.control.matches(':disabled')]) };
        const meaning = asks ? JSON.stringify([p.key, questionOf(p), p.title, p.summary, p.body, p.blocks]) : p.key;
        return { control: hit.control, meaning };
      }}
      slide={false}
      open={open}
      {...(p ? { scrollKey: p.key } : {})}
      toEnd={toEnd}
      bar={
        <NavBar
          title={p && !locked ? barTitle(p) : ''}
          back={{ label: 'Feed', onClick: close }}
          hairline
          // Show Save, the eye when Hidden is on, then the post menu.
          actions={
            p && !locked ? (
              <>
                <IconButton variant="bar" glyph={p.savedAt ? 'bookmarkOn' : 'bookmark'} label={p.savedAt ? 'Saved. Remove from Saved' : 'Save'} pressed={Boolean(p.savedAt)} onClick={() => void setMark(p, 'saved', !p.savedAt, onUpdate)} />
                <HiddenEye bar openHidden={Boolean(p.hidden)} />
                <IconButton variant="bar" glyph="moreRing" label="More actions" menu onClick={(a) => openMenu(p, a)} />
              </>
            ) : (
              <HiddenEye bar openHidden={locked} />
            )
          }
        />
      }
      footer={
        p && fp && !locked ? (
          <AnswerStrip key={p.key} choices={Boolean(choices && asks)}>
            {choices && asks ? (
              <AnswerButtons
                block={choices}
                inStrip
                sending={answering(p).kind === 'sending'}
                onChoose={pick}
              />
            ) : null}
            {held.length && !writing && !voice.recorder?.state ? (
              <Notice
                title={asks ? 'Earlier text kept separate' : 'Earlier reply kept in this tab'}
                text={reply ? 'Send or clear the current text to restore it.' : asks ? 'Restore it only if it applies to this question.' : 'Check the thread before sending again.'}
                {...(!reply ? { action: { label: asks ? 'Restore earlier text' : 'Restore reply', onPress: restore } } : {})}
              />
            ) : null}
            {voice.notice}
            <ReplyField
              inputRef={inputRef}
              value={reply}
              onChange={setReply}
              onSend={() => void send()}
              placeholder={`Reply to ${fp.author.agent}`}
              busy={writing}
              {...(voice.recorder ? { recorder: voice.recorder } : {})}
            />
          </AnswerStrip>
        ) : undefined
      }
    >
      {locked ? <HiddenLink what="post" /> : null}
      {p && fp && !locked ? (
        <>
          <ContextMenu label="Post actions" onOpenChange={menuChanged} items={postMenu(p, onUpdate, fp.title, fp.blocks[0]?.type === 'text' ? fp.blocks[0].text : '')}>
          <PostCard
            post={withChoicePrompt(fp, 'open')}
            variant="open"
            onOpenPage={(url, title) => openPage(url, title, keepTab)}
            onOpenImage={(url, _i, from) => {
              const at = picturesAt(p, fp, url);
              if (at) openViewer(at.items, at.index, from);
            }}
            // Following the author, machine or project closes the post and shows the filtered feed at the top.
            onNarrow={(by) => narrowFromPost({ by, v: narrowKey(p, by) }, close)}
            footer={
              <>
                <PostDetails rows={detailsOf(p)} />
                <HiddenPostRows post={p} onLeave={close} />
              </>
            }
          />
          </ContextMenu>
          <Reactions variant="thread" reactions={p.reactions ?? []} onReact={(emoji) => void react(p, emoji, onUpdate)} onAddReaction={(a) => openTapback(p, a)} />
          <ReplyThread
            author={fp.author}
            onMenuOpenChange={menuChanged}
            replies={p.replies.map((r) => {
              const note = voice.noteFor(r);
              return { id: r.replyId, menu: replyMenu(r.text), from: r.from, ...(r.name ? { name: r.name } : {}), text: r.text, ...(note ? { voice: note } : {}), time: { label: when(r.at), iso: r.at } };
            })}
            {...(pending?.visit === visit ? { sending: pending.text } : {})}
          />
        </>
      ) : null}
    </PushScreen>
  );
  return <KeepPostTab value={keepTab}>{feed}{detail}</KeepPostTab>;
}
