import { BoardDetails } from '../../src/blocks/board-details';
import { buttonWords, claimWithTitle, cloudFull, cloudPins, cloudStructured, cloudThree, fourAnswers, giftCards, htmlCard, moreWithDetails, moreWithPraise, paletteCard, pickAnswers, threeAnswers } from '../fixtures/board';
import type { CatalogEntry } from '../types';
import { Controlled, noop } from './kit';

const entry: CatalogEntry = {
  item: 'board-details',
  summary: 'A card\'s details in the drawer: where it sits, its title, what to judge, the picture, what to read, then the comment bar and the answers. A panel beside the card from 1000 px.',
  props: [
    { name: 'open', type: 'boolean', description: 'Shown.' },
    { name: 'onOpenChange', type: '(open) => void', description: 'Closed by swipe, Escape or the button.' },
    { name: 'card', type: 'BoardCardData', description: 'The card.' },
    { name: 'answers', type: 'BoardAnswer[]', description: 'The answers, listed left to right.' },
    { name: 'chosen', type: 'BoardDir', description: 'The answer the card holds.' },
    { name: 'onAnswer', type: '(dir) => void', description: 'An answer.' },
    { name: 'comment', type: '{ value, onChange, onSend, earlier? }', description: 'Send adds a top-level comment. An earlier unsent draft can be restored when the footer is empty.' },
    { name: 'onOpenPicture', type: '() => void', description: 'See the picture whole.' },
    { name: 'presentation', type: '"auto" | "sheet" | "panel"', description: 'As Sheet.' },
    { name: 'pins', type: 'BoardCardPins', description: 'The card’s markers and comment thread. Supply onEdit and edit to replace a comment with its editor and hide the footer field.' },
    { name: 'pinNote', type: 'ReactNode', description: 'A pin\'s note bar opened from the drawer, drawn inside it.' },
    { name: 'noteFocus', type: 'number', description: 'Changes when the page asks for the cursor in the comment bar.' },
    { name: 'predictions', type: '{ text, why? }[]', description: 'The card\'s predictions once shown: a line per agent with its reason.' },
    { name: 'cover', type: '{ on, onToggle }', description: 'A picture card offers Make this the cover or, when selected, Remove as cover.' },
  ],
  usage: '<BoardDetails open={open} onOpenChange={setOpen} card={card} answers={answers} onAnswer={answer} comment={{ value: note, onChange: setNote, onSend: noop }} />',
  states: [
    { id: 'picture', title: 'A picture card', frame: 'screen', render: () => <Controlled initial="">{(v, set) => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: v, onChange: set, onSend: noop }} onOpenPicture={noop} />}</Controlled> },
    { id: 'cover', title: 'Make this picture the cover', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" cover={{ on: false, onToggle: noop }} /> },
    { id: 'cover-on', title: 'Remove the selected cover', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" cover={{ on: true, onToggle: noop }} /> },
    { id: 'pick', title: 'A or B, A chosen: both sides', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={buttonWords} answers={pickAnswers} chosen="right" onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'html', title: 'An agent HTML card: its page at its own shape', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={htmlCard} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'palette', title: 'A palette card: its bands, tall', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={paletteCard} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'pins', title: 'A picture with its pins listed', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" pins={{ marks: cloudPins, onDrop: noop, onOpen: noop }} /> },
    { id: 'pins-none', title: 'A picture with no pins: the hint', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" pins={{ marks: [], onDrop: noop, onOpen: noop }} /> },
    { id: 'everything', title: 'Every detail the agent wrote', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={cloudFull} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} onOpenPicture={noop} presentation="sheet" /> },
    { id: 'everything-panel', title: 'Every detail, in the panel', frame: 'screen', devices: ['laptop'], render: () => <BoardDetails open onOpenChange={noop} card={cloudFull} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="panel" /> },
    { id: 'structured', title: 'A summary, fields and bullets in expandable sections', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={cloudStructured} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'structured-panel', title: 'Structured description in the side panel', frame: 'screen', devices: ['laptop'], render: () => <BoardDetails open onOpenChange={noop} card={cloudStructured} answers={threeAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="panel" /> },
    { id: 'more-only', title: 'More opens automatically as the only section', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={giftCards} answers={fourAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'more-details', title: 'More stays closed alongside Details', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={moreWithDetails} answers={fourAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'more-praise', title: 'More stays closed alongside praise', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={moreWithPraise} answers={fourAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'claim', title: 'A claim with its own title under it', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={claimWithTitle} answers={fourAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" /> },
    { id: 'chosen', title: 'A statement with its answer', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={giftCards} answers={fourAnswers} chosen="up" onAnswer={noop} comment={{ value: "Only if it links to the shop.", onChange: noop, onSend: noop }} /> },
    { id: 'predictions', title: 'An answered card once the predictions show: a line per agent', frame: 'screen', render: () => <BoardDetails open onOpenChange={noop} card={giftCards} answers={fourAnswers} chosen="up" onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="sheet" predictions={[{ text: 'Claude’s prediction: Like · one step from you', why: 'You picked the practical gift on the last board.' }, { text: 'Codex’s prediction: Love · same as you' }]} /> },
    { id: 'panel', title: 'Panel beside the card', frame: 'screen', devices: ['laptop'], render: () => <BoardDetails open onOpenChange={noop} card={giftCards} answers={fourAnswers} onAnswer={noop} comment={{ value: '', onChange: noop, onSend: noop }} presentation="panel" /> },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'screen', render: () => <Controlled initial="">{(v, set) => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: v, onChange: set, onSend: noop }} onOpenPicture={noop} />}</Controlled>, force: { selector: '[data-slot="sheet"] button', pseudo: ['focus-visible'] } },
    { id: 'picture-800', title: 'At 800 px: the bottom sheet, not a centered dialog', frame: 'screen', render: () => <Controlled initial="">{(v, set) => <BoardDetails open onOpenChange={noop} card={cloudThree} answers={threeAnswers} onAnswer={noop} comment={{ value: v, onChange: set, onSend: noop }} onOpenPicture={noop} />}</Controlled>, devices: ['tablet'] },
  ],
  reference: ['phone-956-light/deck-details.png', 'laptop-797-light/deck-four.png'],
};
export default entry;
