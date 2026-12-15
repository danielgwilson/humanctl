// Check the Node version in JavaScript before loading any TypeScript sources.

/** The oldest Node major the CLI runs on (product/.nvmrc pins 24). */
export const NODE_MIN = 24;

/**
 * The one line to print for a Node older than NODE_MIN, or null when this Node will do.
 * @param {string} version process.versions.node
 * @returns {string | null}
 */
export function nodeTooOld(version) {
  const major = Number(String(version).split('.')[0]);
  return Number.isFinite(major) && major >= NODE_MIN ? null : `humanctl needs Node ${NODE_MIN} or newer (this is ${version}). See the README.`;
}
