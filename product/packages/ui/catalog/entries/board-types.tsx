import type { ReactElement } from 'react';
import { Glyph } from '../../src/icons/glyph';
import { ANSWER_COLOR, answerGlyph, type BoardTone } from '../../src/lib/board-types';
import type { CatalogEntry } from '../types';

function Tones(): ReactElement {
  return (
    <div className="cat-glyphs">
      {(Object.keys(ANSWER_COLOR) as BoardTone[]).map((t) => (
        <div key={t} className="cat-glyph">
          <span style={{ color: ANSWER_COLOR[t] }}><Glyph name={answerGlyph({ tone: t, dir: 'right' })} className="size-glyph-large" /></span>
          <code>{t}</code>
        </div>
      ))}
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'board-types',
  summary: 'The card and answer shapes the board blocks draw, and each answer tone\'s glyph and color; a pick shows its letter or an arrow toward its side. packages/board fills them from the board JSON.',
  props: [
    { name: 'BoardAnswer', type: '{ dir, label, tone, letter? }', description: 'One answer: its swipe direction, word and tone, and a pick\'s letter.' },
    { name: 'BoardCardData', type: 'interface', description: 'A card: number, section, kind (statement, image or pair), title, prompt, picture, the pair\'s two sides, about.' },
  ],
  usage: "import type { BoardAnswer } from '@humanctl/ui/lib/board-types';",
  states: [{ id: 'tones', title: 'Answer tones', frame: 'inline', render: () => <Tones /> }],
  reference: [],
};
export default entry;
