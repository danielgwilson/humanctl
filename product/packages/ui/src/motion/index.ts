// The only file that imports the motion package. Parts import these re-exports, so the package and its presets
// have one door.
export { animate, motion, useMotionValue, useReducedMotion, useTransform, type MotionValue } from 'motion/react';
export { flyOut, HELD_SCALE, springs, tweens, type SpringPreset, type TweenPreset } from './presets';
