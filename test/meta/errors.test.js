// Error catalogue (IMPLEMENTATION.md 7.2): every code in docs/errors.md has an example and appears in a fixture,
// every code a fixture expects is documented, and every code raised in src/ is documented.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, loadFixtures } from '../cases/fixtures.cases.js'
import { PROJECTS } from '../cases/cli.cases.js'

const catalogue = readFileSync(join(ROOT, 'docs', 'errors.md'), 'utf8')
const entries = catalogue.split(/^(?=### `[a-z]+(?:-[a-z0-9]+)*`$)/m).slice(1)
/** @type {Map<string, string>} */
const documented = new Map(entries.map((e) => [/^### `([^`]+)`/.exec(e)?.[1] ?? '', e]))
// Codes expected by document fixtures and by project fixtures (test/projects/<name>/expected.json).
const projectCodes = readdirSync(PROJECTS).flatMap((p) =>
  JSON.parse(readFileSync(join(PROJECTS, p, 'expected.json'), 'utf8')).errors.map((/** @type {{ code: string }} */ e) => e.code),
)
const used = new Set([...loadFixtures().flatMap((f) => (f.expected.errors ?? []).map((e) => e.code)), ...projectCodes])

test('errors: every documented code has an example', () => {
  for (const [code, entry] of documented) assert.match(entry, /^`{3,}md$/m, code)
})

test('errors: every documented code appears in a fixture or a project fixture', () => {
  for (const code of documented.keys()) assert.ok(used.has(code), code)
})

test('errors: every code a fixture expects is documented', () => {
  for (const code of used) assert.ok(documented.has(code), code)
})

// Codes are raised as ctx.error('<code>', …) or, in project.js, report('<code>', …); source.js names its issue code in
// a type (code: '…').
const readerExists = existsSync(join(ROOT, 'src', 'read.js'))
test('errors: every code raised in src/ is documented', readerExists ? {} : { todo: 'reader arrives in phase 3' }, () => {
  const files = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.js') && !f.startsWith('vendor'),
  )
  let found = 0
  for (const f of files) {
    for (const m of readFileSync(join(ROOT, 'src', f), 'utf8').matchAll(/(?:\bcode: |\.error\(|\breport\()'([a-z0-9-]+)'/g)) {
      found++
      assert.ok(documented.has(m[1]), `${m[1]} (src/${f})`)
    }
  }
  assert.ok(found > 0, 'the scan finds the codes raised in src/')
})
