import type { ReactElement } from 'react';
import { Glyph } from '../../src/icons/glyph';
import { glyphs, type GlyphName } from '../../src/icons/glyphs';
import { TabGlyph } from '../../src/icons/tab-glyph';
import type { CatalogEntry } from '../types';

function Grid(): ReactElement {
  return (
    <div className="cat-glyphs">
      {(Object.keys(glyphs) as GlyphName[]).map((n) => (
        <div key={n} className="cat-glyph">
          <Glyph name={n} className="size-glyph text-label-primary" />
          <code>{n}</code>
        </div>
      ))}
      {(['feed', 'taste'] as const).map((n) => [false, true].map((on) => (
        <div key={`${n}${on}`} className="cat-glyph">
          <TabGlyph name={n} selected={on} className="size-glyph-tab text-tint-text" />
          <code>{`${n}${on ? ' on' : ''}`}</code>
        </div>
      )))}
    </div>
  );
}

const entry: CatalogEntry = {
  item: 'icons',
  summary: 'The feed and board icons share paths and stroke widths and use currentColor.',
  props: [
    { name: 'name', type: 'GlyphName', description: 'Which glyph.' },
    { name: 'className', type: 'string', description: 'Size and color, set by the part that places it.' },
    { name: 'selected', type: 'boolean', description: 'TabGlyph only: filled when its tab is selected.' },
  ],
  usage: "<Glyph name=\"chevLeft\" className=\"size-glyph\" />\n<TabGlyph name=\"feed\" selected className=\"size-glyph-tab\" />",
  states: [{ id: 'all', title: 'Every glyph', frame: 'inline', render: () => <Grid /> }],
  reference: [],
};
export default entry;
