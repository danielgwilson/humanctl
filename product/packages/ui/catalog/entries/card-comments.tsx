import { CardComments } from '../../src/blocks/card-comments';
import type { CatalogEntry } from '../types';
import { noop } from './kit';

const comments = [
  { n: 1, x: 0.3, y: 0.22, text: 'The top arc is too thin at 16 px', time: { label: '9:41 AM', iso: '2026-12-07T09:41:00Z' } },
  { n: 2, text: 'Overall this is close. Keep the soft edge.', time: { label: '9:44 AM', iso: '2026-12-07T09:44:00Z' } },
  { n: 3, x: 0.7, y: 0.5, text: 'Keep this curve', time: { label: '9:47 AM', iso: '2026-12-07T09:47:00Z' } },
];

const entry: CatalogEntry = {
  item: 'card-comments',
  summary: 'Card comments use the feed’s reply bubbles. Write a comment in the drawer footer. Top-level and pinned comments appear in chronological order, with numbered markers for pins. Selecting a comment outlines it and its marker. Pin a comment lets you place one pin.',
  props: [
    { name: 'comments', type: 'BoardComment[]', description: 'n, text, time, and x and y when pinned.' },
    { name: 'selected', type: 'number', description: 'The comment picked.' },
    { name: 'placing', type: 'boolean', description: 'Placing is on: the button reads Cancel pin.' },
    { name: 'pinnable', type: 'boolean', description: 'The card has a picture: the Pin button shows. True unless said.' },
    { name: 'onPlace', type: '(on) => void', description: 'Pin a comment, or Cancel.' },
    { name: 'onSelect', type: '(n | null) => void', description: 'A comment picked (or put down).' },
    { name: 'onEdit', type: '(n) => void', description: 'Edit opens that comment\'s editor in place of its bubble.' },
    { name: 'edit', type: 'CommentEdit', description: 'Edit one comment at a time. Save requires some text. Escape and Cancel discard the edit.' },
    { name: 'onRemove', type: '(n) => void', description: 'Delete removes the comment.' },
  ],
  usage: '<CardComments comments={list} selected={n} onSelect={pick} onEdit={edit} onRemove={remove} onPlace={place} />',
  states: [
    { id: 'thread', title: 'Pinned and top-level comments in one thread', frame: 'column', render: () => <CardComments comments={comments} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
    { id: 'selected', title: 'A pinned comment picked', frame: 'column', render: () => <CardComments comments={comments} selected={3} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
    { id: 'focus', title: 'Keyboard focus on Edit', frame: 'column', render: () => <CardComments comments={comments} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} />, force: { selector: '[data-slot="card-comments"] .card-comment-act', pseudo: ['focus-visible'] } },
    { id: 'editing', title: 'A comment being edited in the thread', frame: 'column', render: () => <CardComments comments={comments} edit={{ n: 2, text: 'Overall this is close. Keep the soft edge.\nThe corner can stay square.', onSave: noop, onCancel: noop }} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
    { id: 'editing-blank', title: 'Save disabled for a blank comment', frame: 'column', render: () => <CardComments comments={comments} edit={{ n: 2, text: '', onSave: noop, onCancel: noop }} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
    { id: 'empty', title: 'No comments yet', frame: 'column', render: () => <CardComments comments={[]} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
    { id: 'no-picture', title: 'A card with no picture: no Pin button', frame: 'column', render: () => <CardComments comments={comments.filter((c) => c.x === undefined)} pinnable={false} onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
    { id: 'placing', title: 'Placing a pin', frame: 'column', render: () => <CardComments comments={comments} placing onSelect={noop} onEdit={noop} onRemove={noop} onPlace={noop} /> },
  ],
  reference: [],
};
export default entry;
