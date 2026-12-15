// Board fixtures from the reference capture's invented boards: kiln-homepage (four answers) and tidepool-icons
// (three answers).
import type { BoardAnswer, BoardCardData } from '../../src/lib/board-types';
import cloud3 from './pictures/cloud-3.png';
import dashboardWide from './pictures/dashboard-wide.png';
import radar from './pictures/radar.png';
import clipTall from './pictures/clip-tall.webm';

export { cloud3 };

export const fourAnswers: BoardAnswer[] = [
  { dir: 'left', label: 'Dislike', tone: 'no' },
  { dir: 'down', label: 'Mixed', tone: 'mixed' },
  { dir: 'up', label: 'Love', tone: 'love' },
  { dir: 'right', label: 'Like', tone: 'yes' },
];

export const threeAnswers: BoardAnswer[] = [
  { dir: 'left', label: 'No', tone: 'no' },
  { dir: 'up', label: 'Maybe', tone: 'mixed' },
  { dir: 'right', label: 'Love', tone: 'yes' },
];

/** A three-answer card on a four-answer board: right, down, left (board.template.html:2830). */
export const threeOnFourAnswers: BoardAnswer[] = [
  { dir: 'left', label: 'Cut', tone: 'no' },
  { dir: 'down', label: 'Rework', tone: 'mixed' },
  { dir: 'right', label: 'Keep', tone: 'yes' },
];

export const giftCards: BoardCardData = {
  id: 'kiln-11',
  n: 11,
  section: 'Sections',
  kind: 'statement',
  title: 'Gift cards as their own section',
  prompt: 'Judge the idea, not the image',
  about: { heading: 'About Sections', text: 'What the page says below the hero.' },
};

export const classCalendar: BoardCardData = {
  id: 'kiln-12',
  n: 12,
  section: 'Sections',
  kind: 'statement',
  title: 'A class calendar on the home page',
  prompt: 'Judge the idea, not the image',
};

export const teacherBios: BoardCardData = {
  id: 'kiln-13',
  n: 13,
  section: 'Sections',
  kind: 'statement',
  title: 'Teacher bios under each class',
  prompt: 'Judge the idea, not the image',
};

export const cloudThree: BoardCardData = {
  id: 'tidepool-23',
  n: 23,
  section: 'Clouds',
  kind: 'image',
  title: 'Cloud 3',
  prompt: 'Judge the look',
  picture: { url: cloud3, alt: 'Cloud 3, an app icon sketch', aspect: 1 },
  about: { heading: 'About Clouds', text: 'Weather first, water second.' },
};

/** An A or B card in words, as the reference capture's #17 (deck-pair.png). */
export const buttonWords: BoardCardData = {
  id: 'kiln-17',
  n: 17,
  section: 'Either or',
  kind: 'pair',
  title: '',
  prompt: 'A or B?',
  pair: { a: { label: 'Book a class', sub: 'button text' }, b: { label: 'See classes', sub: 'button text' } },
};

/** An A or B card in pictures. */
export const cloudPair: BoardCardData = {
  id: 'tidepool-31',
  n: 31,
  section: 'Clouds',
  kind: 'pair',
  title: 'Rounder or sharper',
  prompt: 'A or B?',
  pair: { a: { label: 'Round', picture: { url: cloud3, alt: 'Cloud 3' } }, b: { label: 'Sharp', picture: { url: cloud3, alt: 'Cloud 3 again' } } },
};

/** A or B on a four-answer board: A right, Both or neither down, B left, the letters in the accent. */
export const pickAnswers: BoardAnswer[] = [
  { dir: 'left', label: 'B', tone: 'pick', letter: 'B' },
  { dir: 'down', label: 'Both or neither', tone: 'mixed' },
  { dir: 'right', label: 'A', tone: 'pick', letter: 'A' },
];

/** A spec judge's picks with longer words: an arrow toward each side. */
export const paceAnswers: BoardAnswer[] = [
  { dir: 'left', label: 'Push faster', tone: 'pick' },
  { dir: 'up', label: 'About right', tone: 'mixed' },
  { dir: 'right', label: 'Too fast', tone: 'pick' },
];

/** A picture card with every detail the drawer can show (board.template.html:3913-3969). */
export const cloudFull: BoardCardData = {
  ...cloudThree,
  id: 'tidepool-26',
  n: 26,
  title: 'Cloud 6',
  idea: 'A cloud that reads as weather at 16 px.',
  details: {
    desc: 'Three stacked arcs on a warm square.',
    facts: [
      { label: 'By', value: 'Tidepool studio · 2026' },
      { label: 'Type', value: 'Inter, SF Pro' },
      { label: 'Tags', value: 'icon · weather · warm' },
      { label: 'Capture', value: 'iPhone 17 Pro Max, home screen' },
      { label: 'View it live', value: 'tidepool.example ↗', href: 'https://tidepool.example/' },
      { label: 'Source', value: 'dribbble.com ↗', href: 'https://dribbble.com/' },
    ],
    palette: { heading: 'Palette pulled from it', colors: [{ hex: '#675621', name: 'Olive', note: '#675621 · ground' }, { hex: '#FFF5DA', name: 'Cream', note: '#FFF5DA · mark' }] },
    familiar: 'Weather apps on the home screen.',
    praise: [
      { text: 'Reads at a glance.', counter: false, by: 'Robin, Nov 28' },
      { text: 'Too close to a hamburger menu.', counter: true, by: 'review board', href: 'https://example.com/' },
    ],
    why: 'The warmest of the five.',
  },
};

/** A structured description with a summary and Markdown bullets. */
export const cloudStructured: BoardCardData = {
  ...cloudFull,
  id: 'tidepool-27',
  n: 27,
  details: {
    ...cloudFull.details,
    desc: 'Three stacked arcs on a warm square.\n\n- **Reads at 16 px** as weather, not as a menu.\n- Ground is `#675621`, mark is `#FFF5DA`.\n- Tried on the home screen next to two weather apps.',
  },
};

/** With Details present, More starts closed. */
export const moreWithDetails: BoardCardData = {
  ...giftCards,
  id: 'kiln-12',
  n: 12,
  details: { desc: 'A gift card section under the hero.\n\n- Sold as a code by email.\n- Printed cards are a later step.', why: 'Two studios put it first.' },
};

/** With praise present, More starts closed. */
export const moreWithPraise: BoardCardData = {
  ...giftCards,
  id: 'kiln-13',
  n: 13,
  details: { why: 'Two studios put it first.', praise: [{ text: 'Easy to find.', counter: false, by: 'Robin, Nov 28' }] },
};

/** A statement with its own title under the claim. */
export const claimWithTitle: BoardCardData = {
  id: 'kiln-14',
  n: 14,
  section: 'Claims',
  kind: 'statement',
  title: 'Price on the first screen',
  statement: 'People book faster when the price is on the first screen.',
  prompt: 'Agree?',
  details: { sub: 'Price on the first screen', why: 'Two studios put it first.' },
};

export const statementStack: BoardCardData[] = [giftCards, classCalendar, teacherBios];
export const pictureStack: BoardCardData[] = [cloudThree, { ...cloudThree, id: 'tidepool-24', n: 24, title: 'Cloud 4' }, { ...cloudThree, id: 'tidepool-25', n: 25, title: 'Cloud 5' }];
export const pairStack: BoardCardData[] = [buttonWords, cloudPair, giftCards];

/** Pins on Cloud 3, as stored: fractions of the picture from its upper left. */
export const cloudPins = [
  { n: 1, x: 0.3, y: 0.22, text: 'The top arc is too thin at 16 px' },
  { n: 2, x: 0.7, y: 0.5, text: 'Keep this curve' },
];

/** A landscape laptop screenshot widens the board column. */
export const wideCapture: BoardCardData = {
  id: 'switchyard-4', n: 4, section: 'Dashboards', kind: 'image', title: 'Deploy overview', prompt: 'Judge the look',
  picture: { url: dashboardWide, alt: 'A dashboard with four tiles' },
};

/** A portrait phone screenshot fills the card. */
export const tallCapture: BoardCardData = {
  id: 'orchard-7', n: 7, section: 'Screens', kind: 'image', title: 'Radar view', prompt: 'Judge the look',
  picture: { url: radar, alt: 'A radar screen' },
};

/** A one-second 216 × 468 solid-color clip gives every frame the same appearance. It fills the phone card.
 *  From 600 px, show the complete clip over its blurred poster. */
export const tallClip: BoardCardData = {
  id: 'orchard-8', n: 8, section: 'Screens', kind: 'video', title: 'Radar sweep', prompt: 'Judge the look',
  video: { url: clipTall, poster: radar, aspect: 2.16 },
};

/** A long statement that requires progressively smaller type. */
export const longClaim: BoardCardData = {
  id: 'kiln-19', n: 19, section: 'Claims', kind: 'statement', title: 'Booking',
  statement: 'People who book a wheel class on the first visit come back more often when the confirmation email names the teacher, the room, the clay body they will use, what to wear, where to park, and what happens if they are ten minutes late.',
  prompt: 'Agree?',
};

/** Agent HTML in a sandboxed frame. */
export const htmlCard: BoardCardData = {
  id: 'ledgerline-9', n: 9, section: 'Report header', kind: 'html', title: 'Totals first', prompt: 'Judge the look',
  html: { ratio: 1.6, doc: '<div style="font:600 28px/34px system-ui;padding:24px;background:#FFF;color:#141414;height:100%;box-sizing:border-box"><div style="font:400 15px/20px system-ui;color:#6B6B70">November</div>$48,210<div style="margin-top:12px;height:10px;width:70%;background:#34C759;border-radius:5px"></div></div>' },
};
/** A portrait HTML card with a 0.9 aspect ratio uses cqw units and fills its frame. The document sets html and body to 100% height, as the server does. */
export const htmlTallCard: BoardCardData = {
  id: 'undo-rule-3', n: 3, section: 'Rules', kind: 'html', title: 'One Undo command', prompt: 'Judge the rule',
  html: { ratio: 0.9, doc: `<style>html,body{margin:0;height:100%}</style><div style='box-sizing:border-box;width:100%;height:100%;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;display:flex;flex-direction:column;justify-content:space-between;padding:5.5cqw 6.2cqw 5cqw'><span style='align-self:flex-start;font-size:3cqw;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:1.1cqw 2.5cqw;border-radius:999px;background:#dbeafe;color:#1e40af'>PROPOSED RULE</span><p style='margin:auto 0;font-size:5.6cqw;line-height:1.26;font-weight:650;letter-spacing:-.015em;color:#0f172a'>Give every shared plan one clear Undo command.</p><p style='margin:0;font-size:3.7cqw;line-height:1.34;color:#475569;padding-top:3cqw;border-top:1px solid #e2e8f0'><b style='color:#0f172a;font-weight:650'>Today:</b> A sent plan has no undo.</p></div>` },
};


/** Palette bands use widths proportional to their role weights. */
export const paletteCard: BoardCardData = {
  id: 'orchard-12', n: 12, section: 'Palettes', kind: 'palette', title: 'Orchard harvest', prompt: 'Judge the look',
  swatches: [
    { hex: '#F4EDE1', ink: '#141414', weight: 3, name: 'Flour', role: 'ground' },
    { hex: '#7A4E2D', ink: '#FFFFFF', weight: 2, name: 'Crust', role: 'surface' },
    { hex: '#C8442B', ink: '#FFFFFF', weight: 1, name: 'Apple', role: 'accent' },
  ],
};
