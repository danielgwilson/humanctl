import { BoardTiles, type BoardTile } from '../../src/blocks/board-tiles';
import type { CatalogEntry } from '../types';
import book1 from '../fixtures/pictures/book-1.png';
import book2 from '../fixtures/pictures/book-2.png';
import book3 from '../fixtures/pictures/book-3.png';
import cloud3 from '../fixtures/pictures/cloud-3.png';
import dashboardWide from '../fixtures/pictures/dashboard-wide.png';
import radar from '../fixtures/pictures/radar.png';
import { noop } from './kit';

// The reference capture's boards as tiles: four pictures, a cover, fewer than four, and boards with no picture.
const tiles: BoardTile[] = [
  { id: 'kiln-covers', title: 'Book cover directions', line: ['36 of 60 voted', 'Nov 30'], hue: 'brown', pictures: [book1, book2, book3, cloud3] },
  { id: 'tidepool-icons', title: 'App icon directions', line: ['22 of 50 voted', 'Nov 28'], hue: 'blue', cover: cloud3, pictures: [cloud3, radar] },
  { id: 'fieldnotes-diagrams', title: 'Diagram styles', line: ['0 of 24 voted', 'Nov 27'], hue: 'pink', pictures: [] },
  { id: 'orchard-dash', title: 'Dashboard layouts for the kitchen screen and the prep list', line: ['110 of 300 voted', 'Nov 20'], hue: 'orange', pictures: [dashboardWide, radar] },
  { id: 'roadmap-bets', title: 'Roadmap: Q1 bets', line: ['10 of 24 voted', 'Oct 2'], hue: 'indigo', pictures: [] },
  { id: 'kiln-shelf', title: 'Shelf photos', line: ['4 of 4 voted', 'Sep 14, 2025'], hue: 'brown', pictures: [book2] },
];

const entry: CatalogEntry = {
  item: 'board-tiles',
  summary: "Taste shows two square tiles per row on phones and four on laptops. Each tile uses a cover or a two-by-two grid of pictures with gray spaces for missing images. Boards without pictures show an icon at 44% of the tile width. Below the tile are up to two lines of title, the vote count and the date posted.",
  props: [
    { name: 'tiles', type: 'BoardTile[]', description: 'id, title, line (["36 of 60 voted", "Nov 30"], each part kept whole), hue, cover (an address) and pictures (up to four addresses).' },
    { name: 'onOpen', type: '(id: string) => void', description: 'A tile was tapped.' },
    { name: 'label', type: 'string', description: "A heading over the tiles: a group's name." },
  ],
  usage: '<BoardTiles tiles={tiles} label="Today" onOpen={(id) => go(`/taste/${id}`)} />',
  states: [
    { id: 'grid', title: 'Four pictures, a cover, fewer than four, and no picture', frame: 'column', render: () => <BoardTiles tiles={tiles} onOpen={noop} /> },
    { id: 'groups', title: 'Under group headings', frame: 'column', render: () => (
      <>
        <BoardTiles label="Today" tiles={tiles.slice(0, 3)} onOpen={noop} />
        <BoardTiles label="Previous 7 Days" tiles={tiles.slice(3)} onOpen={noop} />
      </>
    ) },
    { id: 'focus', title: 'Keyboard focus on a tile', frame: 'column', render: () => <BoardTiles tiles={tiles} onOpen={noop} />, force: { selector: '[data-slot="board-tiles"] button', pseudo: ['focus-visible'] } },
    { id: 'pressed', title: 'A tile pressed', frame: 'column', render: () => <BoardTiles tiles={tiles} onOpen={noop} />, force: { selector: '[data-slot="board-tiles"] button', pseudo: ['active'] } },
  ],
  reference: ['phone-956-light/taste.png', 'laptop-797-light/taste.png'],
};
export default entry;
