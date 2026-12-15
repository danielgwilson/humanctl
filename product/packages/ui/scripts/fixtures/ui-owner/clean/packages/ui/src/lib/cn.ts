import { press } from '../tokens/values';
export const cn = (...a: string[]): string => a.join(' ') + String(press);
