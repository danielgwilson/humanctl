// True when the module is the script node was asked to run, also when it was invoked through a symlinked path.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function isMain(moduleUrl: string): boolean {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(fileURLToPath(moduleUrl)) === realpathSync(arg);
  } catch {
    return false;
  }
}
