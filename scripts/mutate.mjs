// Mutation check (IMPLEMENTATION.md 7.4). For each planted bug in test/mutants.json: replace `find` (which must occur
// exactly once) with `replace` in `file`, run the named test, expect it to fail, restore the file.
// Usage: node scripts/mutate.mjs [--only <id>]
import { readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * @typedef {object} Mutant
 * @property {string} id
 * @property {string} file     path from the repository root
 * @property {string} find     exact text, must occur once
 * @property {string} replace
 * @property {string} test     test file that must fail
 * @property {string} name     a substring of the test name that must fail
 * @property {string} [equivalent] reason no behaviour can tell the mutant apart; it is then not run
 */

/** @type {{ mutants: Mutant[] }} */
const { mutants } = JSON.parse(readFileSync(join(root, 'test/mutants.json'), 'utf8'))
const onlyAt = process.argv.indexOf('--only')
const only = onlyAt > 0 ? process.argv[onlyAt + 1] : undefined

const ids = new Set()
for (const m of mutants) {
  if (ids.has(m.id)) fail(`duplicate mutant id ${m.id}`)
  ids.add(m.id)
}

/** @param {string} msg */
function fail(msg) {
  console.error(msg)
  process.exit(2)
}

// node --test runs each test file in a child process of its own. Killing only the runner on a timeout would leave
// that child running the mutated code forever (an endless loop, reparented to launchd), so the test runs in its own
// process group and the whole group is killed.
/**
 * @param {string} test
 * @param {string} name
 * @returns {Promise<{ failed: boolean, ran: number, timedOut: boolean }>}
 */
function run(test, name) {
  const pattern = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const child = spawn(process.execPath, ['--test', '--test-reporter=spec', `--test-name-pattern=${pattern}`, test], {
    cwd: root,
    env: { ...process.env, TMD_SEED: '1' },
    stdio: ['ignore', 'pipe', 'ignore'],
    detached: true,
  })
  running = child
  let stdout = ''
  child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk))
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true // a mutant that makes a loop endless counts as caught
    killGroup(child)
  }, 60_000)
  return new Promise((resolve) => {
    child.on('close', (status) => {
      clearTimeout(timer)
      killGroup(child) // the runner may exit before a test file child it started
      running = undefined
      // A pattern that matches no test still runs the file as one test, so count the tests whose name holds `name`.
      const ran = stdout.split('\n').filter((l) => /^\s*[✔✖]/.test(l) && l.includes(name)).length
      resolve({ failed: timedOut || status !== 0, ran, timedOut })
    })
  })
}

/** @type {import('node:child_process').ChildProcess | undefined} */
let running

/** @param {import('node:child_process').ChildProcess} child */
function killGroup(child) {
  try {
    process.kill(-(/** @type {number} */ (child.pid)), 'SIGKILL')
  } catch {
    // the group is already gone
  }
}

/** @type {{ file: string, original: string } | undefined} */
let applied
const restore = () => {
  if (applied) writeFileSync(join(root, applied.file), applied.original)
  applied = undefined
}
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
  process.on(signal, () => {
    if (running) killGroup(running)
    restore()
    process.exit(130)
  })
}

const selected = mutants.filter((m) => !only || m.id === only)
if (only && selected.length === 0) fail(`no mutant ${only}`)

// Baseline: every named test passes on the unmutated code, and the name matches at least one test.
for (const key of new Set(selected.filter((m) => !m.equivalent).map((m) => `${m.test}\0${m.name}`))) {
  const [test, name] = key.split('\0')
  const r = await run(test, name)
  if (r.failed || r.ran === 0) fail(`baseline: ${test} "${name}" ${r.ran === 0 ? 'matches no test' : 'fails'}`)
}

let survived = 0
for (const m of selected) {
  if (m.equivalent) {
    console.log(`equivalent  ${m.id}: ${m.equivalent}`)
    continue
  }
  const path = join(root, m.file)
  const original = readFileSync(path, 'utf8')
  const count = original.split(m.find).length - 1
  if (count !== 1) fail(`${m.id}: "find" occurs ${count} times in ${m.file}, expected once`)
  applied = { file: m.file, original }
  try {
    writeFileSync(path, original.replace(m.find, () => m.replace))
    const r = await run(m.test, m.name)
    if (r.failed) console.log(`killed      ${m.id}${r.timedOut ? ' (timeout)' : ''}`)
    else {
      survived++
      console.log(`SURVIVED    ${m.id} (${m.test} "${m.name}" still passes)`)
    }
  } finally {
    restore()
  }
}

console.log(`\n${selected.length} mutants, ${survived} survived`)
process.exit(survived ? 1 : 0)
