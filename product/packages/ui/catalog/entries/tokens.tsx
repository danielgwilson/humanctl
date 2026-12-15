import type { ReactElement } from 'react';
import type { CatalogEntry } from '../types';

const COLORS = [
  'bg-primary', 'bg-grouped', 'bg-sheet', 'bg-raised', 'label-primary', 'label-secondary', 'label-tertiary', 'separator-default',
  'fill-default', 'fill-track', 'fill-selected', 'tint-text', 'tint-fill', 'status-alert', 'answer-love', 'answer-yes', 'answer-mixed', 'answer-no',
  'project-blue', 'project-indigo', 'project-purple', 'project-pink', 'project-orange', 'project-teal', 'project-brown', 'project-gray',
];
const TYPES = ['large-title', 'title1', 'card-title', 'title2', 'title3', 'headline', 'body', 'subheadline', 'subheadline-emphasized', 'footnote', 'footnote-emphasized', 'caption', 'tab-label'];
const RADII = ['segment-thumb', 'glyph-tile', 'segment', 'preview', 'popover', 'control', 'panel', 'card', 'rail'];

function Swatches(): ReactElement {
  return (
    <div className="cat-swatches">
      {COLORS.map((c) => (
        <div key={c} className="cat-swatch">
          <i style={{ background: `var(--color-${c})` }} />
          <code>{c}</code>
        </div>
      ))}
    </div>
  );
}

function TypeRamp(): ReactElement {
  return (
    <div>
      {TYPES.map((t) => (
        <p key={t} style={{ font: `var(--type-${t})`, letterSpacing: `var(--type-${t}-tracking)` }}>
          {`${t}: Ship the radar fix tonight`}
        </p>
      ))}
    </div>
  );
}

function Radii(): ReactElement {
  return (
    <div className="cat-radii">
      {RADII.map((r) => (
        <div key={r} className="cat-radius squircle" style={{ borderRadius: `var(--radius-${r})` }}>
          <code>{r}</code>
        </div>
      ))}
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'tokens',
  summary: 'Colors, typography, sizes, radii, shadows and motion values for light and dark themes.',
  props: [
    { name: 'data-theme', type: '"light" | "dark"', description: 'On the root element: forces a theme. Without it the system theme applies.' },
    { name: 'data-accent', type: 'accent name | "custom"', description: 'On the root element: the picked accent. Indigo without it.' },
  ],
  usage: "import '@humanctl/ui/styles.css'; // once, in the app entry\n// then classes such as bg-bg-grouped text-label-secondary rounded-control type-body",
  states: [
    { id: 'colors', title: 'Colors', frame: 'inline', render: () => <Swatches /> },
    { id: 'type', title: 'Type styles', frame: 'inline', render: () => <TypeRamp /> },
    { id: 'radii', title: 'Radii', frame: 'inline', render: () => <Radii /> },
  ],
  reference: ['phone-956-light/feed-top.png', 'phone-956-dark/feed-top.png'],
};
export default entry;
