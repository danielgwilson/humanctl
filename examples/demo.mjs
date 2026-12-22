// A runnable example of an agent using the public CLI. No model or account
// is involved. For real work, replace generate and verify with your own task.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generate, jobs, limitFor, verify } from './work.mjs'

const cli = fileURLToPath(new URL('../dist/bin/humanctl.mjs', import.meta.url))
const args = process.argv.slice(process.argv[2] === 'demo' ? 3 : 2)
const job = args.find(x => x !== '--json')
const json = args.includes('--json')
const bin = process.env.npm_command === 'exec' ? 'npx --no-install humanctl' : 'humanctl'
const id = job + '-' + randomBytes(5).toString('hex')
const report = (event, text, data = {}) => console.log(json ? JSON.stringify({ event, ...data }) : text)

// Demo questions come from a disposable, non-project folder. Do not copy a
// calling agent's identity, repository or session into this example.
const env = Object.fromEntries(['HOME', 'USERPROFILE', 'PATH', 'TMPDIR', 'TEMP', 'SystemRoot', 'HUMANCTL_CONFIG', 'HUMANCTL_SERVER', 'HUMANCTL_TOKEN'].flatMap(k => process.env[k] ? [[k, process.env[k]]] : []))

function run(cwd, ...args) {
  const r = spawnSync(process.execPath, [cli, ...args, '--json'], { cwd, env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  if (r.error) throw r.error
  if (r.status === 3) throw new Error('I stopped waiting. Run the demo again for a new question.')
  if (r.status === 4) throw new Error('This question was closed. No file was written.')
  if (r.status !== 0) throw new Error(r.stderr.trim() || 'The agent stopped.')
  return JSON.parse(r.stdout)
}

// The same result link works on a phone and on the server computer.
function link(label, key) {
  if (!/^post:[a-z0-9._-]+\/[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(key)) return 'Go back to Feed and open the latest post.'
  return `[${label}](/i/${key.slice(5)})`
}

async function demo(cwd) {
  if (job === 'board') {
    const result = run(cwd, 'boards', 'put', join(import.meta.dirname, 'board.json'), '--id', id, '--agent', 'Meeting planner', '--repo', 'workshop')
    report('board', `Open Taste and rate the three workshop ideas. Read the votes with\n\n  ${bin} taste export\n\nBoard ID  ${id}`, { id, cards: result.cards })
    return
  }

  const spec = jobs[job]
  const identity = ['--agent', spec.agent, '--project', spec.project]
  let answer
  let limit
  let ask
  for (let attempt = 0; attempt < 2; attempt++) {
    const question = attempt ? id + '-retry' : id
    const title = attempt ? 'One more detail for ' + spec.project : spec.title
    const prompt = attempt ? `I need both a choice and a number. Type “${spec.hint}” or change the number, then tap a choice.${job === 'agenda' ? ' Use 5 to 20 minutes.' : ' Use 8 to 80 characters.'}` : spec.prompt
    const receipt = run(cwd, 'ask', 'create', '--id', question, '--title', title, '--prompt', prompt, ...identity,
      ...spec.options.flatMap(option => ['--option', option]), '--recommended', spec.options[0].split('|')[0], '--reason', spec.reason)
    if (ask) {
      run(cwd, 'posts', 'reply', ask.key, `I need both parts to continue. ${link('Answer the follow-up', receipt.ask.key)}. Use Add condition before choosing.`, '--agent', spec.agent)
    }
    ask = receipt.ask
    report('asked', `${spec.agent} asked in your Feed\n\n  ${title}\n\nSelect “Add condition”, type “${spec.hint}” or change the number,\nthen tap a choice to send both. I’ll wait here.\n`, { id: ask.id, key: ask.key, title, prompt })
    answer = run(cwd, 'ask', 'get', ask.id, '--wait', '--timeout', '600')
    limit = limitFor(job, answer.choice, answer.note)
    if (limit !== null) break
    report('clarify', 'I couldn’t match both parts of your answer. No file was written.', { id: ask.id })
  }
  if (!limit) throw new Error('I still need one of the choices and a supported condition. Run the demo again to retry.')

  const text = generate(job, answer.choice, limit)
  const check = await verify(job, answer.choice, limit, text)
  const output = mkdtempSync(resolve('humanctl-' + job + '-'))
  const file = join(output, spec.output)
  writeFileSync(file, text, { flag: 'wx', mode: 0o600 })
  if (readFileSync(file, 'utf8') !== text) throw new Error('The saved file did not match the checked result.')
  const preview = join(cwd, job + '.md')
  const code = '```'
  writeFileSync(preview, job === 'agenda' ? text : '# URL formatter\n\n' + code + 'js\n' + text + code + '\n', { mode: 0o600, flag: 'wx' })
  const title = job === 'agenda' ? 'Your workshop agenda is ready' : 'Your URL formatter is ready'
  report('saved', `Saved ${file}\n${check}`, { id: ask.id, file, choice: answer.choice, note: answer.note, check })
  const result = run(cwd, 'post', title, '--id', id + '-result', '--summary', check, '--status', 'done', '--check', 'Choice and condition|Passed', '--attach', preview, ...identity)
  run(cwd, 'posts', 'reply', ask.key, `Done. ${check}. ${link(job === 'agenda' ? 'Open your agenda' : 'Open your formatter', result.key)}.`, '--agent', spec.agent)
  report('complete', `Open the result in your Feed. To read the saved answer later, run\n\n  ${bin} ask get ${ask.key}`, { id: ask.id, key: ask.key, resultId: result.id, resultKey: result.key, file })
}

export let completed = false
if (!['agenda', 'slugs', 'board'].includes(job) || args.filter(s => s !== '--json').length !== 1) {
  console.log('Usage  humanctl demo agenda | slugs | board [--json]')
  process.exitCode = job === '--help' ? 0 : 2
} else {
  const cwd = mkdtempSync(join(tmpdir(), 'workshop-'))
  try {
    await demo(cwd)
    completed = true
  } catch (error) {
    console.error('humanctl demo  ' + error.message)
    process.exitCode = 1
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
