// Results slides over the board. Switch between answers and predictions with a segmented control.
// Tap a row to return to that card. Predictions stay sealed until the user reveals them here or
// on the end screen.
import type { CSSProperties, ReactElement } from 'react';
import { Glyph } from '../icons/glyph';
import { NavBar } from '../ios/nav-bar';
import { Button } from '../primitives/button';
import { SegmentedControl } from '../primitives/segmented-control';
import { Switch } from '../primitives/switch';
import { cn } from '../lib/cn';
import { ANSWER_COLOR, type BoardTone } from '../lib/board-types';
import { Pressable } from '../primitives/pressable';

export interface BoardResultsAnswer { label: string; tone: BoardTone }

export interface BoardResultsProps {
  open: boolean;
  onClose: () => void;
  /** Which segment shows; the predictions' segment only when the round has predictions. */
  segment: 'answers' | 'calls';
  onSegment: (s: 'answers' | 'calls') => void;
  /** "Claude's predictions"; null when the round has none (the control then hides). */
  predictionsLabel: string | null;
  answers: { heading: string; rows: Array<{ id: string; n: number | null; title: string; pins: number; answer: BoardResultsAnswer | null }> };
  calls?:
    | { sealed: true; text: string; button: string; onShow: () => void }
    | { sealed: false; figures: Array<{ value: string; words: string }>; empty?: string; agent: string; rows: BoardResultsCallRow[] };
  onJump: (id: string) => void;
  /** Under the predictions: show each one after its answer (a setting, off by default; engine dEachRow :3845). */
  each?: { on: boolean; onChange: (on: boolean) => void; text: string };
  /** Inside a frame (the catalog) it fills its parent instead of the window. */
  contained?: boolean;
}

function Word({ a }: { a: BoardResultsAnswer }): ReactElement {
  return <b style={{ '--c': ANSWER_COLOR[a.tone] } as CSSProperties}>{a.label}</b>;
}

/** Place a single prediction beside the vote. For multiple agents, show one row per agent with a check for
 *  a match and an explanation underneath. */
export interface BoardResultsCallRow {
  id: string; n: number | null; title: string; you: BoardResultsAnswer; same: boolean; why?: string;
  agentAnswer?: BoardResultsAnswer;
  agents?: Array<{ name: string; answer: BoardResultsAnswer; same: boolean; why?: string }>;
}

export function BoardResults({ open, onClose, segment, onSegment, predictionsLabel, answers, calls, onJump, each, contained = false }: BoardResultsProps): ReactElement {
  const seg = predictionsLabel ? segment : 'answers';
  return (
    <section data-slot="board-results" aria-labelledby="board-results-title" aria-hidden={!open} inert={!open} className={cn('board-results', contained ? 'absolute' : 'fixed', open && 'is-in')}>
      <div className="board-results-top">
        <NavBar title="Results" back={{ label: 'Cards', onClick: onClose }} />
        <span id="board-results-title" className="sr-only">Results</span>
        {predictionsLabel ? (
          <div className="board-results-seg">
            <SegmentedControl label="Results" value={seg} onChange={(v) => onSegment(v === 'calls' ? 'calls' : 'answers')} segments={[{ id: 'answers', label: 'Your answers' }, { id: 'calls', label: predictionsLabel }]} />
          </div>
        ) : null}
      </div>
      <div className="board-results-c" role="tabpanel" aria-label={seg === 'calls' ? (predictionsLabel ?? '') : 'Your answers'}>
        {seg === 'answers' ? (
          <>
            <p className="board-results-h">{answers.heading}</p>
            {answers.rows.length ? (
              <div className="board-results-list">
                {answers.rows.map((r) => (
                  <Pressable key={r.id} type="button" className="board-results-row" onClick={() => onJump(r.id)}>
                    <span className="board-results-n">{`#${r.n ?? ''}`}</span>
                    <span className="board-results-t">{r.title}</span>
                    {r.pins ? (
                      <span className="board-results-pins">
                        <Glyph name="pin" className="board-results-pin" />
                        {r.pins}
                        <span className="sr-only">{r.pins === 1 ? ' pin' : ' pins'}</span>
                      </span>
                    ) : null}
                    <span className="board-results-a" style={r.answer ? ({ '--c': ANSWER_COLOR[r.answer.tone] } as CSSProperties) : undefined}>{r.answer ? r.answer.label : 'No answer'}</span>
                    <Glyph name="chev" className="board-results-ch" />
                  </Pressable>
                ))}
              </div>
            ) : <p className="board-results-p">No cards here.</p>}
          </>
        ) : calls?.sealed ? (
          <>
            <p className="board-results-p">{calls.text}</p>
            <Button variant="fill" width="full" onClick={calls.onShow}>{calls.button}</Button>
          </>
        ) : calls ? (
          <>
            <div className="board-results-fig" style={{ '--n': Math.min(4, calls.figures.length) } as CSSProperties}>
              {calls.figures.map((f) => (
                <div key={f.words}>
                  <b>{f.value}</b>
                  <span>{f.words}</span>
                </div>
              ))}
            </div>
            {calls.empty ? <p className="board-results-p">{calls.empty}</p> : (
              <div className="board-results-list">
                {calls.rows.map((r) => (
                  <Pressable key={r.id} type="button" className="board-results-row is-call" onClick={() => onJump(r.id)}>
                    <span className="board-results-l1">
                      <span className="board-results-n">{`#${r.n ?? ''}`}</span>
                      <span className="board-results-t">{r.title}</span>
                      {r.same ? (
                        <>
                          <Glyph name="check" className="board-results-ok" />
                          <span className="sr-only">{`Same as ${calls.agent}`}</span>
                        </>
                      ) : null}
                    </span>
                    <span className="board-results-vs">
                      {'You: '}
                      <Word a={r.you} />
                      {r.agentAnswer ? (
                        <>
                          {` · ${calls.agent}: `}
                          <Word a={r.agentAnswer} />
                        </>
                      ) : null}
                    </span>
                    {r.why ? <span className="board-results-why">{r.why}</span> : null}
                    {r.agents?.map((x) => (
                      <span key={x.name} className="board-results-agent">
                        <span className="board-results-vs">
                          {`${x.name}: `}
                          <Word a={x.answer} />
                          {x.same ? (
                            <>
                              <Glyph name="check" className="board-results-ok is-in" />
                              <span className="sr-only">the same</span>
                            </>
                          ) : null}
                        </span>
                        {x.why ? <span className="board-results-why is-short">{x.why}</span> : null}
                      </span>
                    ))}
                  </Pressable>
                ))}
              </div>
            )}
          </>
        ) : null}
        {seg === 'calls' && each ? (
          <div className="board-results-set">
            <div className="board-results-sw">
              <span>Show the prediction after each answer</span>
              <Switch checked={each.on} onCheckedChange={each.onChange} label="Show the prediction after each answer" />
            </div>
            <p>{each.text}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
