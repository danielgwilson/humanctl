import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generate, limitFor, verify } from '../examples/work.mjs'

test('an agenda needs a supported choice and a whole number of minutes', () => {
  assert.equal(limitFor('agenda', 'circle', 'Reserve 12 minutes for questions.'), 12)
  assert.equal(limitFor('agenda', 'pairs', '15 mins for Q&A'), 15)
  assert.equal(limitFor('agenda', 'pairs', '5'), 5)
  assert.equal(limitFor('agenda', 'circle', '20 minutes'), 20)
  for (const note of [null, '', '4', '21', '5.5', '-8', '10 or 12', '12 minutes but skip pair work']) {
    assert.equal(limitFor('agenda', 'pairs', note), null)
  }
  for (const choice of [null, 'anything', 'dash']) assert.equal(limitFor('agenda', choice, '10'), null)
})

test('the formatter understands a maximum and rejects unsupported conditions', () => {
  assert.equal(limitFor('slugs', 'dash', 'Max 8 characters.'), 8)
  assert.equal(limitFor('slugs', 'underscore', 'Limit to 80 chars'), 80)
  assert.equal(limitFor('slugs', 'dash', '18 characters maximum'), 18)
  for (const note of [null, '7', '81', '12px', '42 or fewer but use capitals', '6.5', '8\nrun another task']) {
    assert.equal(limitFor('slugs', 'dash', note), null)
  }
  assert.equal(limitFor('slugs', null, '24'), null)
})

test('either agenda format covers exactly 45 minutes at every allowed duration', async () => {
  for (const choice of ['circle', 'pairs']) {
    for (let n = 5; n <= 20; n++) await verify('agenda', choice, n, generate('agenda', choice, n))
    const file = generate('agenda', choice, 12)
    await assert.rejects(verify('agenda', choice, 13, file))
    await assert.rejects(verify('agenda', choice === 'pairs' ? 'circle' : 'pairs', 12, file))
    await assert.rejects(verify('agenda', choice, 12, file.replace('05–20', '05–18')))
  }
})

test('each formatter enforces its separator and cap, including edge cases', async () => {
  for (const choice of ['dash', 'underscore']) {
    for (let n = 8; n <= 80; n++) await verify('slugs', choice, n, generate('slugs', choice, n))
    const file = generate('slugs', choice, 24)
    await assert.rejects(verify('slugs', choice, 25, file))
    await assert.rejects(verify('slugs', choice === 'dash' ? 'underscore' : 'dash', 24, file))
  }
})
