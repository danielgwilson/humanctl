import { Button } from '../../src/primitives/button';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const two = (
  <div className="grid grid-cols-2 gap-8">
    <Button variant="fill" onClick={noop}>Ship tonight</Button>
    <Button variant="gray" onClick={noop}>Wait for Monday</Button>
  </div>
);

const entry: CatalogEntry = {
  item: 'button',
  summary: 'An answer button: the accent fill for the default answer, gray for the rest, and the board drawer\'s answer in its color. shadcn base-nova button on Base UI, restyled.',
  props: [
    { name: 'children', type: 'ReactNode', description: 'The label.' },
    { name: 'glyph', type: 'GlyphName', description: 'A glyph before the label (a board answer\'s check, cross or dash).' },
    { name: 'type', type: '"button" | "submit"', description: '"button" by default.' },
    { name: 'variant', type: '"fill" | "gray" | "answer"', description: 'fill is the default answer in the accent; gray the others; answer a board answer in its color.' },
    { name: 'size', type: '"default" | "answer" | "answerCompact"', description: 'default is 50 px tall; answer 56; answerCompact for four answers in a row.' },
    { name: 'width', type: '"auto" | "full"', description: 'auto is the label\'s width; full fills the container.' },
    { name: 'clip', type: 'boolean', description: 'Clips what a host puts inside the button (the handoff\'s countdown fill).' },
    { name: 'detail', type: 'string', description: 'A second line under the label: the option\'s description.' },
    { name: 'tone', type: '"love" | "yes" | "mixed" | "no" | "tint"', description: 'The answer color for variant answer.' },
    { name: 'pressed', type: 'boolean', description: 'A chosen board answer: solid.' },
    { name: 'disabled', type: 'boolean', description: 'Dimmed to 40 percent and not tappable.' },
    { name: 'shortcut', type: 'string', description: 'The key the page binds, announced as aria-keyshortcuts.' },
    { name: 'onClick', type: '() => void', description: 'The answer.' },
  ],
  usage: '<Button variant="fill" shortcut="1" onClick={() => answer("ship")}>Ship tonight</Button>',
  states: [
    { id: 'default', title: 'Two answers, the first filled', frame: 'column', render: () => <div className="p-gutter">{two}</div> },
    { id: 'pressed', title: 'Pressed', frame: 'column', render: () => <div className="p-gutter">{two}</div>, force: { selector: '[data-slot="button"]', pseudo: ['active'] } },
    { id: 'focus', title: 'Keyboard focus', frame: 'column', render: () => <div className="p-gutter">{two}</div>, force: { selector: '[data-slot="button"]', pseudo: ['focus-visible'] } },
    { id: 'disabled', title: 'Sending', frame: 'column', render: () => <div className="grid p-gutter"><Button variant="gray" disabled>Sending</Button></div> },
    {
      id: 'detail',
      title: 'With descriptions, stacked',
      frame: 'column',
      render: () => (
        <div className="grid gap-8 p-gutter">
          <Button variant="gray" detail="As today" onClick={noop}>No deposit</Button>
          <Button variant="fill" detail="Taken off the class price" onClick={noop}>$25 deposit</Button>
          <Button variant="gray" detail="Refunds up to 48 hours before" onClick={noop}>Pay in full</Button>
        </div>
      ),
    },
    {
      id: 'long',
      title: 'Long label',
      frame: 'column',
      render: () => (
        <div className="grid grid-cols-2 gap-8 p-gutter">
          <Button variant="fill" onClick={noop}>Ship it to every tester tonight before the storm</Button>
          <Button variant="gray" onClick={noop}>Wait</Button>
        </div>
      ),
    },
    {
      id: 'answer',
      title: 'Board answers, one chosen',
      frame: 'column',
      render: () => (
        <div className="grid grid-cols-3 gap-8 p-gutter">
          <Button variant="answer" size="answer" tone="no" glyph="answerNo" onClick={noop}>No</Button>
          <Button variant="answer" size="answer" tone="mixed" glyph="answerMixed" onClick={noop}>Maybe</Button>
          <Button variant="answer" size="answer" tone="yes" glyph="answerYes" pressed onClick={noop}>Love</Button>
        </div>
      ),
    },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => <div className="p-gutter">{two}</div>, reducedMotion: true },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-light/item-ask.png', 'phone-956-light/deck-details.png'],
};
export default entry;
