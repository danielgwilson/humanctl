import type { ReactElement } from 'react';
import { cn } from '../../src/lib/cn';
import type { CatalogEntry } from '../types';

function Demo(): ReactElement {
  const rows: Array<[string, string]> = [
    ['cn("px-12 py-6", "px-16")', cn('px-12 py-6', 'px-16')],
    ['cn("bg-fill-default", false && "bg-tint-fill")', cn('bg-fill-default', false)],
  ];
  return (
    <dl className="cat-motion-list">
      {rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}
    </dl>
  );
}

const entry: CatalogEntry = {
  item: 'cn',
  summary: 'Joins class names and drops one a later class overrides (clsx and tailwind-merge), as shadcn items expect.',
  props: [{ name: '...inputs', type: 'ClassValue[]', description: 'Strings, arrays, objects or falsy values.' }],
  usage: "cn('px-12', active && 'text-tint-text')",
  states: [{ id: 'demo', title: 'What it returns', frame: 'inline', render: () => <Demo /> }],
  reference: [],
};
export default entry;
