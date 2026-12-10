// Prints the results tables for one run directory: node test/eval/report.js 2026-12-10

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, renderTables, summarize } from './harness.js'
import { MODELS } from './runners.js'
import { TASKS } from './tasks.js'

const date = process.argv[2]
if (!date) throw new Error('usage: node test/eval/report.js <date>')
const dir = join(ROOT, 'test', 'eval', 'runs', date)
const order = (/** @type {string} */ m) => MODELS.findIndex((x) => x.name === m)
const records = readdirSync(dir)
  .sort((a, b) => order(a) - order(b))
  .flatMap((m) =>
    TASKS.map((t) => t.id)
      .filter((id) => readdirSync(join(dir, m)).includes(`${id}.json`))
      .map((id) => JSON.parse(readFileSync(join(dir, m, `${id}.json`), 'utf8'))),
  )
process.stdout.write(renderTables(summarize(records)))
