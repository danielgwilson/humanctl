import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names and drops a utility a later one overrides, as shadcn's `cn` does. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
