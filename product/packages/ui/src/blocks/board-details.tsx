// A card's details in the drawer, in the engine's order (board.template.html:3913-3969 dOpenSheet): where it sits
// and its number, its title, what to judge, the picture with a way to see it whole and its palette, or both sides
// of an A or B card; then the idea, the description, the facts (By, Type, Tags, Capture, View it live, Source),
// the palette, who already uses it, why people rate it, why it is on the board, and about its family; the comment bar and
// the answers pinned at the bottom (:808-861 .pd-sh-c, .sh-m, .blk, .row, .pd-note, .pd-sh-v). From 1000 px the drawer is a panel beside
// the card that keeps only what the card has no room for, and the comment bar (lib/hub-taste-host.ts:150-176).
import { Fragment, useEffect, useRef, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Sheet } from '../ios/sheet';
import { Notice } from '../ios/notice';
import { Glyph } from '../icons/glyph';
import { Button } from '../primitives/button';
import { cn } from '../lib/cn';
import { answerGlyph, type BoardAnswer, type BoardCardData, type BoardDir, type BoardSwatch } from '../lib/board-types';
import { CardHtmlFrame, CardSwatches, type BoardCardPins } from './board-card';
import { BoardPins, pinTapSpot, usePinHold, type BoardPinMark } from './board-pins';
import { CardComments } from './card-comments';
import { PostText } from './post-text';
import { ReplyField } from './reply-field';
import { Pressable } from '../primitives/pressable';

export interface BoardDetailsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  card: BoardCardData;
  /** The answers in the order the drawer lists them: left, (down), (up), right. */
  answers: BoardAnswer[];
  /** The answer this card holds, if any. */
  chosen?: BoardDir;
  onAnswer: (dir: BoardDir) => void;
  /** The optional comment bar in the footer. Omit it when signed out. */
  comment?: { value: string; onChange: (text: string) => void; onSend: () => void; earlier?: { text: string; restore: () => void } };
  onOpenPicture?: () => void;
  presentation?: 'auto' | 'sheet' | 'panel';
  /** The card's pins: on its picture, listed under it, and the same hold to add one (board.template.html:3925-3929). */
  pins?: BoardCardPins;
  /** A pin's note bar (BoardPinNote) opened from the drawer: drawn inside it, since the drawer takes the focus. */
  pinNote?: ReactNode;
  /** Changes when the page asks for the cursor in the note (N on a laptop, lib/hub-taste-host.ts:545). */
  noteFocus?: number;
  /** The card's predictions once shown: a line per agent, with its reason (board.template.html:3969-3976). */
  predictions?: Array<{ text: string; why?: string }>;
  /** Picture cards offer Make this the cover or Remove as cover, depending on the current selection. */
  cover?: { on: boolean; onToggle: () => void };
}

const ORDER: BoardDir[] = ['left', 'down', 'up', 'right'];

/** The palette under a picture, one band per color (board.template.html:1385-1389 strip). */
function Strip({ colors }: { colors: BoardSwatch[] }): ReactElement {
  return (
    <div className="board-details-strip" aria-hidden="true">
      {colors.map((c, i) => <span key={`${c.hex}-${i}`} title={[c.name, c.note].join(' · ')} style={{ background: c.hex }} />)}
    </div>
  );
}

/** The description's first paragraph is its summary when it is one short plain line: not a list, fence, heading or quote, and not wrapped over more lines. */
const SUMMARY_MAX = 140;
export function splitDesc(desc: string): { summary?: string; body?: string } {
  const text = desc.replace(/\r\n?/g, '\n').trim();
  const gap = /\n[ \t]*\n/.exec(text);
  const first = gap ? text.slice(0, gap.index) : text;
  const plain = first.length > 0 && first.length <= SUMMARY_MAX && !first.includes('\n') && !/^\s*([-*+>#]\s?|\d{1,9}[.)]\s|```)/.test(first);
  if (!plain) return { body: text };
  const body = gap ? text.slice(gap.index + gap[0].length).trim() : '';
  return body ? { summary: first, body } : { summary: first };
}

/** A fold: a full-width row with its name, a count and a chevron; its content shows when it is open. */
function Fold({ name, count, open = false, children }: { name: string; count?: number | string; open?: boolean; children: ReactNode }): ReactElement {
  return (
    <details className="board-details-fold" open={open}>
      <summary className="board-details-fold-head">
        <span className="board-details-fold-name">{name}</span>
        {count !== undefined ? <span className="board-details-fold-count">{count}</span> : null}
        <i className="board-details-chevron" aria-hidden="true" />
      </summary>
      <div className="board-details-fold-body">{children}</div>
    </details>
  );
}

export function BoardDetails({ open, onOpenChange, card, answers, chosen, onAnswer, comment, onOpenPicture, presentation = 'auto', pins, pinNote, noteFocus = 0, predictions, cover }: BoardDetailsProps): ReactElement | null {
  const picture = useRef<HTMLImageElement | null>(null);
  const noteBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (noteFocus) noteBox.current?.querySelector<HTMLElement>('textarea, input')?.focus();
  }, [noteFocus]);
  // A hold that fired (a pin dropped or carried) is not a tap: the click its lift sends does not open the picture.
  const held = useRef(false);
  const hold = usePinHold({ image: picture, enabled: Boolean(pins && card.picture && card.kind === 'image'), marks: pins?.marks ?? [], onStart: () => { held.current = true; }, onDrop: (d) => pins?.onDrop(d) });
  const base = pins?.marks ?? [];
  const live = hold.live;
  const marks: BoardPinMark[] = !live ? base
    : live.n === null ? [...base, { n: base.reduce((m, p) => Math.max(m, p.n), 0) + 1, x: live.x, y: live.y, text: '' }]
      : base.map((p) => (p.n === live.n ? { ...p, x: live.x, y: live.y } : p));
  const heldPin = live ? (live.n ?? marks[marks.length - 1]?.n) : undefined;
  const pinnable = Boolean(pins) && card.kind === 'image' && Boolean(card.picture);
  const listed = ORDER.map((d) => answers.find((a) => a.dir === d)).filter((a): a is BoardAnswer => Boolean(a));
  const four = listed.length > 3;
  const footer = (
    <div>
      <div ref={noteBox} className="px-gutter pt-8 board-details-note">
        {comment && !pins?.edit ? <>
          <p className="board-details-sharing">Comments go to the agent when you send, vote, change cards or leave the page.</p>
          <ReplyField value={comment.value} onChange={comment.onChange} onSend={comment.onSend} placeholder="Comment on this card" />
        </> : null}
      </div>
      <div className={cn('board-details-answers grid gap-8 px-gutter pt-8 pb-16', four ? 'grid-cols-4 gap-6' : 'grid-cols-3')}>
        {listed.map((a) => (
          <Button key={a.dir} variant="answer" size={four ? 'answerCompact' : 'answer'} tone={a.tone === 'star' ? 'love' : a.tone === 'pick' ? 'tint' : a.tone} {...(a.letter ? {} : { glyph: answerGlyph(a) })} pressed={chosen === a.dir} onClick={() => onAnswer(a.dir)}>
            {a.label}
          </Button>
        ))}
      </div>
    </div>
  );
  const d = card.details;
  const { summary, body } = d?.desc ? splitDesc(d.desc) : {};
  const hasMore = Boolean(d?.why || d?.familiar || card.about);
  // Open More automatically when it is the only expandable section. Facts and the summary are always visible.
  const moreOnly = hasMore && !(body || d?.palette || d?.praise);
  const content = (mode: 'sheet' | 'panel'): ReactElement => {
    // Leave the duplicate media out of the panel. CSS alone lets the browser download it.
    const drawer = mode === 'sheet';
    return (
      <div data-slot="board-details">
        <div className="board-details-label type-footnote-emphasized text-label-secondary">Details</div>
        <small className="board-details-card block type-footnote text-label-secondary tabular-nums">{`${card.section} · #${card.n}`}</small>
        <h3 className="board-details-card board-details-title">{card.statement ?? card.title}</h3>
        {comment?.earlier ? (
          <div className="mt-8 wrap-anywhere">
            <Notice verbatim title="Check the comments before sending this." text={comment.earlier.text}
              {...(!comment.value ? { action: { label: 'Restore as comment', onPress: comment.earlier.restore } } : {})} />
          </div>
        ) : null}
        {d?.sub ? <p className="board-details-card mt-4 text-pretty wrap-anywhere">{d.sub}</p> : null}
        {card.prompt ? <p className="board-details-card mt-4 type-subheadline text-label-secondary">{card.prompt}</p> : null}
        {drawer && card.picture ? (
          <div
            className={cn('board-details-card board-details-picture relative mt-14 overflow-hidden rounded-control bg-bg-grouped squircle', onOpenPicture && 'cursor-zoom-in')}
            {...(pinnable ? hold.handlers : {})}
            onPointerDownCapture={() => { held.current = false; }}
            // Tap the picture to view it in full. Pins, the round button and long presses keep their own actions.
            onClick={(e) => {
              if (held.current) { held.current = false; return; }
              // Placing: the tap drops the pin and does not open the picture.
              if (pinnable && pins?.placing) {
                const at = pinTapSpot(picture.current, e);
                if (at) pins.onDrop(at);
                return;
              }
              if (!onOpenPicture || (e.target instanceof Element && e.target.closest('.pin, button'))) return;
              onOpenPicture();
            }}
          >
            <img ref={picture} src={card.picture.url} alt={card.picture.alt ?? card.title} draggable={false} className="block h-auto w-full" />
            {pinnable ? <BoardPins image={picture} marks={marks} focusable placing={Boolean(pins?.placing)} {...(pins?.active ? { active: pins.active } : {})} {...(heldPin ? { held: heldPin } : {})} onOpen={(n) => (pins?.onSelect ? pins.onSelect(n) : pins?.onOpen(n))} /> : null}
            {d?.palette ? <Strip colors={d.palette.colors} /> : null}
            {onOpenPicture ? (
              <Pressable type="button" aria-label="Show the whole picture" onClick={onOpenPicture} className="board-details-zoom glass-media">
                <Glyph name="expand" className="size-glyph-small" />
              </Pressable>
            ) : null}
          </div>
        ) : null}
        {/* Use this picture as the board’s cover in the Taste grid. */}
        {card.picture && cover ? (
          <div className="board-details-card board-details-rows">
            <Pressable type="button" className="board-details-row w-full text-left text-tint-text" onClick={cover.onToggle}>
              <span>{cover.on ? 'Remove as cover' : 'Make this the cover'}</span>
            </Pressable>
          </div>
        ) : null}
        {/* Keep the HTML aspect ratio, show clip controls and display palettes as tall bands. */}
        {card.kind === 'html' && card.html ? (
          <div className="board-details-card mt-14 overflow-hidden rounded-control bg-bg-grouped squircle">
            <div className="board-details-html" style={{ '--r': card.html.ratio } as CSSProperties}>
              <CardHtmlFrame card={card} />
            </div>
          </div>
        ) : null}
        {drawer && card.kind === 'video' && card.video ? (
          <div className="board-details-card mt-14 overflow-hidden rounded-control bg-bg-grouped squircle">
            <video className="board-details-video" src={card.video.url} {...(card.video.poster ? { poster: card.video.poster } : {})} muted loop autoPlay playsInline controls preload="auto" aria-label={card.title || 'Video'} />
          </div>
        ) : null}
        {card.kind === 'palette' && card.swatches ? (
          <div className="board-details-card board-details-swatches mt-14 overflow-hidden rounded-control squircle">
            <CardSwatches swatches={card.swatches} />
          </div>
        ) : null}
        {pins && (pinnable || (pins.comments ?? base).length > 0) ? (
          <CardComments
            pinnable={pinnable}
            comments={pins.comments ?? base}
            selected={pins.selected}
            placing={pins.placing}
            onSelect={(n) => pins.onSelect?.(n)}
            onEdit={(n) => (pins.onEdit ?? pins.onOpen)(n)}
            edit={pins.edit}
            onRemove={(n) => pins.onRemove?.(n)}
            onPlace={(on) => pins.onPlace?.(on)}
          />
        ) : null}
        {drawer && card.pair ? (
          <div className="board-details-card board-details-pair mt-14 overflow-hidden rounded-control squircle">
            {([['A', card.pair.a], ['B', card.pair.b]] as const).map(([letter, side]) => (
              <figure key={letter} className="board-details-side">
                {side.picture ? <img src={side.picture.url} alt={side.picture.alt ?? side.label ?? letter} className="block h-auto w-full" /> : <div className="board-details-side-words">{side.label ?? ''}</div>}
                <figcaption className="board-details-side-caption">
                  <b>{letter}</b>
                  {side.label ?? ''}
                  {side.sub ? <span>{side.sub}</span> : null}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : null}
        {card.idea ? (
          <>
            <h4 className="board-details-h4">The idea</h4>
            <p className="board-details-p font-semibold">{card.idea}</p>
          </>
        ) : null}
        {summary ? <div className="board-details-summary"><PostText block={{ type: 'text', text: summary }} /></div> : null}
        {d?.facts ? (
          <div className="board-details-rows board-details-rows-bare board-details-facts">
            {d.facts.map((f) => (
              <div key={f.label} className="board-details-row">
                <span>{f.label}</span>
                {f.href ? <a href={f.href} target="_blank" rel="noopener noreferrer" className="board-details-link"><span>{f.value}</span></a> : <span className="board-details-value">{f.value}</span>}
              </div>
            ))}
          </div>
        ) : null}
        {(body || d?.palette || hasMore || d?.praise) ? (
          <div className="board-details-folds">
            {body ? <Fold name="Details" open><PostText block={{ type: 'text', text: body }} /></Fold> : null}
            {d?.palette ? (
              <Fold name={d.palette.heading} count={d.palette.colors.length} open>
                <div className="board-details-rows board-details-rows-bare">
                  {d.palette.colors.map((c, i) => (
                    <div key={`${c.hex}-${i}`} className="board-details-row">
                      <span className="board-details-swatch-name">
                        <i className="board-details-swatch" style={{ background: c.hex }} />
                        <span>{c.name}</span>
                      </span>
                      <span className="board-details-value">{c.note}</span>
                    </div>
                  ))}
                </div>
              </Fold>
            ) : null}
            {hasMore ? (
              <Fold name="More" open={moreOnly}>
                {d?.why ? <><h5 className="board-details-sub">Why it is on the board</h5><PostText block={{ type: 'text', text: d.why }} /></> : null}
                {d?.familiar ? <><h5 className="board-details-sub">Who already uses it</h5><PostText block={{ type: 'text', text: d.familiar }} /></> : null}
                {card.about ? <><h5 className="board-details-sub">{card.about.heading}</h5><PostText block={{ type: 'text', text: card.about.text }} /></> : null}
              </Fold>
            ) : null}
            {d?.praise ? (
              <Fold name="Why people rate it" count={d.praise.length}>
                <ul className="board-details-quotes">
                  {d.praise.map((q, i) => (
                    <li key={i}>
                      {q.counter ? <b>Counterpoint: </b> : null}
                      {`“${q.text}” `}
                      {q.href ? (
                        <em>
                          {'· '}
                          <a href={q.href} target="_blank" rel="noopener noreferrer">{q.by ?? 'source'}</a>
                        </em>
                      ) : q.by ? <em>{`· ${q.by}`}</em> : null}
                    </li>
                  ))}
                </ul>
              </Fold>
            ) : null}
          </div>
        ) : null}
        {predictions?.length ? (
          <div className="board-details-call">
            {predictions.map((p) => (
              <Fragment key={p.text}>
                <b>{p.text}</b>
                {p.why ? <span>{p.why}</span> : null}
              </Fragment>
            ))}
          </div>
        ) : null}
        {pinNote}
      </div>
    );
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Details for ${card.title || card.statement || `#${card.n}`}`} footer={footer} presentation={presentation}>
      {content}
    </Sheet>
  );
}
