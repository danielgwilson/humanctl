// A part that writes values instead of tokens.
import { cn } from './cn';
import { animate } from './motion';

export function Bad({ x }: { x: number }) {
  void animate(x, 0, { type: 'spring', stiffness: 300, damping: 20 });
  return (
    <div
      className={cn('bad p-[13px] z-40 duration-200 border-3 bg-red-500 p-13 bg-primary size-avatar')}
      style={{ color: '#ff0000', zIndex: 3, width: 40, boxShadow: '0 2px 4px', transition: 'opacity 0.3s cubic-bezier(.2,.8,.2,1)', marginTop: '2rem' }}
    />
  );
}
