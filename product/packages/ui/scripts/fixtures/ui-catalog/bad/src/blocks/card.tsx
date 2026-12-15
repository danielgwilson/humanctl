import type { ReactElement } from 'react';

export interface CardProps {
  title: string;
  tone?: 'plain' | 'tint';
}

export function Card({ title, tone = 'plain' }: CardProps): ReactElement {
  return <article data-tone={tone} tabIndex={0} className="transition-press">{title}</article>;
}
