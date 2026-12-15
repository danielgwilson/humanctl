// A diff block: a summary row when there is more than one file, one row per file with its folder in gray, its
// name in bold and its counts in green and red, each opening to its lines, and a row that opens them all
// (lib/hub-diff-page.ts:27-63, diffHtml :87-118). In the feed every file starts closed; on the open post the
// first files start open while their lines stay under 80.
import { useState, type ReactElement } from 'react';
import { GroupedList } from '../ios/grouped-list';
import { Glyph } from '../icons/glyph';
import { cn } from '../lib/cn';
import type { DiffBlock } from '../lib/post-types';
import { parseDiff, type DiffFile, type ParsedDiff } from './post-diff-parse';
import { Pressable } from '../primitives/pressable';

export const DIFF_OPEN_LINES = 80;
const STATE: Record<NonNullable<DiffFile['state']>, string> = { new: 'new file', deleted: 'deleted', renamed: 'renamed', binary: 'binary' };
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const linesOf = (f: DiffFile): number => f.hunks.reduce((n, h) => n + h.lines.length, 0);

function startOpen(d: ParsedDiff, open: boolean): Set<number> {
  const s = new Set<number>();
  if (!open) return s;
  let n = 0;
  d.files.forEach((f, i) => {
    n += linesOf(f);
    if (i === 0 || n <= DIFF_OPEN_LINES) s.add(i);
  });
  return s;
}

function Counts({ added, removed }: { added: number; removed: number }): ReactElement {
  return (
    <span className="diff-count ml-auto flex flex-none gap-8 tabular-nums">
      {added ? <b className="text-diff-added-text">{`+${added}`}</b> : null}
      {removed ? <b className="text-diff-removed-text">{`−${removed}`}</b> : null}
    </span>
  );
}

function Lines({ file }: { file: DiffFile }): ReactElement | null {
  const rows: ReactElement[] = [];
  if (file.state === 'binary' && !file.hunks.length) rows.push(<div key="bin" className="diff-line is-note">Binary file, not shown</div>);
  file.hunks.forEach((h, hi) => {
    rows.push(
      <div key={`h${hi}`} className="diff-hunk">
        <span className="flex-none">{`Line ${h.new}`}</span>
        {h.ctx ? <code className="diff-hunk-context min-w-0 truncate">{h.ctx}</code> : null}
      </div>,
    );
    let o = h.old;
    let nn = h.new;
    h.lines.forEach((l, li) => {
      const c = l[0];
      const no = c === '-' ? o : nn;
      if (c !== '+') o += 1;
      if (c !== '-') nn += 1;
      rows.push(
        <div key={`h${hi}l${li}`} data-n={no} className={cn('diff-line', c === '+' && 'is-added', c === '-' && 'is-removed')}>
          {l.slice(1)}
        </div>,
      );
    });
  });
  if (!rows.length) return null;
  return (
    <div className="diff-scroll">
      <div className="diff-wide">{rows}</div>
    </div>
  );
}

export interface PostDiffProps {
  block: DiffBlock;
  /** On the open post the first files start open. */
  open?: boolean;
}

export function PostDiff({ block, open = false }: PostDiffProps): ReactElement | null {
  const d = parseDiff(block.text);
  const [shown, setShown] = useState<Set<number>>(() => (d ? startOpen(d, open) : new Set()));
  if (!d) return null;
  const total = d.files.reduce((n, f) => n + linesOf(f), 0);
  const all = shown.size >= d.files.length;
  const toggle = (i: number): void => {
    const next = new Set(shown);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setShown(next);
  };
  const more = all ? 'Show less' : `${shown.size ? 'Show all ' : 'Show '}${plural(total, 'line', 'lines')}`;
  return (
    <GroupedList label={`Diff, ${plural(d.files.length, 'file', 'files')}, ${d.added} added, ${d.removed} removed`}>
      {d.files.length > 1 ? (
        <div className="diff-row min-h-row-compact text-label-secondary">
          <span>{plural(d.files.length, 'file', 'files')}</span>
          <Counts added={d.added} removed={d.removed} />
        </div>
      ) : null}
      {d.files.map((f, i) => {
        const cut = f.path.lastIndexOf('/') + 1;
        const on = shown.has(i);
        return (
          <div key={`${f.path}${i}`} className="diff-file">
            <Pressable type="button" aria-expanded={on} onClick={() => toggle(i)} className="diff-row min-h-tap-target w-full text-left pointer-hover:bg-fill-default">
              <span className="flex min-w-0 flex-1 whitespace-nowrap type-mono">
                <span className="min-w-0 truncate text-label-secondary">{f.path.slice(0, cut)}</span>
                <b className="max-w-full flex-none truncate font-semibold">{f.path.slice(cut) || 'Changes'}</b>
              </span>
              {f.state ? <i className="flex-none type-footnote not-italic text-label-secondary">{STATE[f.state]}</i> : null}
              <Counts added={f.added} removed={f.removed} />
            </Pressable>
            <div className={cn('diff-fold', on && 'is-open')}>
              <div>{on ? <Lines file={f} /> : null}</div>
            </div>
          </div>
        );
      })}
      {d.cut ? <div className="diff-line is-note">The diff continues past what a post holds.</div> : null}
      {total ? (
        <Pressable
          type="button"
          aria-expanded={all}
          onClick={() => setShown(all ? new Set() : new Set(d.files.map((_, i) => i)))}
          className="relative flex min-h-tap-target w-full items-center justify-between gap-10 px-row-inset text-left type-subheadline text-tint-text hairline-t hairline-start-row-inset pointer-hover:bg-fill-default"
        >
          <span>{more}</span>
          <Glyph name="chev" className={cn('size-glyph-mini flex-none text-label-tertiary transition-push-open', all ? '-rotate-90' : 'rotate-90')} />
        </Pressable>
      ) : null}
    </GroupedList>
  );
}
