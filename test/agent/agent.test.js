// Agent side (IMPLEMENTATION.md 7.2, phase 6): agent/SKILL.md names only real tmd commands and its example works,
// the plugin copy of the skill is the same file, the plugin and marketplace manifests point at each other and at this
// package's version, and the hook command, fed recorded PostToolUse payloads for the example documents, checks only
// matched files and reports errors as the hook contract wants (stderr, exit 2).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { USAGE, run } from '../../src/cli.js'
import { ROOT } from '../cases/fixtures.cases.js'

const SKILL = readFileSync(join(ROOT, 'agent', 'SKILL.md'), 'utf8')
const PLUGIN = join(ROOT, 'agent', 'claude-plugin')
/** @param {string} p */
const json = (p) => JSON.parse(readFileSync(p, 'utf8'))
const pkg = json(join(ROOT, 'package.json'))
const minor = pkg.version.split('.').slice(0, 2).join('.')

/**
 * Runs tmd in-process.
 * @param {string[]} args @param {string} cwd @param {string} [input]
 */
async function tmd(args, cwd, input = '') {
  let out = ''
  let err = ''
  const code = await run(args, { cwd, out: (s) => (out += s), err: (s) => (err += s), input: async () => input })
  return { code, out, err }
}

/** A new project holding a copy of examples/ and a config with the adr, rfc and runbook kinds. */
function examplesProject() {
  const dir = mkdtempSync(join(tmpdir(), 'tmd-agent-'))
  cpSync(join(ROOT, 'examples'), join(dir, 'examples'), { recursive: true })
  const config = `${['adr', 'rfc', 'runbook']
    .map((k, i) => `import s${i} from './examples/${k}/schema.js'`)
    .join('\n')}
export default (c) => ({
  kinds: {
    adr: { match: 'examples/adr/*.md', schema: s0(c) },
    rfc: { match: 'examples/rfc/*.md', schema: s1(c) },
    runbook: { match: 'examples/runbook/*.md', schema: s2(c) },
  },
})
`
  writeFileSync(join(dir, 'typed-markdown.config.mjs'), config)
  return dir
}

const ADR2 = 'examples/adr/0002-store-orders-in-postgresql.md'

/**
 * A PostToolUse payload as Claude Code sends it.
 * @param {string} cwd @param {string} tool @param {Record<string, unknown>} input
 */
const payload = (cwd, tool, input) =>
  JSON.stringify({
    session_id: 'abc123',
    transcript_path: '/home/u/.claude/projects/p/abc123.jsonl',
    cwd,
    permission_mode: 'default',
    hook_event_name: 'PostToolUse',
    tool_name: tool,
    tool_input: input,
    tool_response: { filePath: input.file_path, success: true },
  })

// ---------------------------------------------------------------------------------------------------------------
// SKILL.md

test('agent SKILL.md: has a name and a description in its frontmatter', () => {
  const m = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(SKILL)
  assert.ok(m, 'frontmatter')
  assert.equal(m[1], 'typed-markdown')
  assert.ok(m[2].length > 0)
})

test('agent SKILL.md: every tmd command it names exists, and it names the ones an agent needs', () => {
  const commands = new Set([...USAGE.matchAll(/^ {2}([a-z]+)\b/gm)].map((m) => m[1]))
  const named = new Set([...SKILL.matchAll(/`tmd ([a-z]+)\b/g)].map((m) => m[1]))
  for (const c of named) assert.ok(commands.has(c), `tmd ${c}`)
  assert.deepEqual([...named].sort(), ['card', 'check', 'fmt', 'get', 'set', 'template'])
})

test('agent SKILL.md: the npx fallback names this package at its minor version', () => {
  assert.ok(SKILL.includes(`\`npx --yes typed-markdown@${minor} …\``), minor)
})

test('agent SKILL.md: its tmd set example sets the value it says, on an example ADR', async () => {
  const dir = examplesProject()
  const m = /`tmd set \S+ (\S+) '([^']+)'`/.exec(SKILL)
  assert.ok(m, 'a tmd set example')
  const file = 'examples/adr/0001-store-orders-in-memory.md'
  const before = readFileSync(join(dir, file), 'utf8')
  assert.deepEqual(await tmd(['set', file, m[1], m[2]], dir), { code: 0, out: '', err: '' })
  assert.equal(readFileSync(join(dir, file), 'utf8'), before.replace('- **Status:** `superseded`', '- **Status:** `accepted`'))
  assert.deepEqual(await tmd(['get', file, m[1]], dir), { code: 0, out: '"accepted"\n', err: '' })
})

test('agent plugin: the plugin skill is a copy of agent/SKILL.md', () => {
  assert.equal(readFileSync(join(PLUGIN, 'skills', 'typed-markdown', 'SKILL.md'), 'utf8'), SKILL)
})

// ---------------------------------------------------------------------------------------------------------------
// manifests

test('agent plugin: plugin.json names the plugin and carries the package version', () => {
  const p = json(join(PLUGIN, '.claude-plugin', 'plugin.json'))
  assert.equal(p.name, 'typed-markdown')
  assert.equal(p.version, pkg.version)
  assert.equal(p.license, pkg.license)
})

test('agent plugin: the marketplace lists the plugin at agent/claude-plugin', () => {
  const m = json(join(ROOT, '.claude-plugin', 'marketplace.json'))
  assert.equal(m.plugins.length, 1)
  assert.equal(m.plugins[0].name, 'typed-markdown')
  assert.equal(m.plugins[0].source, './agent/claude-plugin')
  assert.ok(existsSync(join(ROOT, m.plugins[0].source, '.claude-plugin', 'plugin.json')))
})

test('agent plugin: hooks.json runs tmd hook from this package after Write, Edit and MultiEdit, and nothing else', () => {
  const h = json(join(PLUGIN, 'hooks', 'hooks.json')).hooks
  assert.deepEqual(Object.keys(h), ['PostToolUse'])
  assert.equal(h.PostToolUse.length, 1)
  const { matcher, hooks } = h.PostToolUse[0]
  const re = new RegExp(`^(?:${matcher})$`)
  for (const tool of ['Write', 'Edit', 'MultiEdit']) assert.ok(re.test(tool), tool)
  for (const tool of ['Read', 'Bash', 'NotebookEdit', 'WriteFile']) assert.ok(!re.test(tool), tool)
  assert.deepEqual(hooks, [{ type: 'command', command: `npx --yes typed-markdown@${minor} hook`, timeout: 60 }])
})

// ---------------------------------------------------------------------------------------------------------------
// the hook on the example documents

test('agent hook: a Write of a clean example document, or of a file no kind matches: exit 0, no output', async () => {
  const dir = examplesProject()
  for (const file of [ADR2, 'examples/rfc/retry-failed-webhooks.md', 'examples/runbook/orders-api-5xx.md']) {
    const r = await tmd(['hook'], ROOT, payload(dir, 'Write', { file_path: join(dir, file), content: '' }))
    assert.deepEqual(r, { code: 0, out: '', err: '' }, file)
  }
  writeFileSync(join(dir, 'NOTES.md'), '# anything\n')
  assert.deepEqual(await tmd(['hook'], ROOT, payload(dir, 'Write', { file_path: join(dir, 'NOTES.md'), content: '' })), { code: 0, out: '', err: '' })
})

test('agent hook: an Edit that misspells a label in an ADR: its error on stderr, exit 2', async () => {
  const dir = examplesProject()
  const abs = join(dir, ADR2)
  writeFileSync(abs, readFileSync(abs, 'utf8').replace('- **Deciders:**', '- **Decider:**'))
  const r = await tmd(['hook'], ROOT, payload(dir, 'Edit', { file_path: abs, old_string: '**Deciders:**', new_string: '**Decider:**' }))
  assert.deepEqual(r, {
    code: 2,
    out: '',
    err:
      `typed-markdown: ${ADR2} does not read cleanly against its schema\n` +
      `${ADR2}:7:3 unknown-field unknown field "Decider". Did you mean "Deciders"?\n` +
      '1 error in 1 file\n',
  })
})

test('agent hook: an ADR that names a superseded file that is gone: missing-path, exit 2', async () => {
  const dir = examplesProject()
  rmSync(join(dir, 'examples/adr/0001-store-orders-in-memory.md'))
  const r = await tmd(['hook'], ROOT, payload(dir, 'Edit', { file_path: join(dir, ADR2), old_string: 'a', new_string: 'a' }))
  assert.deepEqual(r, {
    code: 2,
    out: '',
    err:
      `typed-markdown: ${ADR2} does not read cleanly against its schema\n` +
      `${ADR2}:8:19 missing-path "0001-store-orders-in-memory.md" does not exist in examples/adr/\n` +
      '1 error in 1 file\n',
  })
})
