// Two deliberately small rules-based agents. Only numbers and known choice
// IDs reach the templates. Unrecognized instructions require clarification.
import assert from 'node:assert/strict'

export const jobs = {
  agenda: {
    agent: 'Meeting planner',
    project: 'Workshop',
    title: 'How should the workshop run?',
    prompt: 'I’ll write a 45-minute agenda. How much time should we save for questions? Add a condition like “12 minutes for questions” (5 to 20), then tap a format.',
    options: ['pairs|Pair up|Trade ideas in twos', 'circle|Group discussion|Give everyone a turn'],
    reason: 'Pairs give everyone time to speak before the group meets.',
    hint: '12 minutes for questions',
    output: 'agenda.md',
  },
  slugs: {
    agent: 'Code assistant',
    project: 'Publishing',
    title: 'How should I turn titles into URL slugs?',
    prompt: 'I’ll build and test a JavaScript formatter. Add a condition like “max 24 characters” (8 to 80), then tap a separator.',
    options: ['dash|Hyphens|a-day-at-the-beach', 'underscore|Underscores|a_day_at_the_beach'],
    reason: 'Hyphens keep words distinct in an underlined link.',
    hint: 'max 24 characters',
    output: 'slug.mjs',
  },
}

export function limitFor(job, choice, note) {
  if (!jobs[job].options.some(o => o.split('|')[0] === choice)) return null
  const text = (note ?? '').trim().toLowerCase().replace(/[.!]$/, '').trim()
  const match = job === 'agenda'
    ? /^(?:(?:save|reserve|leave|allow|keep)\s+)?(\d{1,2})(?:\s*(?:m|min|mins|minute|minutes))?(?:\s+for\s+(?:questions|q&a))?(?:\s+at the end)?$/.exec(text)
    : /^(?:(?:max(?:imum)?(?: length)?|limit(?: to)?|at most|no more than|cap(?: at)?)[: ]+\s*)?(\d{1,2})(?:\s*(?:char|chars|characters?))?(?:\s+max(?:imum)?)?$/.exec(text)
  const n = match ? Number(match[1]) : 0
  const valid = job === 'agenda' ? n >= 5 && n <= 20 : n >= 8 && n <= 80
  return valid ? n : null
}

export function generate(job, choice, limit) {
  if (job === 'agenda') {
    const pairs = choice === 'pairs'
    return [
      '# Team workshop',
      '',
      '45 minutes · ' + (pairs ? 'Pair work' : 'Group discussion'),
      '',
      '- 00–05 min · Welcome. Name one problem you want the room to solve.',
      '- 05–20 min · ' + (pairs
        ? 'In pairs, give each person seven minutes to pitch an idea. Pick one to share.'
        : 'Go around the group. Give everyone a turn before anyone speaks twice.'),
      '- 20–' + (45 - limit) + ' min · ' + (pairs
        ? 'Hear one idea from each pair. Choose one to try and name an owner.'
        : 'Discuss the ideas together. Agree on one next step and who will take it.'),
      '- ' + (45 - limit) + '–45 min · Questions and answers (' + limit + ' minutes).',
      '',
    ].join('\n')
  }
  const sep = choice === 'dash' ? '-' : '_'
  return [
    '// Turn a title into a short ASCII URL segment.',
    'export function slug(title) {',
    '  return title.normalize("NFKD").toLowerCase()',
    '    .replace(/\\p{M}/gu, "")',
    '    .replace(/[^a-z0-9]+/g, "' + sep + '")',
    '    .replace(/^' + sep + '/, "")',
    '    .slice(0, ' + limit + ')',
    '    .replace(/' + sep + '$/, "")',
    '}',
    '',
  ].join('\n')
}

// Test the produced text and behavior, independently of the template.
export async function verify(job, choice, limit, text) {
  if (job === 'agenda') {
    const slots = [...text.matchAll(/^- (\d+)–(\d+) min · (.+)$/gm)]
    assert.equal(slots.length, 4)
    let end = 0
    for (const [, from, to] of slots) {
      assert.equal(Number(from), end)
      assert.ok(Number(to) > end)
      end = Number(to)
    }
    assert.equal(end, 45)
    assert.match(slots[1][3], choice === 'pairs' ? /In pairs/ : /around the group/)
    assert.match(slots.at(-1)[3], /^Questions and answers/)
    assert.equal(end - Number(slots.at(-1)[1]), limit)
    return (choice === 'pairs' ? 'Pair work' : 'Group discussion') + ' · 45 minutes total · ' + limit + ' minutes for questions'
  }
  const { slug } = await import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'))
  assert.equal(slug('  Café & Co.  '), choice === 'dash' ? 'cafe-co' : 'cafe_co')
  assert.equal(slug('A'.repeat(100)), 'a'.repeat(limit))
  assert.equal(slug('B'.repeat(limit - 1) + ' C'), 'b'.repeat(limit - 1))
  assert.equal(slug(' ! '), '')
  return (choice === 'dash' ? 'Hyphens' : 'Underscores') + ' · at most ' + limit + ' characters · 4 tests passed'
}
