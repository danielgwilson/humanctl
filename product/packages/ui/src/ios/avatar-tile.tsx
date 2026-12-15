// The agent's tile: a squircle in the agent's color with its harness's mark in white, and a hairline edge
// (lib/hub-tiles-page.ts:31-91 at the reference). Drawn as SVG on a 40 unit grid, the same path and strokes.
import type { ReactElement } from 'react';
import { cn } from '../lib/cn';

import type { AgentMark, Hue } from '../lib/post-types';

/** A project hue, or the accent (Up next's tile, lib/hub-run-page.ts:49). */
export type TileHue = Hue | 'tint';
/** An agent's mark, or a Taste row's: the profile's ring (lib/hub-taste-top-page.ts:282), Up next's play mark
 *  (lib/hub-run-page.ts:49). */
export type TileMark = AgentMark | 'profile' | 'run';

// hueOf lives in lib/hue.ts, plain TS the CLI also reads; its importers here keep this name.
export { hueOf, TILE_HUES } from '../lib/hue';

function squircle(s: number, r: number): string {
  const f = (n: number): number => +n.toFixed(2);
  const TL = (x: number, y: number): string => `${f(x * r)} ${f(y * r)}`;
  const TR = (x: number, y: number): string => `${f(s - x * r)} ${f(y * r)}`;
  const BR = (x: number, y: number): string => `${f(s - x * r)} ${f(s - y * r)}`;
  const BL = (x: number, y: number): string => `${f(x * r)} ${f(s - y * r)}`;
  const a = 1.52866, b = 1.08849, c = 0.8684, d = 0.63149, e = 0.07491, g = 0.37282, h = 0.16906;
  return `M${TL(a, 0)}L${TR(a, 0)}`
    + `C${TR(b, 0)} ${TR(c, 0)} ${TR(d, e)}C${TR(g, h)} ${TR(h, g)} ${TR(e, d)}C${TR(0, c)} ${TR(0, b)} ${TR(0, a)}`
    + `L${BR(0, a)}C${BR(0, b)} ${BR(0, c)} ${BR(e, d)}C${BR(h, g)} ${BR(g, h)} ${BR(d, e)}C${BR(c, 0)} ${BR(b, 0)} ${BR(a, 0)}`
    + `L${BL(a, 0)}C${BL(b, 0)} ${BL(c, 0)} ${BL(d, e)}C${BL(g, h)} ${BL(h, g)} ${BL(e, d)}C${BL(0, c)} ${BL(0, b)} ${BL(0, a)}`
    + `L${TL(0, a)}C${TL(0, b)} ${TL(0, c)} ${TL(e, d)}C${TL(h, g)} ${TL(g, h)} ${TL(d, e)}C${TL(c, 0)} ${TL(b, 0)} ${TL(a, 0)}Z`;
}

const SQ = squircle(40, 9);
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315]
  .map((deg) => {
    const a = (deg * Math.PI) / 180;
    const r1 = 3.9;
    const r2 = deg % 90 ? 9.4 : 11;
    const f = (n: number): string => (20 + n).toFixed(1);
    return `M${f(Math.cos(a) * r1)} ${f(Math.sin(a) * r1)}L${f(Math.cos(a) * r2)} ${f(Math.sin(a) * r2)}`;
  })
  .join('');

function Mark({ mark }: { mark: TileMark }): ReactElement {
  switch (mark) {
    case 'claude':
      return <path d={RAYS} />;
    case 'codex':
      return <path d="M11.8 13.6l7.4 6.4-7.4 6.4M21.8 26.8h6.8" />;
    case 'cursor':
      return <path d="M12.8 11l15.4 6.4-6.6 2.6-2.6 6.6Z" />;
    case 'openclaw':
      return <path d="M12.4 12.4c3.4 4.6 4.4 9.8 2.8 15.6M19.6 10.8c3.8 5.2 4.8 11.4 3 18.4M26.8 12.8c2.6 4 3.2 8.4 2 13.2" />;
    case 'github':
      return (
        <>
          <circle cx={14} cy={11.4} r={2.6} />
          <circle cx={14} cy={28.6} r={2.6} />
          <circle cx={26.4} cy={20} r={2.6} />
          <path d="M14 14v12M14 14c0 5 3.6 6 9.8 6" />
        </>
      );
    case 'run':
      return <path d="M15.2 12.4v15.2l12.4-7.6Z" fill="currentColor" stroke="none" />;
    case 'profile':
      return (
        <>
          <circle cx={20} cy={20} r={10.4} />
          <path d="M20 14.8a5.2 5.2 0 1 1-5.2 5.2" />
        </>
      );
    case 'board':
      return (
        <>
          <rect x={9.6} y={14.6} width={20.8} height={15.4} rx={3.2} />
          <path d="M13 10.8h14M16.2 7.2h7.6" />
        </>
      );
    default:
      return <path d="M20 9.6c.9 5.6 4.8 9.5 10.4 10.4-5.6.9-9.5 4.8-10.4 10.4-.9-5.6-4.8-9.5-10.4-10.4 5.6-.9 9.5-4.8 10.4-10.4Z" fill="currentColor" strokeWidth={1.6} />;
  }
}

export interface AvatarTileProps {
  mark: TileMark;
  hue: TileHue;
}

export function AvatarTile({ mark, hue }: AvatarTileProps): ReactElement {
  return (
    <svg data-slot="avatar-tile" className={cn('block size-avatar', hue === 'tint' ? 'text-tint-on' : 'text-label-on-color')} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <path d={SQ} className={`tile-ground-${hue}`} />
      <g fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <Mark mark={mark} />
      </g>
      <path d={SQ} fill="none" className="stroke-separator-tile-edge" strokeWidth={1} />
    </svg>
  );
}
