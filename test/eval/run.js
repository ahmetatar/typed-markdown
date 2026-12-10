// Runs the evaluation: every task with every model, a few at a time, one JSON record per run in
// test/eval/runs/<date>/<model>/<task>.json. A record that exists is kept, so a stopped run resumes.
// A failed CLI call (not a bad reply) is retried twice, then the run stops.
//
//   node test/eval/run.js [--date 2026-12-10] [--models a,b] [--tasks x,y] [--concurrency 4]

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { ROOT, runTask } from './harness.js'
import { MODELS, modelFor } from './runners.js'
import { TASKS } from './tasks.js'

const { values } = parseArgs({
  options: {
    date: { type: 'string' },
    models: { type: 'string' },
    tasks: { type: 'string' },
    concurrency: { type: 'string', default: '4' },
  },
})
if (!values.date) throw new Error('--date is required: the run directory is test/eval/runs/<date>')
const models = values.models ? MODELS.filter((m) => values.models?.split(',').includes(m.name)) : MODELS
const tasks = values.tasks ? TASKS.filter((t) => values.tasks?.split(',').includes(t.id)) : TASKS
const out = join(ROOT, 'test', 'eval', 'runs', values.date)

const jobs = models.flatMap((m) => tasks.map((t) => ({ m, t, file: join(out, m.name, `${t.id}.json`) })))
const todo = jobs.filter((j) => !existsSync(j.file))
console.log(`${todo.length} of ${jobs.length} runs to do`)

/** @param {{ name: string, cli: string, id: string }} m */
function retrying(m) {
  const model = modelFor(m)
  return async (/** @type {string} */ prompt) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await model(prompt)
      } catch (e) {
        if (attempt === 3) throw e
        console.error(`${m.name}: ${/** @type {Error} */ (e).message.split('\n')[0]}; retrying`)
      }
    }
  }
}

let next = 0
async function worker() {
  while (next < todo.length) {
    const { m, t, file } = todo[next++]
    const record = await runTask(t, m.name, retrying(m))
    mkdirSync(join(out, m.name), { recursive: true })
    writeFileSync(file, `${JSON.stringify({ date: values.date, ...record }, null, 2)}\n`)
    console.log(`${m.name} ${t.id}: ${record.success ? 'success' : record.valid ? 'valid, task not done' : 'invalid'} in ${record.rounds.length}`)
  }
}
await Promise.all(Array.from({ length: Number(values.concurrency) }, worker))
