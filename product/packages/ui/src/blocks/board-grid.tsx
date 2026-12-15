// The All cards grid keeps the board name, progress, section links, filters, round selector and Results
// in a sticky header. Sections and families have their own headings. Tiles are at least 196 px wide,
// or 380 px for wide families. Each shows the card content, number, answer in color, title and note.
// Answer buttons overlay the picture on hover and sit below it on touch screens. Select a picture to
// open that card in the swipe view.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Pressable } from '../primitives/pressable';
import { cn } from '../lib/cn';
import { GRID_SIZES, pictureSrc } from '../lib/picture-src';
import { ANSWER_COLOR, type BoardCardData, type BoardTone } from '../lib/board-types';

/** The grid’s strongest answer uses #007AFF in light mode and #3DB0FF in dark mode.
 *  The card stack uses #1A9CFF for Love. */
/** The grid colors by the spec's tone as today's engine does (.vb[data-tone], .chip[data-tone]): beside the card
 *  stack's tones it keeps `avoid`, the red of an Avoid card's "Yes, avoid it", which the stack colors by its side. */
export type GridTone = BoardTone | 'avoid';
const GRID_COLOR: Record<GridTone, string> = { ...ANSWER_COLOR, love: 'var(--color-board-answer-love-text)', star: 'var(--color-board-answer-love-text)', avoid: 'var(--color-board-answer-avoid-text)' };

export interface GridAnswer { value: string; label: string; tone: GridTone; key: number }
export interface GridCard {
  id: string;
  n: number | null;
  face: BoardCardData | null;
  /** A card still to come: its label ("Coming tomorrow") and title; it takes no vote. */
  placeholder?: { label: string; title: string };
  chip: { label: string; tone: GridTone } | null;
  /** "Round 2" on a card outside the round shown. */
  round?: string;
  note?: string;
  answers: GridAnswer[];
  vote: string | null;
  /** A shown prediction: "Claude: Like (same)". */
  call?: { text: string; hit: boolean };
}
export interface GridFamily { id: string; name: string; count: string; anti?: string; why?: string; wide: boolean; cards: GridCard[] }
export interface GridSection { id: string; kicker?: string; title: string; lead?: string; families: GridFamily[] }
export interface BoardGridView {
  title: string;
  progress: { done: number; total: number; text: string };
  toc: Array<{ id: string; label: string; count: string }>;
  judges: Array<{ value: string; label: string }>;
  rounds: boolean;
  sections: GridSection[];
}
export interface BoardGridFilters { unrated: boolean; judge: string; allRounds: boolean }

export interface BoardGridProps {
  view: BoardGridView;
  filters: BoardGridFilters;
  onFilters: (f: BoardGridFilters) => void;
  onVote: (cardId: string, value: string) => void;
  /** A tile's picture: open the swipe board at this card. */
  onOpen: (cardId: string) => void;
  onResults: () => void;
  /** The tab rail from 900 px (a TabBar with All cards' row), as beside the board. */
  rail?: ReactNode;
  /** Drawn over the grid: Results, pushed. */
  overlay?: ReactNode;
  /** Under the bar while votes are not saving, as today's #banner with Retry saving (board.template.html:970,
   *  status() :1648). */
  banner?: { text: string; action?: { label: string; onPress: () => void } };
}

function Media({ card }: { card: GridCard }): ReactElement {
  const f = card.face;
  if (card.placeholder) {
    return (
      <div className="board-grid-ph">
        <span>{card.placeholder.label}</span>
        <b>{card.placeholder.title}</b>
      </div>
    );
  }
  if (!f) return <div className="board-grid-stmt" />;
  if (f.kind === 'pair' && f.pair) {
    return (
      <div className="board-grid-pair">
        {(['a', 'b'] as const).map((k) => {
          const side = f.pair![k];
          return (
            <figure key={k}>
              {side.picture ? <img {...pictureSrc(side.picture.url, GRID_SIZES)} alt={side.picture.alt ?? side.label ?? k.toUpperCase()} loading="lazy" decoding="async" /> : <div className="board-grid-stmt">{side.label ?? ''}</div>}
              <figcaption>
                <b>{k.toUpperCase()}</b>
                {side.label ? ` ${side.label}` : ''}
              </figcaption>
            </figure>
          );
        })}
      </div>
    );
  }
  if (f.kind === 'video' && f.video) {
    return (
      <div className="board-grid-video">
        {f.video.poster ? <img src={f.video.poster} alt={f.title} loading="lazy" decoding="async" /> : null}
        <span>▶ Video</span>
      </div>
    );
  }
  if (f.picture) return <img className={cn('board-grid-img', f.picture.fit === 'contain' && 'is-contain')} {...pictureSrc(f.picture.url, GRID_SIZES)} alt={f.picture.alt ?? f.title} loading="lazy" decoding="async" />;
  if (f.swatches?.length) {
    return (
      <div className="board-grid-swatches">
        {f.swatches.map((s, i) => <i key={`${s.hex}-${i}`} style={{ '--c': s.hex, '--w': s.weight } as CSSProperties} />)}
      </div>
    );
  }
  return <div className="board-grid-stmt">{f.statement ?? f.idea ?? f.title}</div>;
}

function Tile({ card, onVote, onOpen }: { card: GridCard; onVote: BoardGridProps['onVote']; onOpen: BoardGridProps['onOpen'] }): ReactElement {
  const title = card.face?.title ?? card.placeholder?.title ?? '';
  return (
    <article data-card={card.id} {...(card.chip ? { 'data-tone': card.chip.tone } : {})} className={cn('board-grid-tile', card.placeholder && 'is-ph')} style={card.chip ? ({ '--c': GRID_COLOR[card.chip.tone] } as CSSProperties) : undefined}>
      {card.placeholder ? (
        <div className="board-grid-media"><Media card={card} /></div>
      ) : (
        <Pressable type="button" className="board-grid-media" aria-label={`Open card ${card.n ?? ''} in the cards: ${title}`} onClick={() => onOpen(card.id)}>
          <Media card={card} />
        </Pressable>
      )}
      <div className="board-grid-body">
        <div className="board-grid-meta">
          {card.n !== null ? <span className="board-grid-n">{`#${card.n}`}</span> : null}
          {card.chip ? <span className="board-grid-chip" data-tone={card.chip.tone}>{card.chip.label}</span> : null}
          {card.round ? <span className="board-grid-round">{card.round}</span> : null}
        </div>
        {card.face && (card.face.kind !== 'statement' || card.face.statement) ? <h4 className="board-grid-title">{title}</h4> : null}
        {card.answers.length ? (
          <div className="board-grid-votes" role="group" aria-label={`Vote on card ${card.n ?? ''}`}>
            {card.answers.map((a) => (
              <Pressable key={a.value} type="button" className="board-grid-vb" data-tone={a.tone} aria-pressed={card.vote === a.value} style={{ '--c': GRID_COLOR[a.tone] } as CSSProperties} onClick={() => onVote(card.id, a.value)}>
                {a.label}
              </Pressable>
            ))}
          </div>
        ) : null}
        {card.note ? <p className="board-grid-note">{card.note}</p> : null}
        {card.call ? <p className={cn('board-grid-call', card.call.hit && 'is-hit')}>{card.call.text}</p> : null}
      </div>
    </article>
  );
}

export function BoardGrid({ view, filters, onFilters, onVote, onOpen, onResults, rail, overlay, banner }: BoardGridProps): ReactElement {
  const share = view.progress.total ? view.progress.done / view.progress.total : 0;
  return (
    <div data-slot="board-grid" className="board-grid">
      <div className="board-grid-bar">
        <b className="board-grid-name">{view.title}</b>
        <span className="board-grid-prog">
          <span className="board-grid-meter" role="img" aria-label={view.progress.text} style={{ '--p': share } as CSSProperties} />
          <span>{view.progress.text}</span>
        </span>
        <nav className="board-grid-toc" aria-label="Sections">
          {view.toc.map((t) => (
            <a key={t.id} href={`#sec-${t.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`sec-${t.id}`)?.scrollIntoView({ block: 'start' }); }}>
              {t.label}
              {t.count ? <span>{t.count}</span> : null}
            </a>
          ))}
        </nav>
        <Pressable type="button" className="board-grid-btn" aria-pressed={filters.unrated} onClick={() => onFilters({ ...filters, unrated: !filters.unrated })}>Unrated only</Pressable>
        <select className="board-grid-btn" aria-label="Card type" value={filters.judge} onChange={(e) => onFilters({ ...filters, judge: e.target.value })}>
          {view.judges.map((j) => <option key={j.value} value={j.value}>{j.label}</option>)}
        </select>
        {view.rounds ? (
          <Pressable type="button" className="board-grid-btn" aria-pressed={filters.allRounds} onClick={() => onFilters({ ...filters, allRounds: !filters.allRounds })}>
            {filters.allRounds ? 'All rounds shown' : 'Show all rounds'}
          </Pressable>
        ) : null}
        <Pressable type="button" className="board-grid-btn" onClick={onResults}>Results</Pressable>
      </div>
      {banner ? (
        <div className="board-grid-banner" role="status">
          <span>{banner.text}</span>
          {banner.action ? <Pressable type="button" className="board-grid-banner-btn" onClick={banner.action.onPress}>{banner.action.label}</Pressable> : null}
        </div>
      ) : null}
      {view.sections.map((s) => (
        <section key={s.id} id={`sec-${s.id}`} className="board-grid-sec" aria-label={s.kicker ?? s.title}>
          <div className="board-grid-sec-h">
            <div>
              {s.kicker ? <span>{s.kicker}</span> : null}
              <h2>{s.title}</h2>
            </div>
            {s.lead ? <p>{s.lead}</p> : null}
          </div>
          {s.families.map((f) => (
            <div key={f.id} className="board-grid-fam">
              <div className="board-grid-fam-h">
                <h3>
                  {f.name}
                  {f.count ? <span>{f.count}</span> : null}
                </h3>
                {f.anti || f.why ? <p>{[f.anti, f.why].filter(Boolean).join(' ')}</p> : null}
              </div>
              <div className={cn('board-grid-cards', f.wide && 'is-wide')}>
                {f.cards.map((c) => <Tile key={c.id} card={c} onVote={onVote} onOpen={onOpen} />)}
              </div>
            </div>
          ))}
        </section>
      ))}
      {!view.sections.length ? <p className="board-grid-empty">No cards match these filters.</p> : null}
      {rail ? <div className="board-rail board-grid-rail">{rail}</div> : null}
      {overlay}
    </div>
  );
}
