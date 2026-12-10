// The phase 7 evaluation loop (IMPLEMENTATION.md, phase 7 record). For one task and one model: the model gets the
// kind's format card, the file as it is (for an edit) and the instruction, and replies with the whole file; the file
// is written into a fresh copy of the project and `tmd check` runs on it; its output goes back to the model, up to N
// replies. A run succeeds when the check is clean and the file reads to the task's expected value.
//
// The model is a function from a prompt to a reply (runners.js), so the loop runs offline in the tests.

import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as combinators from '../../src/index.js'
import { run } from '../../src/cli.js'
import { CHOICES, N, match } from './tasks.js'

export const ROOT = join(import.meta.dirname, '..', '..')

/**
 * Each kind's schema module and config glob, as in the repository's config.
 * @type {Record<string, { schema: string, match: string }>}
 */
export const KINDS = {
  adr: { schema: 'examples/adr/schema.js', match: 'examples/adr/*.md' },
  rfc: { schema: 'examples/rfc/schema.js', match: 'examples/rfc/*.md' },
  runbook: { schema: 'examples/runbook/schema.js', match: 'examples/runbook/*.md' },
  spec: { schema: 'examples/features/schemas/spec.js', match: 'examples/features/*/spec.md' },
}

/** @typedef {import('./tasks.js').Task} Task */
/** @typedef {(prompt: string) => Promise<{ text: string, meta?: unknown }>} Model */

/**
 * @typedef {object} Round
 * @property {string} prompt
 * @property {string} reply
 * @property {unknown} [meta] what the runner reported (model, tokens, time)
 * @property {string | null} document the file taken from the reply, null when it had none
 * @property {string} report what `tmd check` printed (or the note sent when the reply had no file)
 * @property {string[]} codes the error codes, in the check's order; `no-document` when the reply had no file
 *
 * @typedef {object} RunRecord
 * @property {string} task
 * @property {string} kind
 * @property {string} model
 * @property {Round[]} rounds
 * @property {boolean} valid the last round's check was clean
 * @property {string[]} mismatches how the last valid document's value differs from the expected one
 * @property {boolean} success valid and no mismatches
 */

/** The code for a reply that held no file. */
export const NO_DOCUMENT = 'no-document'

/** @param {string} kind @returns {Promise<any>} */
async function schemaOf(kind) {
  const mod = await import(pathToFileURL(join(ROOT, KINDS[kind].schema)).href)
  return mod.default(combinators)
}

/**
 * Runs tmd in-process in `cwd`.
 * @param {string[]} args @param {string} cwd
 */
async function tmd(args, cwd) {
  let out = ''
  const io = { cwd, out: (/** @type {string} */ s) => (out += s), err: (/** @type {string} */ s) => (out += s), input: async () => '' }
  const code = await run(args, io)
  return { code, out }
}

/** The format card for a kind, as `tmd card <kind>` prints it in the evaluation project. @param {string} kind */
export async function cardOf(kind) {
  const dir = project({})
  try {
    return (await tmd(['card', kind], dir)).out
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * A fresh project: a copy of examples/, a config with the four kinds, and the task's extra files.
 * @param {Record<string, string>} setup @returns {string} its directory
 */
export function project(setup) {
  const dir = mkdtempSync(join(tmpdir(), 'tmd-eval-'))
  cpSync(join(ROOT, 'examples'), join(dir, 'examples'), { recursive: true })
  const kinds = Object.entries(KINDS)
  const config = `${kinds.map(([k, v]) => `import ${k} from './${v.schema}'`).join('\n')}
export default (c) => ({
  kinds: {
${kinds.map(([k, v]) => `    ${k}: { match: '${v.match}', schema: ${k}(c) },`).join('\n')}
  },
})
`
  writeFileSync(join(dir, 'typed-markdown.config.js'), config)
  writeFileSync(join(dir, 'package.json'), '{ "type": "module" }\n')
  for (const [file, text] of Object.entries(setup)) write(dir, file, text)
  return dir
}

/** @param {string} dir @param {string} file @param {string} text */
function write(dir, file, text) {
  mkdirSync(dirname(join(dir, file)), { recursive: true })
  writeFileSync(join(dir, file), text)
}

/**
 * The file in a reply: the content of its first fenced block whose info string is `markdown` or `md`, up to the last
 * line that closes it (a fence of the same character, at least as long, with nothing after it). Inner fences, such as
 * a runbook's `sh` block, stay inside. Null when the reply has no such block.
 * @param {string} reply @returns {string | null}
 */
export function extractDocument(reply) {
  const lines = reply.replace(/\r\n?/g, '\n').split('\n')
  const start = lines.findIndex((l) => /^(`{3,}|~{3,})\s*(markdown|md)\s*$/i.test(l))
  if (start < 0) return null
  const fence = /** @type {RegExpMatchArray} */ (lines[start].match(/^(`{3,}|~{3,})/))[1]
  let end = -1
  for (let i = lines.length - 1; i > start; i--) {
    const m = lines[i].match(/^(`{3,}|~{3,})\s*$/)
    if (m && m[1][0] === fence[0] && m[1].length >= fence.length) {
      end = i
      break
    }
  }
  if (end < 0) return null
  return `${lines.slice(start + 1, end).join('\n')}\n`
}

/** @param {string} text */
const block = (text) => `\`\`\`\`markdown\n${text.endsWith('\n') ? text : `${text}\n`}\`\`\`\``

/**
 * The prompt for one round. The first round has the card, the file as it is (for an edit) and the instruction; a
 * later round adds the model's last version and what the check said about it.
 * @param {{ task: Task, card: string, before?: string, last?: { document: string | null, report: string } }} p
 */
export function buildPrompt({ task, card, before, last }) {
  const parts = [
    `You are working in a project whose Markdown documents are checked by typed-markdown. The file \`${task.file}\` must follow this format card exactly.`,
    `<format-card>\n${card.trimEnd()}\n</format-card>`,
  ]
  if (before !== undefined) parts.push(`The current content of \`${task.file}\`:\n\n${block(before)}`)
  else parts.push(`\`${task.file}\` does not exist yet.`)
  parts.push(`Task: ${task.instruction}`)
  if (last) {
    parts.push(
      last.document === null
        ? 'Your last reply did not contain the file in a ````markdown block.'
        : `Your last version of \`${task.file}\`:\n\n${block(last.document)}`,
    )
    if (last.document !== null) parts.push(`\`tmd check ${task.file}\` reported:\n\n\`\`\`text\n${last.report.trimEnd()}\n\`\`\``)
    parts.push('Fix the problems.')
  }
  parts.push(`Reply with the complete content of \`${task.file}\` in one fenced block that opens with \`\`\`\`markdown (four backticks) and closes with \`\`\`\`, and nothing else.`)
  return parts.join('\n\n')
}

/**
 * Runs one task with one model.
 * @param {Task} task @param {string} modelName @param {Model} model @param {{ rounds?: number }} [opts]
 * @returns {Promise<RunRecord>}
 */
export async function runTask(task, modelName, model, { rounds = N } = {}) {
  const schema = await schemaOf(task.kind)
  const card = await cardOf(task.kind)
  const dir = project(task.setup ?? {})
  try {
    let before
    try {
      before = readFileSync(join(dir, task.file), 'utf8')
    } catch {
      before = undefined
    }
    const expected = task.expected(before === undefined ? undefined : combinators.read(before, schema).value)
    /** @type {Round[]} */
    const done = []
    /** @type {{ document: string | null, report: string } | undefined} */
    let last
    let valid = false
    /** @type {string[]} */
    let mismatches = []
    for (let i = 0; i < rounds; i++) {
      const prompt = buildPrompt({ task, card, before, last })
      const { text, meta } = await model(prompt)
      const document = extractDocument(text)
      /** @type {Round} */
      let round
      if (document === null) {
        round = { prompt, reply: text, meta, document, report: '', codes: [NO_DOCUMENT] }
      } else {
        write(dir, task.file, document)
        const checked = await tmd(['check', task.file], dir)
        const json = JSON.parse((await tmd(['check', task.file, '--json'], dir)).out)
        round = {
          prompt,
          reply: text,
          meta,
          document,
          report: checked.out,
          codes: json.errors.map((/** @type {{ code: string }} */ e) => e.code),
        }
      }
      done.push(round)
      last = { document: round.document, report: round.report }
      if (round.codes.length === 0) {
        valid = true
        mismatches = match(combinators.read(/** @type {string} */ (document), schema).value, expected)
        break
      }
    }
    return { task: task.id, kind: task.kind, model: modelName, rounds: done, valid, mismatches, success: valid && mismatches.length === 0 }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * The numbers RESULTS.md reports, per model and kind: tasks, first-attempt validity, success within N, the replies
 * used by the successful runs, and the error codes over all rounds by count. Per contested choice: in how many runs
 * the first reply broke it, and in how many the last reply still did.
 * @param {RunRecord[]} records
 */
export function summarize(records) {
  /** @type {Map<string, { model: string, kind: string, tasks: number, firstValid: number, success: number, validNotDone: number, roundsOfSuccess: number[], codes: Map<string, number> }>} */
  const cells = new Map()
  for (const r of records) {
    const key = `${r.model}\u0000${r.kind}`
    let c = cells.get(key)
    if (!c) cells.set(key, (c = { model: r.model, kind: r.kind, tasks: 0, firstValid: 0, success: 0, validNotDone: 0, roundsOfSuccess: [], codes: new Map() }))
    c.tasks++
    if (r.rounds[0].codes.length === 0) c.firstValid++
    if (r.success) {
      c.success++
      c.roundsOfSuccess.push(r.rounds.length)
    } else if (r.valid) c.validNotDone++
    for (const round of r.rounds) for (const code of round.codes) c.codes.set(code, (c.codes.get(code) ?? 0) + 1)
  }
  const choices = CHOICES.map((ch) => {
    const broke = (/** @type {Round} */ round) => round.codes.some((code) => ch.codes.includes(code))
    const first = records.filter((r) => broke(r.rounds[0]))
    const unfixed = first.filter((r) => broke(r.rounds[r.rounds.length - 1]))
    return { ...ch, runs: records.length, first: first.length, unfixed: unfixed.map((r) => `${r.model} ${r.task}`) }
  })
  /** @type {Map<string, Set<string>>} */
  const unfixedCodes = new Map()
  for (const r of records) {
    if (r.valid) continue
    for (const code of r.rounds[r.rounds.length - 1].codes) {
      const runs = unfixedCodes.get(code) ?? new Set()
      runs.add(`${r.model} ${r.task}`)
      unfixedCodes.set(code, runs)
    }
  }
  return { cells: [...cells.values()], choices, unfixedCodes }
}

/** @param {Map<string, number>} codes */
const topCodes = (codes) =>
  [...codes]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([code, n]) => `\`${code}\` ${n}`)
    .join(', ') || '—'

/**
 * The results tables in Markdown.
 * @param {ReturnType<typeof summarize>} s
 */
export function renderTables(s) {
  const rows = s.cells.map((c) => {
    const rounds = c.roundsOfSuccess.length ? c.roundsOfSuccess.join(', ') : '—'
    return `| ${c.model} | ${c.kind} | ${c.firstValid}/${c.tasks} | ${c.success}/${c.tasks} | ${c.validNotDone} | ${rounds} | ${topCodes(c.codes)} |`
  })
  const choiceRows = s.choices.map(
    (ch) => `| ${ch.name} | ${ch.codes.map((c) => `\`${c}\``).join(', ')} | ${ch.first}/${ch.runs} | ${ch.unfixed.length ? ch.unfixed.join('; ') : 'none'} |`,
  )
  const unfixed = [...s.unfixedCodes]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([code, runs]) => `- \`${code}\`: ${[...runs].join('; ')}`)
  return [
    '| Model | Kind | Valid on the first reply | Success within N | Valid but task not done | Replies used (successful runs) | Error codes, all replies |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '| Choice | Codes | Runs whose first reply broke it | Runs whose last reply still broke it |',
    '| --- | --- | --- | --- |',
    ...choiceRows,
    '',
    'Error codes left in the last reply of a run that never became valid:',
    '',
    ...(unfixed.length ? unfixed : ['- none']),
    '',
  ].join('\n')
}
