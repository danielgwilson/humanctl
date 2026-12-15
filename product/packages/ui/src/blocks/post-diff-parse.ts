// Reads a unified diff (git diff, diff -u) into files, hunks and lines, for the diff block to draw. A port of
// parseDiff in lib/hub-diff.ts (the reference). packages/api may own parsing later; the block keeps its own copy
// so it draws from the block's text alone.

export const DIFF_MAX = 20000;
const DIFF_MAX_FILES = 40;
const PATH_MAX = 240;

export interface DiffHunk {
  old: number;
  new: number;
  ctx?: string;
  /** Each begins with ' ', '+' or '-'. */
  lines: string[];
}

export interface DiffFile {
  path: string;
  from?: string;
  state?: 'new' | 'deleted' | 'renamed' | 'binary';
  added: number;
  removed: number;
  hunks: DiffHunk[];
}

export interface ParsedDiff {
  files: DiffFile[];
  added: number;
  removed: number;
  cut?: boolean;
}

const stripPrefix = (p: string): string => p.replace(/^"(.*)"$/, '$1').replace(/^[ab]\//, '').replace(/\t.*$/, '').slice(0, PATH_MAX);

export function parseDiff(raw: string): ParsedDiff | null {
  let text = String(raw).replace(/\r\n?/g, '\n');
  let cut = false;
  if (text.length > DIFF_MAX) {
    const end = text.lastIndexOf('\n', DIFF_MAX);
    text = text.slice(0, end > 0 ? end : DIFF_MAX);
    cut = true;
  }
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  const open = (p: string): DiffFile => {
    const f: DiffFile = { path: p, added: 0, removed: 0, hunks: [] };
    files.push(f);
    hunk = null;
    return f;
  };
  for (const line of text.split('\n')) {
    const h: DiffHunk | null = hunk;
    if (h && (oldLeft > 0 || newLeft > 0)) {
      const c = line[0];
      if (c === '\\') continue;
      if (c === '+' && file) { h.lines.push(line); file.added += 1; newLeft -= 1; continue; }
      if (c === '-' && file) { h.lines.push(line); file.removed += 1; oldLeft -= 1; continue; }
      if (c === ' ' || line === '') { h.lines.push(line === '' ? ' ' : line); oldLeft -= 1; newLeft -= 1; continue; }
      oldLeft = 0;
      newLeft = 0;
    }
    const git = /^diff --git (?:"?a\/(.+?)"?) (?:"?b\/(.+?)"?)$/.exec(line);
    if (git) { file = open(stripPrefix(git[2] ?? '')); continue; }
    if (line.startsWith('diff ')) { file = null; hunk = null; continue; }
    if (line.startsWith('--- ')) {
      if (!file || file.hunks.length) file = open(stripPrefix(line.slice(4)));
      continue;
    }
    if (line.startsWith('+++ ')) {
      const p = stripPrefix(line.slice(4));
      if (!file) file = open(p);
      else if (p !== '/dev/null' && !file.hunks.length) file.path = p;
      continue;
    }
    if (file && !file.hunks.length) {
      if (line.startsWith('new file mode')) { file.state = 'new'; continue; }
      if (line.startsWith('deleted file mode')) { file.state = 'deleted'; continue; }
      if (line.startsWith('rename from ')) { file.state = 'renamed'; file.from = line.slice(12, 12 + PATH_MAX); continue; }
      if (line.startsWith('rename to ')) { file.state = 'renamed'; file.path = line.slice(10, 10 + PATH_MAX); continue; }
      if (/^Binary files .* differ$/.test(line) || line === 'GIT binary patch') { file.state = 'binary'; continue; }
    }
    const at = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
    if (at) {
      if (!file) file = open('');
      const next: DiffHunk = { old: Number(at[1]), new: Number(at[3]), lines: [] };
      const ctx = (at[5] ?? '').trim();
      if (ctx) next.ctx = ctx.slice(0, 120);
      oldLeft = at[2] === undefined ? 1 : Number(at[2]);
      newLeft = at[4] === undefined ? 1 : Number(at[4]);
      file.hunks.push(next);
      hunk = next;
    }
  }
  const kept = files.filter((f) => f.hunks.some((x) => x.lines.length) || f.state).slice(0, DIFF_MAX_FILES);
  if (!kept.length) return null;
  if (kept.length < files.filter((f) => f.hunks.length || f.state).length) cut = true;
  const sum = (k: 'added' | 'removed'): number => kept.reduce((n, f) => n + f[k], 0);
  const out: ParsedDiff = { files: kept, added: sum('added'), removed: sum('removed') };
  if (cut) out.cut = true;
  return out;
}
