import type { ReactElement } from 'react';
import { PostMedia } from '../../src/blocks/post-media';
import { bookingFlow, radarAsk } from '../fixtures/feed';
import type { ImageBlock, ImagesBlock } from '../../src/lib/post-types';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const image = radarAsk.blocks.find((b): b is ImageBlock => b.type === 'image');
const set = bookingFlow.blocks.find((b): b is ImagesBlock => b.type === 'images');
const wrap = (el: ReactElement) => <div className="px-gutter pb-12">{el}</div>;

const entry: CatalogEntry = {
  item: 'post-media',
  summary: 'An image block, 16:10 from its top in the feed and whole on the open post, and an images block, a row of pictures that scrolls sideways with a dot each.',
  props: [
    { name: 'block', type: 'ImageBlock | ImagesBlock', description: 'The block, with the URLs the page serves.' },
    { name: 'open', type: 'boolean', description: 'The open post: a picture whole, a set taller.' },
    { name: 'onOpenImage', type: '(url, index, from) => void', description: 'A picture was tapped (from: the picture a pointer tapped). On a laptop a set has chevrons, and left and right move it when its post has the focus or is open.' },
  ],
  usage: '<PostMedia block={block} onOpenImage={view} />',
  states: [
    { id: 'image', title: 'One picture', frame: 'column', render: () => (image ? wrap(<PostMedia block={image} onOpenImage={noop} />) : <i />) },
    { id: 'image-open', title: 'One picture, open post', frame: 'column', render: () => (image ? wrap(<PostMedia block={image} open onOpenImage={noop} />) : <i />) },
    { id: 'set', title: 'A set of three', frame: 'column', render: () => (set ? wrap(<PostMedia block={set} onOpenImage={noop} />) : <i />) },
    { id: 'set-chevrons', title: 'A set one picture to a page, under the pointer on a laptop: its chevrons', frame: 'column', devices: ['laptop'], render: () => (set ? wrap(<PostMedia block={{ ...set, layout: 'pages' }} onOpenImage={noop} />) : <i />), force: { selector: '[data-slot="post-media"]', pseudo: ['hover'] } },
    { id: 'reduced-motion', title: 'Reduced motion', frame: 'column', render: () => (set ? wrap(<PostMedia block={set} onOpenImage={noop} />) : <i />), reducedMotion: true },
    { id: 'focus-keys', title: 'Keyboard focus', frame: 'column', render: () => (image ? wrap(<PostMedia block={image} onOpenImage={noop} />) : <i />), force: { selector: '[data-slot="grouped-list"] button, [data-slot="post-media"] button', pseudo: ['focus-visible'] } },
  ],
  reference: ['phone-956-light/feed-image.png', 'phone-956-light/feed-image-set.png'],
};
export default entry;
