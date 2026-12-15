// Flags for each command, parsed strictly by commander: a flag the command does not read is refused with a line that
// names it, so nothing is dropped without a word. commander never exits or prints here (exitOverride and a silenced
// output); every CommanderError becomes a UsageError, which run.ts reports with exit 2.

import { Command, CommanderError, Option } from 'commander';

export class UsageError extends Error {}

/** The shape of one flag, as node:util parseArgs had it. */
export interface FlagSpec { type: 'string' | 'boolean'; multiple?: boolean }
export type FlagSpecs = Record<string, FlagSpec>;

type Value<S extends FlagSpec> = S['type'] extends 'boolean' ? boolean : S extends { multiple: true } ? string[] : string;
export type Values<T extends FlagSpecs> = { [K in keyof T]?: Value<T[K]> };

/** Posts and artifacts have always accepted negative figures, - for stdin and prose beginning with dashes. */
export const looksLikeLongOption = (v: string): boolean => v === '--' || /^--[a-z][\w-]*(?:=|$)/i.test(v);

/** Check each separate value before parsing. An explicit --name=--literal elsewhere cannot excuse a missing value. */
export function checkFlagValues(argv: string[], options: FlagSpecs, looksLikeFlag: (value: string) => boolean): void {
  for (let i = 0; i + 1 < argv.length; i += 1) {
    const flag = argv[i]!;
    if (flag === '--') break;
    if (!flag.startsWith('--') || options[flag.slice(2)]?.type !== 'string') continue;
    const value = argv[++i]!;
    if (looksLikeFlag(value)) {
      const option = ['--dry-run', '--no-server', '--hidden'].includes(value) ? value : 'the next option';
      throw new UsageError(`${flag} needs a value. Supply one before ${option} or omit ${flag}. For literal text starting with a dash, use ${flag}=VALUE.`);
    }
  }
}

/** commander's words as one line: no "error: " lead, first letter capital, as the tests and agents have read it. */
function say(e: CommanderError): string {
  const m = e.message.replace(/^error: /, '').replace(/\s*\(Did you mean [^)]*\)\s*$/s, '');
  return m.charAt(0).toUpperCase() + m.slice(1);
}

export function parse<T extends FlagSpecs>(argv: string[], options: T, positionals = 0,
  looksLikeFlag = (v: string) => v.startsWith('-') && v !== '-'): { values: Values<T>; positionals: string[] } {
  checkFlagValues(argv, options, looksLikeFlag);
  const values: Record<string, unknown> = {};
  const program = new Command()
    .exitOverride()
    .configureOutput({ writeOut: () => undefined, writeErr: () => undefined, outputError: () => undefined })
    .helpOption(false)
    .showSuggestionAfterError(false)
    .allowExcessArguments(true)
    .argument('[args...]');
  for (const [name, spec] of Object.entries(options)) {
    const opt = new Option(spec.type === 'string' ? `--${name} <value>` : `--${name}`);
    // Values are kept here, not in commander's own object, so a flag named no-x stays no-x.
    program.on(`option:${opt.name()}`, (v: unknown) => {
      if (spec.type === 'boolean') values[name] = true;
      else if (spec.multiple) ((values[name] ??= []) as string[]).push(String(v));
      else values[name] = String(v);
    });
    program.addOption(opt);
  }
  try {
    program.parse(argv, { from: 'user' });
  } catch (e) {
    if (e instanceof CommanderError) throw new UsageError(say(e));
    throw e;
  }
  const rest = program.args;
  if (rest.length > positionals) throw new UsageError(`unexpected argument ${JSON.stringify(rest[positionals])}`);
  return { values: values as Values<T>, positionals: rest };
}
