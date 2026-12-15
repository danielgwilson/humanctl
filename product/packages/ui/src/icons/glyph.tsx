import type { ReactElement, SVGProps } from 'react';
import { glyphs, type GlyphName, type Shape } from './glyphs';

export interface GlyphProps {
  name: GlyphName;
  /** Size and color come from the part that places the glyph. */
  className?: string;
}

function shape(s: Shape, i: number): ReactElement {
  if (s.kind === 'path') {
    const extra: SVGProps<SVGPathElement> = {};
    if (s.fill) extra.fill = s.fill;
    if (s.stroke) extra.stroke = s.stroke;
    if (s.strokeWidth) extra.strokeWidth = s.strokeWidth;
    return <path key={i} d={s.d} pathLength={1} {...extra} />;
  }
  if (s.kind === 'circle') return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.fill} />;
  return <rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} fill={s.fill} stroke={s.stroke} />;
}

/** One of today's glyphs, drawn in currentColor on the 24 unit grid. Decorative: the control that holds it carries the name. */
export function Glyph({ name, className }: GlyphProps): ReactElement {
  const g = glyphs[name];
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke={g.w ? 'currentColor' : 'none'}
      strokeWidth={g.w || undefined}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {g.shapes.map(shape)}
    </svg>
  );
}

export type { GlyphName };
