// humanctl machines [list]                                  the machines the server has heard from
// humanctl machines set [HOST] --name Mac [--color teal]   every post from HOST shows "Mac"
// humanctl machines set [HOST] --clear                     back to the host name and the hashed color
//
// HOST defaults to this machine (the token's host); a token names only its own machine, the person
// names any from the page's server. Today: bin/hub-commands.ts:960-1012 (hubMachine), CLI-10, CLI-11.

import { MACHINE_COLORS, MACHINE_NAME_MAX } from '@humanctl/api';

import { parse, UsageError } from '../args.ts';
import { clientFor, EXIT, hostOf, json, type Io } from '../io.ts';

export async function machinesCommand(argv: string[], io: Io): Promise<number> {
  const [first, ...rest] = argv;
  const verb = first === undefined || first.startsWith('-') ? 'list' : first;
  const args = first === undefined || first.startsWith('-') ? argv : rest;
  if (verb !== 'list' && verb !== 'set') throw new UsageError('machines takes list or set, e.g. machines set <host> --name Mac');

  if (verb === 'list') {
    parse(args, {});
    const { client } = clientFor(io);
    const r = await client.machines();
    json(io, { ok: true, machines: r.machines.map((m) => ({ host: m.host, ...(m.name ? { name: m.name } : {}), ...(m.color ? { color: m.color } : {}) })) });
    return EXIT.ok;
  }

  const { values: f, positionals } = parse(args, { name: { type: 'string' }, color: { type: 'string' }, clear: { type: 'boolean' } }, 1);
  if (f.name === undefined && f.color === undefined && !f.clear) throw new UsageError('machines set [<host>] needs --name alias, --color name or --clear');
  const color = f.color?.trim().toLowerCase();
  if (color && !(MACHINE_COLORS as readonly string[]).includes(color)) throw new UsageError(`--color is one of ${MACHINE_COLORS.join(', ')}`);
  const name = f.name?.replace(/\s+/g, ' ').trim();
  if (name !== undefined && name.length > MACHINE_NAME_MAX) throw new UsageError(`--name is ${name.length} characters and the post line has room for ${MACHINE_NAME_MAX}`);
  const { client, cfg } = clientFor(io);
  const host = positionals[0] ?? await hostOf(client, cfg);
  const req: { name?: string; color?: string } = f.clear ? { name: '', color: '' } : {};
  if (name !== undefined) req.name = name;
  if (color !== undefined) req.color = color;
  const m = await client.setMachine(host, req);
  json(io, { ok: true, machine: { host: m.host, name: m.name, color: m.color } });
  return EXIT.ok;
}
