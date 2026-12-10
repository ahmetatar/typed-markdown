// Phase 7 harness, offline (IMPLEMENTATION.md, phase 7 record): the task set is solvable and its expected values
// tell a finished document from an unfinished one; the loop sends the check's output back and stops at N; the reply
// parser, the value matcher, the summary and the CLI command lines. No model is called: a model here is a function
// that returns fixed replies.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NO_DOCUMENT, ROOT, buildPrompt, extractDocument, renderTables, runTask, summarize } from './harness.js'
import { commandFor, parseOutput } from './runners.js'
import { ANY, CHOICES, MAYBE, N, TASKS, match, setOf } from './tasks.js'

const reference = (/** @type {string} */ id) => readFileSync(join(import.meta.dirname, 'reference', `${id}.md`), 'utf8')
const fenced = (/** @type {string} */ text) => `Here it is.\n\n\`\`\`\`markdown\n${text}\`\`\`\`\n`

/** A model that gives these replies in turn and records its prompts. @param {string[]} replies */
function scripted(replies) {
  /** @type {string[]} */
  const prompts = []
  const model = async (/** @type {string} */ prompt) => {
    prompts.push(prompt)
    return { text: replies[Math.min(prompts.length - 1, replies.length - 1)] }
  }
  return { model, prompts }
}

test('phase 7 task set: twelve tasks, three per kind (write, add, change), N = 3', () => {
  assert.equal(N, 3)
  assert.deepEqual(
    TASKS.map((t) => `${t.kind}:${t.type}`),
    ['adr:write', 'adr:add', 'adr:change', 'rfc:write', 'rfc:add', 'rfc:change', 'runbook:write', 'runbook:add',
      'runbook:change', 'spec:write', 'spec:add', 'spec:change'],
  )
  assert.deepEqual(CHOICES.map((c) => c.codes), [['missing-token', 'token-extra'], ['heading-token'], ['label-format'], ['token-separator']])
})

for (const task of TASKS) {
  test(`phase 7 ${task.id}: the reference document is valid and finishes the task on the first reply`, async () => {
    const { model } = scripted([fenced(reference(task.id))])
    const r = await runTask(task, 'fake', model)
    assert.deepEqual(
      { valid: r.valid, success: r.success, mismatches: r.mismatches, rounds: r.rounds.length, codes: r.rounds[0].codes },
      { valid: true, success: true, mismatches: [], rounds: 1, codes: [] },
    )
  })
}

for (const task of TASKS.filter((t) => t.type !== 'write')) {
  test(`phase 7 ${task.id}: the file left as it was is valid but does not finish the task`, async () => {
    const { model } = scripted([fenced(readFileSync(join(ROOT, task.file), 'utf8'))])
    const r = await runTask(task, 'fake', model)
    assert.equal(r.valid, true)
    assert.equal(r.success, false)
    assert.ok(r.mismatches.length > 0)
  })
}

test('phase 7 adr-change: the mismatches name each value the task changes', async () => {
  const task = /** @type {import('./tasks.js').Task} */ (TASKS.find((t) => t.id === 'adr-change'))
  const { model } = scripted([fenced(readFileSync(join(ROOT, task.file), 'utf8'))])
  const r = await runTask(task, 'fake', model)
  assert.deepEqual(r.mismatches, [
    '$.Status.Status: expected "deprecated", found "accepted"',
    '$.Status.Date: expected "2026-12-10", found "2026-11-30"',
    '$.Status.Deciders: expected ["ana","bo","cem"] in any order, found ["ana","bo"]',
  ])
})

test('phase 7 loop: the check output goes back with the last version, and a fixed reply ends the run', async () => {
  const task = /** @type {import('./tasks.js').Task} */ (TASKS.find((t) => t.id === 'adr-write'))
  const broken = reference('adr-write').replace('- **Date:** `2026-12-10`', '- **Date**: `2026-12-10`')
  const { model, prompts } = scripted([fenced(broken), fenced(reference('adr-write'))])
  const r = await runTask(task, 'fake', model)
  assert.deepEqual(r.rounds.map((x) => x.codes), [['label-format'], []])
  assert.equal(r.success, true)
  assert.equal(prompts.length, 2)
  assert.ok(prompts[1].startsWith(prompts[0].slice(0, prompts[0].indexOf('Reply with'))))
  assert.ok(prompts[1].includes(`Your last version of \`${task.file}\`:\n\n\`\`\`\`markdown\n${broken}\`\`\`\``))
  assert.ok(prompts[1].includes(`\`tmd check ${task.file}\` reported:\n\n\`\`\`text\n${r.rounds[0].report.trimEnd()}\n\`\`\``))
  assert.match(r.rounds[0].report, /^examples\/adr\/0003-move-orders-to-a-service\.md:6:3 label-format /m)
})

test('phase 7 loop: a document that never checks clean stops after N replies, not valid', async () => {
  const task = /** @type {import('./tasks.js').Task} */ (TASKS.find((t) => t.id === 'adr-write'))
  const broken = reference('adr-write').replace('`proposed`', 'proposed')
  const { model, prompts } = scripted([fenced(broken)])
  const r = await runTask(task, 'fake', model)
  assert.equal(prompts.length, N)
  assert.deepEqual(r.rounds.map((x) => x.codes), [['missing-token'], ['missing-token'], ['missing-token']])
  assert.deepEqual({ valid: r.valid, success: r.success, mismatches: r.mismatches }, { valid: false, success: false, mismatches: [] })
})

test('phase 7 loop: a reply with no markdown block counts as a round and is answered with a note', async () => {
  const task = /** @type {import('./tasks.js').Task} */ (TASKS.find((t) => t.id === 'adr-write'))
  const { model, prompts } = scripted(['Sure, I can write that ADR.', fenced(reference('adr-write'))])
  const r = await runTask(task, 'fake', model)
  assert.deepEqual(r.rounds.map((x) => x.codes), [[NO_DOCUMENT], []])
  assert.equal(r.rounds[0].document, null)
  assert.ok(prompts[1].includes('Your last reply did not contain the file in a ````markdown block.'))
  assert.ok(!prompts[1].includes('reported:'))
})

test('phase 7 prompt: a new file is said not to exist; an edit shows the file; both end with the reply rule', () => {
  const [write, edit] = [TASKS[0], TASKS[1]]
  const p1 = buildPrompt({ task: write, card: 'CARD\n' })
  assert.equal(
    p1,
    [
      `You are working in a project whose Markdown documents are checked by typed-markdown. The file \`${write.file}\` must follow this format card exactly.`,
      '<format-card>\nCARD\n</format-card>',
      `\`${write.file}\` does not exist yet.`,
      `Task: ${write.instruction}`,
      `Reply with the complete content of \`${write.file}\` in one fenced block that opens with \`\`\`\`markdown (four backticks) and closes with \`\`\`\`, and nothing else.`,
    ].join('\n\n'),
  )
  const p2 = buildPrompt({ task: edit, card: 'CARD', before: '# T' })
  assert.ok(p2.includes(`The current content of \`${edit.file}\`:\n\n\`\`\`\`markdown\n# T\n\`\`\`\``))
})

test('phase 7 extractDocument: the outer markdown block, inner fences kept', () => {
  const inner = '# T\n\n```sh\nls\n```\n'
  assert.equal(extractDocument(`x\n\`\`\`\`markdown\n${inner}\`\`\`\`\ny`), inner)
  assert.equal(extractDocument('```md\n# T\n```'), '# T\n')
  assert.equal(extractDocument('~~~markdown\r\n# T\r\n~~~\r\n'), '# T\n')
  assert.equal(extractDocument('```markdown\n# T\n```\nmore\n```\n'), '# T\n```\nmore\n')
  assert.equal(extractDocument('````markdown\n# T\n```\n'), null)
  assert.equal(extractDocument('```js\nx\n```'), null)
  assert.equal(extractDocument('# T'), null)
  assert.equal(extractDocument('```markdown\n# T\n~~~\n'), null)
})

test('phase 7 match: exact values, whitespace runs as one space, sets, ANY and MAYBE, missing and extra keys', () => {
  assert.deepEqual(match({ a: 'x  y\nz' }, { a: 'x y z' }), [])
  assert.deepEqual(match({ a: 'x' }, { a: 'y' }), ['$.a: expected "y", found "x"'])
  assert.deepEqual(match({ a: ['b', 'a'] }, { a: setOf(['a', 'b']) }), [])
  assert.deepEqual(match({ a: ['a'] }, { a: setOf(['a', 'b']) }), ['$.a: expected ["a","b"] in any order, found ["a"]'])
  assert.deepEqual(match({}, { a: ANY }), ['$.a: missing'])
  assert.deepEqual(match({ a: 1 }, { a: ANY, b: MAYBE }), [])
  assert.deepEqual(match({ a: 1, c: 2 }, { a: 1 }), ['$.c: not expected'])
  assert.deepEqual(match({ a: [1, 2] }, { a: [1] }), ['$.a: expected 1 items, found 2'])
  assert.deepEqual(match({ a: [1, 3] }, { a: [1, 2] }), ['$.a[1]: expected 2, found 3'])
  assert.deepEqual(match({ a: false }, { a: true }), ['$.a: expected true, found false'])
  assert.deepEqual(match({ a: 'x' }, { a: [] }), ['$.a: expected a list, found "x"'])
  assert.deepEqual(match('x', { a: 1 }), ['$: expected an object, found "x"'])
})

/**
 * @param {string} model @param {string} task @param {string} kind @param {string[][]} codes @param {boolean} [matches]
 * @returns {import('./harness.js').RunRecord}
 */
function record(model, task, kind, codes, matches = true) {
  const valid = codes[codes.length - 1].length === 0
  const rounds = codes.map((c) => ({ prompt: '', reply: '', document: '', report: '', codes: c }))
  return { model, task, kind, rounds, valid, mismatches: valid && !matches ? ['$.x: missing'] : [], success: valid && matches }
}

test('phase 7 summary: per model and kind, and per contested choice', () => {
  const records = [
    record('m1', 'adr-write', 'adr', [[]]),
    record('m1', 'adr-add', 'adr', [['label-format', 'missing-token'], ['missing-token'], []]),
    record('m1', 'adr-change', 'adr', [[]], false),
    record('m2', 'adr-write', 'adr', [['heading-token'], ['heading-token'], ['heading-token', 'unknown-field']]),
  ]
  const s = summarize(records)
  assert.deepEqual(
    s.cells.map((c) => ({ ...c, codes: [...c.codes] })),
    [
      { model: 'm1', kind: 'adr', tasks: 3, firstValid: 2, success: 2, validNotDone: 1, roundsOfSuccess: [1, 3], codes: [['label-format', 1], ['missing-token', 2]] },
      { model: 'm2', kind: 'adr', tasks: 1, firstValid: 0, success: 0, validNotDone: 0, roundsOfSuccess: [], codes: [['heading-token', 3], ['unknown-field', 1]] },
    ],
  )
  assert.deepEqual(
    s.choices.map((c) => [c.id, c.runs, c.first, c.unfixed]),
    [
      ['values-as-code', 4, 1, []],
      ['heading-id-code', 4, 1, ['m2 adr-write']],
      ['bold-labels', 4, 1, []],
      ['token-separator', 4, 0, []],
    ],
  )
  assert.deepEqual([...s.unfixedCodes].map(([k, v]) => [k, [...v]]), [['heading-token', ['m2 adr-write']], ['unknown-field', ['m2 adr-write']]])
  assert.equal(
    renderTables(s),
    [
      '| Model | Kind | Valid on the first reply | Success within N | Valid but task not done | Replies used (successful runs) | Error codes, all replies |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| m1 | adr | 2/3 | 2/3 | 1 | 1, 3 | `missing-token` 2, `label-format` 1 |',
      '| m2 | adr | 0/1 | 0/1 | 0 | — | `heading-token` 3, `unknown-field` 1 |',
      '',
      '| Choice | Codes | Runs whose first reply broke it | Runs whose last reply still broke it |',
      '| --- | --- | --- | --- |',
      '| Values in backticks | `missing-token`, `token-extra` | 1/4 | none |',
      '| Heading ids in backticks | `heading-token` | 1/4 | m2 adr-write |',
      '| Labels as **Label:** | `label-format` | 1/4 | none |',
      '| Token lists separated by ", " | `token-separator` | 0/4 | none |',
      '',
      'Error codes left in the last reply of a run that never became valid:',
      '',
      '- `heading-token`: m2 adr-write',
      '- `unknown-field`: m2 adr-write',
      '',
    ].join('\n'),
  )
})

test('phase 7 runners: claude runs with no tools, settings or MCP, prompt on stdin; copilot with no tools or instructions', () => {
  assert.deepEqual(commandFor('claude', 'claude-haiku-5-5', 'P'), {
    command: 'claude',
    args: ['-p', '--model', 'claude-haiku-5-5', '--tools', '', '--system-prompt', 'You are a helpful assistant.',
      '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--output-format', 'json'],
    stdin: 'P',
  })
  assert.deepEqual(commandFor('copilot', 'gpt-6.2-sol', 'P'), {
    command: 'copilot',
    args: ['-p', 'P', '--model', 'gpt-6.2-sol', '--available-tools', '', '-s', '--no-custom-instructions',
      '--disable-builtin-mcps', '--no-auto-update'],
    stdin: '',
  })
  assert.deepEqual(parseOutput('claude', '{"result":"R","is_error":false,"modelUsage":{"claude-haiku-5-5":{}},"usage":{"output_tokens":3},"duration_ms":9}'), {
    text: 'R',
    meta: { modelUsage: ['claude-haiku-5-5'], usage: { output_tokens: 3 }, durationMs: 9 },
  })
  assert.throws(() => parseOutput('claude', '{"result":"quota","is_error":true}'), /claude reported an error: quota/)
  assert.deepEqual(parseOutput('copilot', 'R\n'), { text: 'R\n', meta: {} })
})
