import { useState, type ReactElement } from 'react';
import { BoardCard } from '../../src/blocks/board-card';
import type { BoardAnswer, BoardCardData } from '../../src/lib/board-types';
import { cloudPair, cloudPins, fourAnswers, htmlCard, htmlTallCard, longClaim, paletteCard, pairStack, pickAnswers, pictureStack, statementStack, tallCapture, tallClip, threeAnswers, wideCapture } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const box = (el: ReactElement) => <div className="cat-board-box">{el}</div>;

/** A stack that moves on after each answer, and counts what happened in data attributes the key tests read. */
function Live({ cards, answers }: { cards: BoardCardData[]; answers: BoardAnswer[] }): ReactElement {
  const [i, setI] = useState(0);
  const [opened, setOpened] = useState(0);
  const [pictures, setPictures] = useState(0);
  return (
    <div className="cat-board-box" data-answered={i} data-opened={opened} data-pictures={pictures}>
      <BoardCard
        cards={cards.slice(i % cards.length).concat(cards.slice(0, i % cards.length))}
        answers={answers}
        onAnswer={() => setI(i + 1)}
        onOpenDetails={() => setOpened(opened + 1)}
        onOpenPicture={() => setPictures(pictures + 1)}
      />
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'board-card',
  summary: 'The card stack: the top card follows the finger, tilts, says its answer, ticks at the commit line and flies out or springs back. A tap opens the details; arrow keys answer.',
  props: [
    { name: 'cards', type: 'BoardCardData[]', description: 'The top card first, then up to two under it.' },
    { name: 'answers', type: 'BoardAnswer[]', description: 'The board\'s three or four answers.' },
    { name: 'onAnswer', type: '(dir) => void', description: 'A card was answered.' },
    { name: 'onOpenDetails', type: '() => void', description: 'A tap or Enter.' },
    { name: 'onOpenPicture', type: '() => void', description: 'The round button on a picture.' },
    { name: 'onDragChange', type: '(drag) => void', description: 'Where the held card is, for the controls.' },
    { name: 'request', type: '{ dir, id }', description: 'A control asks the card to answer through the same path.' },
    { name: 'pose', type: '{ x, y }', description: 'A fixed held pose, for the catalog.' },
    { name: 'pins', type: '{ marks, active?, onDrop, onOpen }', description: 'Pins on the top picture: with Pin a comment on, one tap drops one; hold one to move it, tap one for its note.' },
    { name: 'chip', type: 'BoardAnswer', description: 'The answer the top card holds, worn top right.' },
    { name: 'enter', type: '{ from, id }', description: 'Rewind brought the card back: it comes in from that side.' },
    { name: 'answered', type: 'boolean', description: 'The top card holds an answer: its arrows are the page\'s.' },
    { name: 'canPrevious', type: 'boolean', description: 'A left swipe on this answered card has a previous card to show.' },
    { name: 'onShape', type: '(aspect) => void', description: 'The top picture\'s height over width, once loaded.' },
    { name: 'hint', type: '{ id, onHint, ms? }', description: 'Show the answers\' words at the card\'s edges for this card, where its text leaves room, for ms (4.5 s).' },
    { name: 'ahead', type: 'string[]', description: 'Picture addresses of the cards after the three drawn: fetched at low priority so they are cached when their turn comes.' },
  ],
  usage: '<BoardCard cards={next3} answers={answers} onAnswer={vote} onOpenDetails={openDrawer} onDragChange={setDrag} />',
  states: [
    { id: 'statement', title: 'A statement, two cards under it', frame: 'inline', render: () => box(<BoardCard cards={statementStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'picture', title: 'A picture', frame: 'inline', render: () => box(<BoardCard cards={pictureStack} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} onOpenPicture={noop} />) },
    { id: 'pair-words', title: 'A or B in words', frame: 'inline', render: () => box(<BoardCard cards={pairStack} answers={pickAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'pair-pictures', title: 'A or B in pictures', frame: 'inline', render: () => box(<BoardCard cards={[cloudPair, ...statementStack]} answers={pickAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'pair-held', title: 'A or B held toward A', frame: 'inline', render: () => box(<BoardCard cards={pairStack} answers={pickAnswers} onAnswer={noop} onOpenDetails={noop} pose={{ x: 130, y: 0 }} />) },
    { id: 'pins', title: 'A picture with two pins, pin 2\'s note open', frame: 'inline', render: () => box(<BoardCard cards={pictureStack} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} pins={{ marks: cloudPins, active: 2, onDrop: noop, onOpen: noop }} />) },
    { id: 'long-claim', title: 'A long statement steps down until it fits', frame: 'inline', render: () => box(<BoardCard cards={[longClaim, ...statementStack]} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'tall-clip', title: 'A tall clip: it fills a phone card, and from 600 px shows whole over its blurred poster', frame: 'inline', render: () => box(<BoardCard cards={[tallClip, ...pictureStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'tall', title: 'A tall capture fills the card', frame: 'inline', render: () => box(<BoardCard cards={[tallCapture, ...pictureStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'wide', title: 'A wide capture sits whole on its blurred color', frame: 'inline', render: () => box(<BoardCard cards={[wideCapture, ...pictureStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'html', title: 'Agent HTML in its sandboxed frame', frame: 'inline', render: () => box(<BoardCard cards={[htmlCard, ...statementStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'html-tall', title: 'A portrait agent card in a phone-height frame', frame: 'inline', render: () => box(<BoardCard cards={[htmlTallCard, ...statementStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'html-short', title: 'The portrait card in a shorter frame: height sets its width', frame: 'inline', render: () => <div className="cat-board-box" style={{ height: 560 }}><BoardCard cards={[htmlTallCard, ...statementStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} /></div> },
    { id: 'palette', title: 'A palette as bands', frame: 'inline', render: () => box(<BoardCard cards={[paletteCard, ...statementStack]} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} />) },
    { id: 'hint', title: 'The four-answer hint on a picture', frame: 'inline', render: () => box(<BoardCard cards={pictureStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} hint={{ id: pictureStack[0]!.id, onHint: noop, ms: Infinity }} />) },
    { id: 'chip', title: 'A card back on Rewind, wearing its answer', frame: 'inline', render: () => box(<BoardCard cards={statementStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} chip={fourAnswers[2]!} answered />) },
    { id: 'chip-picture', title: 'A picture card wearing its answer', frame: 'inline', render: () => box(<BoardCard cards={pictureStack} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} chip={threeAnswers[1]!} answered />) },
    { id: 'held-right', title: 'Held halfway to Like', frame: 'inline', render: () => box(<BoardCard cards={statementStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} pose={{ x: 60, y: 8 }} />) },
    { id: 'armed-up', title: 'Past the line toward Love', frame: 'inline', render: () => box(<BoardCard cards={statementStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} pose={{ x: 6, y: -130 }} />) },
    { id: 'armed-left', title: 'Past the line toward No', frame: 'inline', render: () => box(<BoardCard cards={pictureStack} answers={threeAnswers} onAnswer={noop} onOpenDetails={noop} pose={{ x: -130, y: 4 }} />) },
    { id: 'advances', title: 'Moves to the next card after each answer', frame: 'inline', render: () => <Live cards={statementStack} answers={fourAnswers} /> },
    { id: 'picture-live', title: 'A picture card that counts its answers and opens', frame: 'inline', render: () => <Live cards={pictureStack} answers={threeAnswers} /> },
    { id: 'focus', title: 'Keyboard focus', frame: 'inline', render: () => box(<BoardCard cards={statementStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} />), force: { selector: '[data-slot="board-card"] [data-depth="0"]', pseudo: ['focus-visible'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'inline', render: () => box(<BoardCard cards={statementStack} answers={fourAnswers} onAnswer={noop} onOpenDetails={noop} />), reducedMotion: true },
  ],
  reference: ['phone-956-light/deck-four.png', 'phone-956-light/deck-picture.png', 'phone-956-light/deck-drag-mid.png'],
};
export default entry;
