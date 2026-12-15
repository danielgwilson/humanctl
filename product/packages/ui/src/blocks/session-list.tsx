// Group sessions reported by `humanctl sessions push` by machine. Show its name, counts and last report,
// marked stale after three hours. Each row gives the session title, state, repository, age, context usage
// and spend. The screen controls sorting and truncation.
import type { CSSProperties, ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import type { Hue } from '../lib/post-types';

export type SessionState = 'need' | 'work' | 'block' | 'done' | 'idle';

export interface SessionListRow {
  key: string;
  state: SessionState;
  /** The session's title, or its harness and short id when the machine sent no titles. */
  title: string;
  /** "needs input · ~/code/kiln · 5m · 41% · $1.50". */
  facts: string;
}

export interface SessionListMachine {
  host: string;
  /** The alias, else the short host name. */
  name: string;
  kind: 'laptop' | 'cloud';
  hue: Hue;
  /** "digest 5m", or "digest 4h ago, stale" (the old line's words). */
  when: string;
  stale: boolean;
  /** "1 need · 3 working · 12 sessions". */
  counts: string;
  sessions: SessionListRow[];
}

export interface SessionListProps {
  /** "8 working across 2 machines", over the groups (the old page's header line). */
  summary?: string;
  machines: SessionListMachine[];
}

// The old page's state colors, as today's system colors: amber, green, red, blue and gray.
const STATE_COLOR: Record<SessionState, string> = {
  need: 'var(--color-system-orange)',
  work: 'var(--color-system-green)',
  block: 'var(--color-system-red)',
  done: 'var(--color-system-cyan)',
  idle: 'var(--color-system-graphite)',
};

export function SessionList({ summary, machines }: SessionListProps): ReactElement {
  return (
    <div data-slot="session-list">
      {summary ? <p className="px-gutter pt-8 type-footnote text-label-secondary tabular-nums">{summary}</p> : null}
      {machines.map((m) => (
        <section key={m.host} aria-label={`Sessions on ${m.name}`} className="mt-24 first:mt-8">
          <header className="flex flex-wrap items-baseline gap-x-12 gap-y-2 px-gutter pb-8">
            <h2 className="session-list-machine type-headline" style={{ '--hue': `var(--color-project-${m.hue})` } as CSSProperties} title={m.host}>
              <Glyph name={m.kind} className="mr-4 inline-block size-glyph-small" />
              {m.name}
            </h2>
            <span className={m.stale ? 'type-footnote text-status-alert' : 'type-footnote text-label-secondary'}>{m.when}</span>
            <span className="type-footnote text-label-secondary tabular-nums">{m.counts}</span>
          </header>
          {m.sessions.length ? (
            <div className="squircle relative mx-gutter overflow-hidden rounded-control bg-bg-grouped">
              {m.sessions.map((s) => (
                <div key={s.key} className="relative px-row-inset py-row-padding-y not-first:hairline-t hairline-start-row-inset">
                  <p className="flex min-w-0 items-center gap-8 type-subheadline">
                    <span aria-hidden="true" className="size-session-dot flex-none rounded-full" style={{ background: STATE_COLOR[s.state] }} />
                    <span className="min-w-0 truncate">{s.title}</span>
                  </p>
                  <p className="mt-2 truncate type-footnote text-label-secondary tabular-nums">{s.facts}</p>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
