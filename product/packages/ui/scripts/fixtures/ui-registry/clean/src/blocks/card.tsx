import type { ReactElement } from 'react';
import { cn } from '../lib/cn';

export function Card(): ReactElement {
  return <article className={cn('card')} />;
}
