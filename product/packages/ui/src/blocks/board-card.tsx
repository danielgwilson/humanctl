// The board: the top card and up to two under it, peeking and rising as the top one leaves
// (board.template.html:488-503 .dk). The top card follows the finger 1:1, tilts a little about where it is held,
// says the answer it is moving toward (BoardAnswerOverlay), ticks at the commit line, and either flies out and
// answers or springs back (the drag, board.template.html:3166-3405). A tap opens the details; arrow keys answer.
// Card faces: a statement (board.template.html:541-548), a picture (:510-525, :3088-3104) and A or B (:530-538, :3118-3131).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement, type RefObject } from 'react';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';
import { BOARD_PICTURE_SIZES, pictureSrc } from '../lib/picture-src';
import { ANSWER_COLOR, type BoardAnswer, type BoardCardData, type BoardDir } from '../lib/board-types';
import { animate, flyOut, HELD_SCALE, motion, springs, tweens, useMotionValue, useReducedMotion } from '../motion';
import { AT_REST, answering, cardPhase, type CardPhase, type CardPhaseEvent } from './card-phase';
import { AnswerMark, BoardAnswerOverlay } from './board-answer';
import { BoardPins, pinTapSpot, tick, usePinHold, type BoardPinDrop, type BoardPinMark } from './board-pins';
import { Pressable } from '../primitives/pressable';
import type { CommentEdit } from './card-comments';

export interface BoardDrag {
  dir: BoardDir | null;
  progress: number;
  armed: boolean;
}

export interface BoardCardProps {
  /** The top card first, then up to two under it. */
  cards: BoardCardData[];
  answers: BoardAnswer[];
  /** `by` says what asked: a swipe, a key on the card, or a request from a control under it. */
  onAnswer: (dir: BoardDir, by: 'swipe' | 'key' | 'request') => void;
  onOpenDetails: () => void;
  onOpenPicture?: () => void;
  /** Where the held card is, for the controls under it to follow. */
  onDragChange?: (drag: BoardDrag) => void;
  /** Set by a control under the card: the card goes to the line and answers, as a swipe does. */
  request?: { dir: BoardDir; id: number };
  /** Fixed starting pose, for the catalog's held states. */
  pose?: { x: number; y: number };
  /** Pins on the top card's picture: hold still on it to drop one, hold one to move it, tap one for its note. */
  pins?: BoardCardPins;
  /** The answer the top card holds, worn top right so a card that comes back on Rewind says what it holds (engine dChip :3046). */
  chip?: BoardAnswer;
  /** Rewind brought the top card back: it comes in from the side it left (engine dRewind :3457-3461). */
  enter?: { from: BoardDir | 'skip'; id: number };
  /** The top card already holds an answer: its arrow keys move between cards (the page handles them) and do not answer. */
  answered?: boolean;
  /** There is a preceding card to browse with a left swipe. Applies only to an answered card. */
  canPrevious?: boolean;
  /** The top card's picture's height over width, once known: a landscape one widens the laptop column (BoardShell land). */
  onShape?: (aspect: number) => void;
  /** Show the answers' words at the card's edges for this card (a four-answer board's first cards, engine dHint
   *  :3270-3300). onHint says whether there was room on the card: with none the page says them in the line. */
  /** ms: how long it shows (4.5 s, as the page; the catalog passes Infinity so a slow shot still catches it). */
  hint?: { id: string; onHint: (shown: boolean) => void; ms?: number };
  /** Picture addresses of the cards after the three drawn: fetched ahead so they are cached when their turn comes. */
  ahead?: string[];
}

const HINT_MS = 4500;
const HINT_MIN = 112;
const ARROW_GLYPH: Record<BoardDir, 'arrowUp' | 'arrowDown' | 'arrowLeft' | 'arrowRight'> = { up: 'arrowUp', down: 'arrowDown', left: 'arrowLeft', right: 'arrowRight' };

/** The tallest band of the card with no line of text in it, [top, bottom] from the card's top (dFreeBand :3240). */
function freeBand(card: HTMLElement): [number, number] {
  const c0 = card.getBoundingClientRect();
  const spans: Array<[number, number]> = [];
  const rg = document.createRange();
  card.querySelectorAll('.card-top > *, .card-claim > *, .card-foot > *, .card-pair-words > *, .card-pair-caption span').forEach((e) => {
    if (!e.textContent?.trim()) return;
    rg.selectNodeContents(e);
    for (const r of Array.from(rg.getClientRects())) if (r.height > 0 && r.width > 0 && r.bottom > c0.top && r.top < c0.bottom) spans.push([r.top - c0.top, r.bottom - c0.top]);
  });
  // Position chips above or below the text or media. A full-bleed picture leaves no room, so use the hint line.
  card.querySelectorAll('.card-window').forEach((e) => {
    const r = e.getBoundingClientRect();
    if (r.height > 0 && r.width > 0 && r.bottom > c0.top && r.top < c0.bottom) spans.push([r.top - c0.top, r.bottom - c0.top]);
  });
  let best: [number, number] = [0, 0];
  let at = 0;
  for (const sp of [...spans.sort((a, b) => a[0] - b[0]), [c0.height, c0.height] as [number, number]]) {
    if (sp[0] - at > best[1] - best[0]) best = [at, sp[0]];
    at = Math.max(at, sp[1]);
  }
  return best;
}

/** One comment on a card: a pin on the picture (x and y) or a top-level comment (neither). */
export interface BoardComment {
  n: number;
  x?: number;
  y?: number;
  text: string;
  /** When it was written, as the line under it says it. */
  time?: { label: string; iso: string };
}

export interface BoardCardPins {
  /** The pins on the picture: the comments that have a spot. */
  marks: BoardPinMark[];
  /** The card's whole thread, in the order written; the drawer lists it. Absent: only the pins. */
  comments?: BoardComment[];
  /** "Pin a comment" is on: one tap on the picture drops a pin, then it ends. */
  placing?: boolean;
  onPlace?: (on: boolean) => void;
  /** The comment picked, from its marker or its row. */
  selected?: number;
  onSelect?: (n: number | null) => void;
  onRemove?: (n: number) => void;
  /** The pin whose note is open. */
  active?: number;
  onDrop: (d: BoardPinDrop) => void;
  onOpen: (n: number) => void;
  /** Edit replaces a comment in the thread and hides the reply bar until the edit ends. */
  edit?: CommentEdit;
  onEdit?: (n: number) => void;
}

const REST: BoardDrag = { dir: null, progress: 0, armed: false };

function dirOf(x: number, y: number, has: (d: BoardDir) => boolean, four: boolean): BoardDir | null {
  if (-y > Math.abs(x) * 1.1 && -y > 14) {
    if (has('up')) return 'up';
    if (four) return null;
  }
  if (four && y > Math.abs(x) * 1.1 && y > 14) return has('down') ? 'down' : null;
  if (Math.abs(x) > 8) return x > 0 ? 'right' : 'left';
  return null;
}
const distOf = (dir: BoardDir, x: number, y: number): number => (dir === 'up' ? -y : dir === 'down' ? y : Math.abs(x));

/** The words under a card's media: where it sits and its number, its title, the idea, what to judge (board.template.html:3074-3081 dFoot). */
function Foot({ card, onMedia }: { card: BoardCardData; onMedia: boolean }): ReactElement {
  return (
    <div className={cn('card-foot', onMedia && 'is-on-media')}>
      <small className="block type-footnote tabular-nums">{`${card.section} · #${card.n}`}</small>
      <h3 className="card-title">{card.title}</h3>
      {card.idea ? <p className="card-idea">{card.idea}</p> : null}
      {card.prompt ? <p className="card-prompt">{card.prompt}</p> : null}
    </div>
  );
}

interface FacePins { image: RefObject<HTMLImageElement | null>; marks: BoardPinMark[]; active?: number | undefined; held?: number | undefined; placing?: boolean | undefined }

function Face({ card, onOpenPicture, top, pins, onShape }: { card: BoardCardData; onOpenPicture?: (() => void) | undefined; top: boolean; pins?: FacePins | undefined; onShape?: ((aspect: number) => void) | undefined }): ReactElement | null {
  if (card.kind === 'pair' && card.pair) {
    // A or B: the two sides stacked, each a picture or its words, with its letter (board.template.html:3118-3131, :530-538).
    const sides = [['A', card.pair.a], ['B', card.pair.b]] as const;
    return (
      <div className="card-face">
        <div className="card-pair">
          {sides.map(([letter, side]) => (
            <figure key={letter} className="card-pair-side">
              {side.picture ? (
                <img {...pictureSrc(side.picture.url, BOARD_PICTURE_SIZES)} alt={side.picture.alt ?? side.label ?? letter} draggable={false} decoding="async" />
              ) : (
                <div className="card-pair-words">
                  <span>{side.label ?? ''}</span>
                  {side.sub ? <small>{side.sub}</small> : null}
                </div>
              )}
              <figcaption className="card-pair-caption">
                <span>
                  <b className={side.picture && side.label ? 'card-pair-letter' : undefined}>{letter}</b>
                  {side.picture ? side.label ?? '' : ''}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
        <Foot card={card} onMedia={false} />
        <Glyph name="info" className="card-info" />
      </div>
    );
  }
  if (card.kind === 'image' && card.picture) {
    return <PictureFace card={card} onOpenPicture={onOpenPicture} top={top} pins={pins} onShape={onShape} />;
  }
  if (card.kind === 'video' && card.video) return <VideoFace card={card} top={top} onShape={onShape} />;
  if (card.kind === 'html' && card.html) {
    return (
      <div className="card-face">
        <div className="card-media">
          <div className="card-html" style={{ '--r': card.html.ratio } as CSSProperties}>
            <CardHtmlFrame card={card} />
          </div>
        </div>
        <Foot card={card} onMedia={false} />
        <Glyph name="info" className="card-info" />
      </div>
    );
  }
  if (card.kind === 'palette' && card.swatches) {
    // A palette as bands, each as wide as its role weighs, with its name, hex and role (engine swatchComp :1373, :541).
    return (
      <div className="card-face">
        <div className="card-media card-media-palette">
          <CardSwatches swatches={card.swatches} />
        </div>
        <Foot card={card} onMedia={false} />
        <Glyph name="info" className="card-info" />
      </div>
    );
  }
  return <StatementFace card={card} />;
}

/** Show agent HTML at its own aspect ratio in a script-free sandbox with an opaque origin. The server
 *  supplies a document with its own CSP because srcdoc would inherit the app policy and lose card styles.
 *  Embed pictures as data URIs since the frame sends no cookies. Pass through any forced theme and use
 *  the same frame on the card and in its details. */
export function CardHtmlFrame({ card }: { card: BoardCardData }): ReactElement | null {
  if (!card.html) return null;
  const theme = typeof document === 'undefined' ? undefined : document.documentElement.dataset.theme;
  const src = card.html.url ? `${card.html.url}${theme === 'light' || theme === 'dark' ? `${card.html.url.includes('?') ? '&' : '?'}theme=${theme}` : ''}` : undefined;
  return src
    ? <iframe title={card.title} sandbox="" src={src} loading="lazy" tabIndex={-1} />
    : <iframe title={card.title} sandbox="" srcDoc={card.html.doc} loading="lazy" tabIndex={-1} />;
}

/** A palette as bands, each as wide as its role weighs, with its name, hex and role (engine swatchComp :1373, :541);
 *  on the card's face and in its details. */
export function CardSwatches({ swatches }: { swatches: NonNullable<BoardCardData['swatches']> }): ReactElement {
  return (
    <div className="card-swatches">
      {swatches.map((c, i) => (
        <span key={`${c.hex}-${i}`} title={[c.name, c.hex, c.role].filter(Boolean).join(' · ')} style={{ background: c.hex, color: c.ink, '--w': c.weight } as CSSProperties}>
          {c.name ? <b>{c.name}</b> : null}
          <em>{c.hex.toUpperCase()}</em>
          {c.role ? <em>{c.role}</em> : null}
        </span>
      ))}
    </div>
  );
}

/** A clip on its own blurred poster; a tall one fills the card and its caption leaves after three seconds on top
 *  (engine dShot :3087-3104, :526-528). It plays muted and loops, inline. A card under the top one shows the poster
 *  only: the clip loads once, when its card comes to the top. */
function VideoFace({ card, top, onShape }: { card: BoardCardData; top: boolean; onShape?: ((aspect: number) => void) | undefined }): ReactElement | null {
  const [aspect, setAspect] = useState<number | undefined>(card.video?.aspect);
  useEffect(() => {
    if (top && aspect) onShape?.(aspect);
  }, [top, aspect]);
  if (!card.video) return null;
  const tall = (aspect ?? 0) >= 1.3;
  return (
    <div className={cn('card-face card-face-picture is-video', tall && 'is-tall', top && 'is-top')}>
      {card.video.poster ? <img className="card-ambient" src={card.video.poster} alt="" draggable={false} /> : null}
      <div className="card-media">
        <div className="card-window squircle">
          {top ? <video
            src={card.video.url}
            {...(card.video.poster ? { poster: card.video.poster } : {})}
            muted
            loop
            autoPlay
            playsInline
            preload="auto"
            aria-hidden="true"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth) setAspect(v.videoHeight / v.videoWidth);
            }}
          /> : card.video.poster ? <img src={card.video.poster} alt="" draggable={false} /> : null}
        </div>
      </div>
      <Foot card={card} onMedia />
      <Glyph name="info" className="card-info is-on-media" />
    </div>
  );
}

/** Pictures already asked for: one request each, whatever the order the stack moves in. */
const asked = new Set<string>();
function prefetchPicture(url: string): void {
  if (asked.has(url) || typeof Image === 'undefined') return;
  asked.add(url);
  const im = new Image();
  im.decoding = 'async';
  im.fetchPriority = 'low';
  // The same srcset and sizes as the card's img, so the browser fetches the copy the card will show.
  const { src, srcSet, sizes } = pictureSrc(url, BOARD_PICTURE_SIZES);
  if (srcSet && sizes) { im.sizes = sizes; im.srcset = srcSet; }
  im.src = src;
}

/** The sizes a long statement steps down through until it fits the card (engine dFit :3156-3164). */
const FIT = ['', 'is-fit-1', 'is-fit-2', 'is-fit-3', 'is-fit-4'];

function StatementFace({ card }: { card: BoardCardData }): ReactElement {
  const claim = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  // Bump `gen` on resize or font load to measure again from the largest size. Resetting the step alone
  // would skip measurement when the step is already zero.
  const [fit, setFit] = useState({ step: 0, gen: 0 });
  const step = fit.step;
  const again = (): void => setFit((f) => ({ step: 0, gen: f.gen + 1 }));
  // Measure after each draw: one size smaller while the claim overflows its room (engine dFit :3156-3164).
  useLayoutEffect(() => {
    const cl = claim.current;
    const sp = text.current;
    if (!cl || !sp || step >= FIT.length - 1) return;
    const first = cl.firstElementChild;
    const room = cl.clientHeight - (first && first !== sp ? (first as HTMLElement).offsetHeight + 6 : 0) - 12;
    if (sp.offsetHeight > room) setFit((f) => ({ ...f, step: f.step + 1 }));
  }, [fit, card.id]);
  // From the top when the card changes size (a window turned, a column narrowed) and when the fonts load, as the
  // engine fits again on document.fonts.ready (:2952).
  useEffect(() => {
    const cl = claim.current;
    if (!cl) return undefined;
    let live = true;
    void document.fonts?.ready.then(() => { if (live) again(); });
    if (typeof ResizeObserver !== 'function') return () => { live = false; };
    let h = cl.clientHeight;
    let w = cl.clientWidth;
    const ro = new ResizeObserver(() => {
      if (cl.clientHeight === h && cl.clientWidth === w) return;
      h = cl.clientHeight;
      w = cl.clientWidth;
      again();
    });
    ro.observe(cl);
    return () => { live = false; ro.disconnect(); };
  }, []);
  useEffect(() => again(), [card.id]);
  return (
    <div className="card-face card-face-statement">
      <div className="card-top">
        <span className="min-w-0 truncate">{card.section}</span>
        <em className="ml-auto flex-none type-footnote not-italic text-label-secondary tabular-nums">{`#${card.n}`}</em>
      </div>
      <div ref={claim} className="card-claim">
        {card.statement ? <i className="card-claim-title">{card.title}</i> : null}
        <span ref={text} className={cn('card-claim-text', FIT[step])}>{card.statement ?? card.title}</span>
      </div>
      <div className="card-foot pt-8">{card.prompt ? <p className="card-prompt">{card.prompt}</p> : null}</div>
      <Glyph name="info" className="card-info" />
    </div>
  );
}

/** A picture's height over width: a tall capture (1.3 and up) fills the card; anything wider sits whole on its own
 *  blurred color, and a landscape one (under 0.8) widens the laptop column (engine dTall :3106; the hub's hc-land,
 *  lib/hub-taste-host.ts:350-357). */
function PictureFace({ card, onOpenPicture, top, pins, onShape }: { card: BoardCardData; onOpenPicture?: (() => void) | undefined; top: boolean; pins?: FacePins | undefined; onShape?: ((aspect: number) => void) | undefined }): ReactElement | null {
  const [aspect, setAspect] = useState<number | undefined>(card.picture?.aspect);
  // The picture has arrived: until then its window shows a gray sweep, and its box keeps the card's own ratio.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setAspect(card.picture?.aspect);
    setLoaded(false);
  }, [card.id]);
  useEffect(() => {
    if (top && aspect) onShape?.(aspect);
  }, [top, aspect]);
  if (!card.picture) return null;
  const tall = (aspect ?? 0) >= 1.3 && card.picture.fit !== 'contain';
  return (
      <div className={cn('card-face card-face-picture', tall && 'is-tall')}>
        {!tall ? <img className="card-ambient" {...pictureSrc(card.picture.url, BOARD_PICTURE_SIZES)} alt="" draggable={false} decoding="async" fetchPriority="low" /> : null}
        <div className="card-media">
          <div className={cn('card-window squircle', !loaded && 'is-loading')}>
            <img
              ref={pins?.image}
              {...pictureSrc(card.picture.url, BOARD_PICTURE_SIZES)}
              alt={card.picture.alt ?? card.title}
              draggable={false}
              decoding="async"
              fetchPriority={top ? 'high' : 'low'}
              // The ratio the card data carries holds the box open before the bytes arrive (a tall card's img is sized by its window).
              {...(!tall && card.picture.aspect && card.picture.aspect > 0 ? { style: { aspectRatio: `${1} / ${card.picture.aspect}` } } : {})}
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth) setAspect(im.naturalHeight / im.naturalWidth);
                setLoaded(true);
              }}
              onError={() => setLoaded(true)}
            />
            {pins ? <BoardPins image={pins.image} marks={pins.marks} {...(pins.active ? { active: pins.active } : {})} {...(pins.held ? { held: pins.held } : {})} {...(pins.placing ? { placing: true } : {})} /> : null}
          </div>
        </div>
        <Foot card={card} onMedia />
        {top && onOpenPicture ? (
          <Pressable
            type="button"
            aria-label="Show the whole picture"
            className="card-zoom glass-media"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenPicture();
            }}
          >
            <Glyph name="expand" className="size-glyph-compact" />
          </Pressable>
        ) : null}
        <Glyph name="info" className="card-info is-on-media" />
      </div>
  );
}

export function BoardCard({ cards, answers, onAnswer, onOpenDetails, onOpenPicture, onDragChange, request, pose, pins, chip, enter, answered = false, canPrevious = true, onShape, hint, ahead }: BoardCardProps): ReactElement {
  const stage = useRef<HTMLDivElement>(null);
  const aheadKey = ahead?.join('\n') ?? '';
  useEffect(() => { for (const url of aheadKey ? aheadKey.split('\n') : []) prefetchPicture(url); }, [aheadKey]);
  const x = useMotionValue(pose?.x ?? 0);
  const y = useMotionValue(pose?.y ?? 0);
  const rotate = useMotionValue(0);
  const scale = useMotionValue(1);
  const opacity = useMotionValue(1);
  const reduced = useReducedMotion() ?? false;
  const [drag, setDrag] = useState<BoardDrag>(REST);
  const [held, setHeld] = useState(Boolean(pose));
  const topEl = useRef<HTMLDivElement>(null);
  // After a keyboard answer the next card takes focus, so the arrow keys keep working (the new card mounts fresh).
  const focusNext = useRef(false);
  const g = useRef({ id: -1, card: cards[0]?.id, answered, sx: 0, sy: 0, grabY: 0.5, moved: false, pin: 0, samples: [] as Array<{ t: number; x: number; y: number }> });
  // The card's phase (card-phase.ts), a ref so a handler reads the live value. A request that comes in while the
  // card flies is refused.
  const phase = useRef<CardPhase>(AT_REST);
  const to = (e: CardPhaseEvent): void => { phase.current = cardPhase(phase.current, e); };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const top = cards[0];
  const picture = useRef<HTMLImageElement | null>(null);
  // The hold that drops a pin: when it fires the card goes back to rest and the press is the pin's from then on.
  const hold = usePinHold({
    image: picture,
    enabled: Boolean(pins) && top?.kind === 'image' && Boolean(top.picture),
    marks: pins?.marks ?? [],
    onStart: () => {
      g.current.id = -1;
      to({ type: 'release' });
      setHeld(false);
      reset();
      scale.set(1);
    },
    onDrop: (d) => pins?.onDrop(d),
  });
  // What the layer draws: the stored pins, the one in the hand where the finger is, and a new one under it.
  const marks = ((): BoardPinMark[] => {
    const base = pins?.marks ?? [];
    const live = hold.live;
    if (!live) return base;
    if (live.n === null) return [...base, { n: base.reduce((m, p) => Math.max(m, p.n), 0) + 1, x: live.x, y: live.y, text: '' }];
    return base.map((p) => (p.n === live.n ? { ...p, x: live.x, y: live.y } : p));
  })();
  const heldPin = hold.live ? (hold.live.n ?? marks[marks.length - 1]?.n) : undefined;
  const has = (d: BoardDir): boolean => answers.some((a) => a.dir === d);
  const four = has('down');
  const width = (): number => stage.current?.clientWidth || 300;
  const line = (): number => Math.min(120, width() * 0.3);

  const report = (next: BoardDrag): void => {
    setDrag(next);
    onDragChange?.(next);
  };

  const paint = (px: number, py: number, grabY: number): BoardDrag => {
    x.set(px);
    y.set(py);
    const W = width();
    rotate.set(Math.max(-7, Math.min(7, (px / W) * 9 * (grabY < 0.5 ? 1 : -1))));
    const dir = dirOf(px, py, has, four);
    const p = dir ? Math.min(1.25, distOf(dir, px, py) / line()) : 0;
    return { dir, progress: p, armed: p >= 1 || (drag.armed && p >= 0.92) };
  };

  useEffect(() => {
    if (pose) report(paint(pose.x, pose.y, 0.5));
    // A pose is a fixed picture for the catalog; it is set once.
  }, []);

  const reset = (): void => {
    x.set(0);
    y.set(0);
    rotate.set(0);
    scale.set(1);
    opacity.set(1);
    report(REST);
  };

  const springBack = (): void => {
    report(REST);
    if (reduced) {
      reset();
      return;
    }
    void animate(x, 0, springs.cardReturn);
    void animate(y, 0, springs.cardReturn);
    void animate(rotate, 0, springs.cardReturn);
  };

  const topId = useRef(top?.id);
  topId.current = top?.id;
  const answeredNow = useRef(answered);
  answeredNow.current = answered;
  // A key can take over before the pointer lifts. Its later moves must never stop that
  // flight, open a drawer, or carry a pin onto the next card.
  const releaseGrip = (): void => {
    if (g.current.id === -1 && !hold.active()) return;
    hold.cancel();
    g.current.id = -1;
    setHeld(false);
    scale.set(1);
  };
  // Browsing can interrupt a button on its way to the line or a card already flying out. The
  // returning card uses the same motion values. Stopping those animations need not resolve
  // their promises, so release the controls here, even when returning to the very same card.
  useLayoutEffect(() => {
    if (phase.current.kind === 'idle' && !hold.active()) return;
    releaseGrip();
    to({ type: 'reset' });
    for (const value of [x, y, rotate, scale, opacity]) value.stop();
    reset();
  }, [top?.id, enter?.id]);
  const commit = async (dir: BoardDir, vx: number, vy: number, by: 'swipe' | 'key' | 'request', owned = false): Promise<void> => {
    if (!top) return;
    // A card already flying takes no second answer. A request that owns the flight started it itself.
    if (!owned && answering(phase.current)) return;
    const asked = top.id;
    focusNext.current = by === 'key';
    releaseGrip();
    to({ type: 'fly', dir });
    const flight = phase.current;
    const W = width();
    const H = stage.current?.clientHeight || 500;
    const speed = Math.max(1.6, Math.hypot(vx, vy));
    const vert = dir === 'up' || dir === 'down';
    const tx = vert ? x.get() * 0.4 : (dir === 'right' ? 1 : -1) * W * 1.25;
    const ty = dir === 'up' ? -H * 1.15 : dir === 'down' ? H * 1.15 : y.get() + vy * 220;
    const t = reduced ? tweens.instant : flyOut(speed);
    if (!answered || by === 'request') report({ dir, progress: 1, armed: true });
    await Promise.all([animate(x, tx, t), animate(y, ty, t), animate(rotate, vert ? 0 : dir === 'right' ? 14 : -14, t), animate(opacity, 0.6, t)]);
    if (phase.current !== flight) return;
    to({ type: 'land' });
    // The card was skipped, rewound or taken away during the flight: nothing is answered for it.
    if (mounted.current && topId.current === asked && (by === 'request' || answeredNow.current === answered)) onAnswer(dir, by);
    if (mounted.current) reset();
    to({ type: 'settled' });
    to({ type: 'reset' });
  };

  // The parent may have moved to the next card (a new element, as key={top.id} remounts it) or kept this one:
  // after the render that follows a keyboard answer, focus whichever card is on top.
  useEffect(() => {
    if (!focusNext.current || answering(phase.current)) return;
    focusNext.current = false;
    topEl.current?.focus();
  });

  // A control under the card answers through the same path: to the line, then out.
  const run = (req: { dir: BoardDir; id: number }): void => {
    const d = req.dir;
    if (!has(d)) return;
    // Flying: the request is refused. It would otherwise vote on a card the person has not seen yet.
    if (answering(phase.current)) return;
    releaseGrip();
    to({ type: 'fly', dir: d });
    const flight = phase.current;
    const TH = line();
    const vert = d === 'up' || d === 'down';
    const tx = vert ? 0 : d === 'right' ? TH : -TH;
    const ty = d === 'up' ? -TH : d === 'down' ? TH : 0;
    const go = async (): Promise<void> => {
      if (!reduced) {
        report({ dir: d, progress: 1, armed: true });
        await Promise.all([animate(x, tx, tweens.toLine), animate(y, ty, tweens.toLine), animate(rotate, vert ? 0 : (tx / width()) * 9, tweens.toLine)]);
        if (phase.current !== flight || !mounted.current) return;
      }
      await commit(d, vert ? 0 : Math.sign(tx) * 1.8, d === 'up' ? -1.8 : d === 'down' ? 1.8 : 0, 'request', true);
    };
    void go();
  };
  useEffect(() => {
    if (request) run(request);
    // Runs once per request id.
  }, [request?.id]);

  // Rewind: the card is drawn off to the side it left and springs back in (skip: from below).
  useEffect(() => {
    if (!enter || reduced) return;
    const W = width();
    const H = stage.current?.clientHeight || 500;
    const four = has('down');
    const fx = enter.from === 'up' || enter.from === 'down' || enter.from === 'skip' ? 0 : enter.from === 'right' ? W * 1.1 : -W * 1.1;
    const fy = enter.from === 'up' ? -H : enter.from === 'down' ? H : enter.from === 'skip' ? (four ? 36 : H * 0.5) : 0;
    x.set(fx);
    y.set(fy);
    void animate(x, 0, springs.cardReturn);
    void animate(y, 0, springs.cardReturn);
    // Runs once per rewind.
  }, [enter?.id]);

  // The hint: placed in the card's free band, shown for 4.5 s, gone when the card is held.
  const [hintBand, setHintBand] = useState<{ id: string; top: number; bottom: number } | null>(null);
  useEffect(() => {
    if (!hint || !top || hint.id !== top.id) { setHintBand(null); return undefined; }
    const el = topEl.current;
    const st = stage.current;
    if (!el || !st) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf = 0;
    let decided = false;
    const ms = hint.ms ?? HINT_MS;
    const decide = (): void => {
      if (decided) return;
      decided = true;
      const band = freeBand(el);
      const t0 = band[0] + 6;
      const b0 = band[1] - 6;
      if (b0 - t0 < HINT_MIN) { setHintBand(null); hint.onHint(false); return; }
      setHintBand({ id: top.id, top: t0, bottom: st.clientHeight - b0 });
      hint.onHint(true);
      // One timer per hinted card, cleared when the card leaves.
      if (Number.isFinite(ms)) timer = setTimeout(() => setHintBand(null), ms);
    };
    // Decide between chips and the hint line once the image or clip has loaded and its dimensions are known.
    const pending = Array.from(el.querySelectorAll<HTMLImageElement | HTMLVideoElement>('.card-window img, .card-window video')).filter((m) =>
      m instanceof HTMLImageElement ? !(m.complete && m.naturalWidth > 0) && !(m.complete && !m.currentSrc && !m.src) : m.readyState < 1,
    );
    const settle = (): void => {
      // One frame for the face to re-render with the size it just learned, then measure.
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => requestAnimationFrame(decide));
    };
    let waiting = pending.length;
    const onDone = (): void => { waiting -= 1; if (waiting <= 0) settle(); };
    if (waiting === 0) decide();
    else for (const m of pending) for (const ev of ['load', 'loadedmetadata', 'error']) m.addEventListener(ev, onDone, { once: true });
    return () => {
      decided = true;
      cancelAnimationFrame(raf);
      if (timer) clearTimeout(timer);
      for (const m of pending) for (const ev of ['load', 'loadedmetadata', 'error']) m.removeEventListener(ev, onDone);
    };
  }, [hint?.id, top?.id]);

  // Fallback where touch-action alone does not hold (Chrome Android): a touch that moves on the card never scrolls.
  useEffect(() => {
    const el = topEl.current;
    if (!el) return undefined;
    const stop = (e: TouchEvent): void => { if (e.cancelable) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, [top?.id]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (answering(phase.current) || e.button > 0) return;
    to({ type: 'grab' });
    setHintBand(null);
    hold.handlers.onPointerDown(e);
    const mk = e.target instanceof Element ? e.target.closest('.pin') : null;
    g.current.pin = mk ? Number((mk as HTMLElement).dataset.n) : 0;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    // Travel belongs to the hand. A card returning from the left may still be farther than
    // an entire swipe from its resting point when the person first touches it.
    g.current = { ...g.current, id: e.pointerId, card: top?.id, answered, sx: e.clientX, sy: e.clientY, grabY: (e.clientY - r.top) / (r.height || 1), moved: false, samples: [{ t: e.timeStamp, x: 0, y: 0 }] };
    setHeld(true);
    void animate(scale, HELD_SCALE, tweens.lift);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    hold.handlers.onPointerMove(e);
    if (hold.active()) return;
    if (e.pointerId !== g.current.id) return;
    const px = e.clientX - g.current.sx;
    const py = e.clientY - g.current.sy;
    if (!g.current.moved) {
      if (Math.hypot(px, py) <= 6) return;
      g.current.moved = true;
      x.stop();
      y.stop();
      rotate.stop();
    }
    g.current.samples.push({ t: e.timeStamp, x: px, y: py });
    if (g.current.samples.length > 6) g.current.samples.shift();
    const next = paint(px, py, g.current.grabY);
    // Browsing has no vote preview, threshold tick or highlighted answer button.
    if (answered || g.current.answered || g.current.card !== top?.id) return;
    if (next.armed && !drag.armed) tick();
    report(next);
  };
  const end = (e: PointerEvent<HTMLDivElement>): void => {
    if (hold.active()) {
      if (e.type === 'pointerup') hold.handlers.onPointerUp(e);
      else hold.handlers.onPointerCancel(e);
      return;
    }
    hold.handlers.onPointerCancel(e);
    if (e.pointerId !== g.current.id) return;
    g.current.id = -1;
    to({ type: 'release' });
    setHeld(false);
    void animate(scale, 1, tweens.lift);
    // A reply can restore a blank while the finger is still down. Never turn a browse into a vote.
    if (g.current.card !== top?.id || g.current.answered !== answered) {
      springBack();
      return;
    }
    if (!g.current.moved) {
      reset();
      // A tap on a pin opens its note; anywhere else on the card, the details.
      if (e.type === 'pointerup') {
        if (g.current.pin && pins) pins.onOpen(g.current.pin);
        else if (pins?.placing) {
          // Placing: the tap drops the pin; off the picture it does nothing.
          const at = pinTapSpot(picture.current, e);
                    if (at) pins.onDrop(at);
        } else onOpenDetails();
      }
      return;
    }
    const s = g.current.samples;
    const a = s[0];
    const b = s[s.length - 1];
    let vx = 0;
    let vy = 0;
    if (a && b && e.timeStamp - b.t <= 90) {
      const dt = Math.max(16, b.t - a.t);
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }
    const px = b?.x ?? 0;
    const py = b?.y ?? 0;
    if (answered && (Math.abs(py) > Math.abs(px) || (px < 0 && !canPrevious))) {
      springBack();
      return;
    }
    const dir = dirOf(px, py, has, four);
    const fast = dir === 'up' ? -vy > 0.55 : dir === 'down' ? vy > 0.55 : !!(dir && Math.sign(vx) === (dir === 'right' ? 1 : -1) && Math.abs(vx) > 0.55);
    if (e.type === 'pointerup' && dir && (distOf(dir, px, py) >= line() || fast)) void commit(dir, vx, vy, 'swipe');
    else springBack();
  };

  const rise = Math.min(1, drag.progress);
  return (
    <div ref={stage} data-slot="board-card" className="board-stage" style={{ '--rise': rise } as CSSProperties}>
      {cards.slice(1, 3).map((c, i) => (
        <div key={c.id} className="swipe-card" data-depth={i + 1} aria-hidden="true">
          <Face card={c} top={false} />
        </div>
      ))}
      {top ? (
        <motion.div
          key={top.id}
          ref={topEl}
          className={cn('swipe-card', held && 'is-held')}
          data-depth={0}
          tabIndex={0}
          role="group"
          aria-roledescription="card"
          aria-label={`${top.title || top.statement || `#${top.n}`}. Swipe or use the arrow keys ${answered ? 'left or right to browse. Use the buttons to change your answer' : 'to answer'}. Press Enter to show or hide card details and comments.`}
          style={{ x, y, rotate, scale, opacity }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={(e) => {
            // Keys pressed on a control inside the card (the picture button) belong to that control.
            if (e.target !== e.currentTarget || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenDetails();
              return;
            }
            const d = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, BoardDir | undefined>)[e.key];
            if (d && has(d) && !answered) {
              e.preventDefault();
              void commit(d, d === 'right' ? 1.8 : d === 'left' ? -1.8 : 0, d === 'up' ? -1.8 : d === 'down' ? 1.8 : 0, 'key');
            }
          }}
        >
          <Face card={top} top onOpenPicture={onOpenPicture} onShape={onShape} {...(pins && top.kind === 'image' ? { pins: { image: picture, marks, active: pins.active, held: heldPin, placing: pins.placing } } : {})} />
          {chip ? (
            <span className="card-chip" style={{ '--c': ANSWER_COLOR[chip.tone] } as CSSProperties}>
              {chip.letter ? null : <AnswerMark answer={chip} className="card-chip-glyph" />}
              <span>{chip.label}</span>
            </span>
          ) : null}
          <BoardAnswerOverlay
            answers={answers}
            dir={drag.dir}
            progress={drag.progress}
            armed={drag.armed}
            shift={{ x: Math.abs(x.get()), up: Math.max(0, -y.get()), down: Math.max(0, y.get()) }}
          />
        </motion.div>
      ) : null}
      {hint && top ? (
        <div className={cn('card-hint', hintBand?.id === top.id && 'is-on')} aria-hidden="true" style={hintBand ? ({ top: `${hintBand.top}px`, bottom: `${hintBand.bottom}px` } as CSSProperties) : undefined}>
          {(['up', 'right', 'down', 'left'] as BoardDir[]).map((d) => {
            const a = answers.find((x) => x.dir === d);
            if (!a) return null;
            return (
              <span key={d} className={`card-hint-${d}`} style={{ '--c': ANSWER_COLOR[a.tone] } as CSSProperties}>
                {d === 'right' ? a.label : null}
                <Glyph name={ARROW_GLYPH[d]} className="card-hint-glyph" />
                {d === 'right' ? null : a.label}
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
