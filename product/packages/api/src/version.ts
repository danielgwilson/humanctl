// Version handshake for agents and servers.
//
// The new CLI sends `X-Humanctl-Client: cli/<version> wire/<n>` on every
// request. Every response carries X-Humanctl-Latest and X-Humanctl-Min-Wire.
// An agent request below the minimum wire, or with no header, gets 426 and the
// server does no work for it; the CLI prints the one line and exits non-zero.
// The wire number changes only when the server starts refusing something an
// older CLI sends.

/** The CLI that ships with this server. The CLI reports this same constant. */
export const CLI_VERSION = '0.21.0';
/** The wire this build speaks. */
export const WIRE = 1;
/** The oldest wire this server accepts. */
export const MIN_WIRE = 1;
/**
 * The CLI's command name in every line a person or agent reads (refusals, pointers, the 426 line), and the bins in
 * apps/cli and apps/server package.json.
 */
export const CLI_NAME = 'humanctl';
/** The server's command: apps/server/package.json's bin. */
export const SERVER_NAME = `${CLI_NAME}-server`;

export const CLIENT_HEADER = 'x-humanctl-client';
export const LATEST_HEADER = 'x-humanctl-latest';
export const MIN_WIRE_HEADER = 'x-humanctl-min-wire';

export const clientHeader = (version: string = CLI_VERSION, wire: number = WIRE): string => `cli/${version} wire/${wire}`;

/** The wire number in a client header, or null when there is none. */
export function wireOf(header: string | null | undefined): number | null {
  const m = /(?:^|\s)wire\/(\d{1,6})(?:\s|$)/.exec(header ?? '');
  return m ? Number(m[1]) : null;
}

export const upgradeLine = (minWire: number = MIN_WIRE): string =>
  'This server needs ' + CLI_NAME + ' ' + CLI_VERSION + ' or newer (wire ' + minWire + '). Update the CLI and run the command again.';

export const todaysCliLine = (): string =>
  'Update humanctl. Check which humanctl is first on PATH and run humanctl version.';
