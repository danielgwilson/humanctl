// The website, CLI skill and repository should teach the same workflow.
import { readFileSync, writeFileSync } from 'node:fs'

function sync(file, title, description, content) {
  const text = ['---', 'title: ' + title, 'description: ' + description, '---', '', content.trim(), ''].join('\n')
  if (process.argv.includes('--write')) writeFileSync(file, text)
  else if (text !== readFileSync(file, 'utf8')) throw new Error('Stale ' + file + '. Run npm run guides:write.')
}

const skill = readFileSync('.agents/skills/humanctl/SKILL.md', 'utf8').split('# humanctl\n')[1]
sync('content/docs/agents.mdx', 'For agents', 'The bundled humanctl skill. Ask, wait, check both parts of the answer and share the result.',
  skill.replace('## Find your way back', '## Hearing your person').replace('## Ask once and keep working', '## Asking a question').replace('## Learn what the person likes', '## Boards'))

const hosting = readFileSync('docs/hosting.md', 'utf8').split('\n').slice(1).join('\n')
sync('content/docs/self-hosting.mdx', 'Self-hosting', 'Pair a phone, run a private server, link another machine, back up your data or use a sign-in proxy.', hosting)
