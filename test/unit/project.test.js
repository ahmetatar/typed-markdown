// Project layer (IMPLEMENTATION.md phase 5): config loading, globs, file listing, ref() and path() across documents.
// The project fixtures in test/projects/<name>/ hold a config, documents and an expected.json written by hand.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CONFIG_NAME, ConfigError, Project, checkProject, findConfig, globToRegExp, listFiles, loadConfig, normalizeConfig, projectFiles,
} from '../../src/project.js'
import * as c from '../../src/schema/index.js'
import { ROOT } from '../cases/fixtures.cases.js'
import { PROJECTS, copyProject, reduceProjectError } from '../cases/cli.cases.js'

const tmp = () => mkdtempSync(join(tmpdir(), 'tmd-project-'))

/** Writes files under a new temporary directory. @param {Record<string, string>} files */
function project(files) {
  const dir = tmp()
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  return dir
}

const titled = () => c.doc({ title: c.text() })

// ---------------------------------------------------------------------------------------------------------------
// project fixtures

for (const name of readdirSync(PROJECTS).sort()) {
  test(`project fixture ${name}: checkProject reports exactly the expected errors`, async () => {
    const root = join(PROJECTS, name)
    const { project: p } = await loadConfig(join(root, CONFIG_NAME))
    const expected = JSON.parse(readFileSync(join(root, 'expected.json'), 'utf8'))
    assert.deepEqual(checkProject(p, root).map(reduceProjectError), expected.errors)
  })
}

test('project fixture refs: every fix removes its error and adds none', async () => {
  const root = copyProject('refs')
  const { project: p } = await loadConfig(join(root, CONFIG_NAME))
  const before = checkProject(p, root)
  const fixes = before.filter((e) => e.fix)
  assert.equal(fixes.length, 2)
  for (const e of fixes) {
    const f = /** @type {any} */ (e.fix)
    const file = join(root, /** @type {string} */ (e.file))
    const text = readFileSync(file, 'utf8')
    writeFileSync(file, text.slice(0, f.range.start.offset) + f.replacement + text.slice(f.range.end.offset))
    // by line: a fix that changes a token's length moves the columns after it
    const after = checkProject(p, root).map((x) => `${x.file} ${x.code} ${x.path} ${x.range.start.line}`)
    const want = before.filter((x) => x !== e).map((x) => `${x.file} ${x.code} ${x.path} ${x.range.start.line}`)
    assert.deepEqual(after, want, `fix for ${e.file}:${e.range.start.line}:${e.range.start.column}`)
    writeFileSync(file, text)
  }
})

test('checkProject: files limits the errors reported, not the documents read', async () => {
  const root = join(PROJECTS, 'refs')
  const { project: p } = await loadConfig(join(root, CONFIG_NAME))
  assert.deepEqual(
    checkProject(p, root, { files: ['beta/tasks.md', 'alpha/spec.md'] }).map((e) => `${e.file} ${e.code} ${e.message}`),
    ['beta/tasks.md dangling-ref no "spec" document in beta/ to hold "AC-01"'],
  )
  assert.deepEqual(checkProject(p, root, { files: [] }), [])
})

test('checkProject: a ref resolves against the same document, and against every document of a kind', () => {
  const root = project({
    'a/spec.md': '# A\n\n## Criteria\n\n### `AC-01` One\n',
    'b/spec.md': '# B\n\n## Criteria\n\n### `AC-02` Two\n\n- **See:** `AC-01`\n',
    'c/spec.md': '# C\n\n## Criteria\n\n### `AC-03` Three\n\n- **See:** `AC-04`\n',
  })
  const entry = c.section({ heading: c.heading(3, { id: c.token(), title: c.text() }), fields: c.fields({ See: c.ref('spec') }).optional() })
  const config = { kinds: { spec: { match: '*/spec.md', schema: c.doc({ title: c.text(), sections: c.sections({ Criteria: c.repeat(entry) }) }) } } }
  assert.deepEqual(checkProject(config, root).map((e) => `${e.file} ${e.code} ${e.message}`), [
    'c/spec.md dangling-ref no "spec" entry has the id "AC-04". Did you mean "AC-01"?',
  ])
})

test('checkProject: refs into a file matched by two kinds are not judged; a ref by default looks at the one collection', () => {
  const root = project({
    'list.md': '# L\n\n- [ ] `T-01` One\n',
    'twice.md': '# T\n\n- [ ] `T-02` Two\n',
    'use.md': '# U\n\n- **To:** `T-09`\n',
  })
  const list = c.doc({ title: c.text(), body: c.checklist({ id: c.token(), title: c.text() }) })
  const config = {
    kinds: {
      list: { match: ['list.md', 'twice.md'], schema: list },
      other: { match: 'twice.md', schema: list },
      use: { match: 'use.md', schema: c.doc({ title: c.text(), body: c.fields({ To: c.ref('list') }) }) },
    },
  }
  assert.deepEqual(checkProject(config, root).map((e) => `${e.file} ${e.code}`), ['twice.md ambiguous-match'])
  writeFileSync(join(root, 'twice.md'), '# T\n\n- [ ] `T-09` Nine\n')
  config.kinds.other.match = 'nothing.md'
  assert.deepEqual(checkProject(config, root), []) // T-09 is in the second document of the kind
})

test('checkProject: a target document without its optional collection holds no ids', () => {
  const root = project({ 'a.md': '# A\n', 'b.md': '# B\n\n- **To:** `x`\n' })
  const coll = c.repeat(c.section({ heading: c.heading(3, { id: c.token(), title: c.text() }) }))
  const config = {
    kinds: {
      a: { match: 'a.md', schema: c.doc({ title: c.text(), sections: c.sections({ Items: coll.optional() }) }) },
      b: { match: 'b.md', schema: c.doc({ title: c.text(), body: c.fields({ To: c.ref('a') }) }) },
    },
  }
  assert.deepEqual(checkProject(config, root).map((e) => `${e.file} ${e.code} ${e.message}`), ['b.md dangling-ref no "a" entry has the id "x"'])
})

test('checkProject: a path with exists is checked with the exact case of every name; without exists it is not', () => {
  const root = project({
    'docs/a.md': '# A\n\n- **P:** `src/Main.js`\n- **Q:** `nowhere`\n',
    'src/main.js': '',
  })
  const config = {
    kinds: { page: { match: 'docs/*.md', schema: c.doc({ title: c.text(), body: c.fields({ P: c.path({ exists: true }), Q: c.path() }) }) } },
  }
  assert.deepEqual(checkProject(config, root).map((e) => `${e.code} ${e.path} ${e.message}`), [
    'missing-path body.P "src/Main.js" does not exist in the project',
  ])
})

test('checkProject: windows drive paths are outside the project', () => {
  const root = project({ 'a.md': '# A\n\n- **P:** `C:/x`\n' })
  const config = { kinds: { a: { match: 'a.md', schema: c.doc({ title: c.text(), body: c.fields({ P: c.path({ exists: true }) }) }) } } }
  assert.deepEqual(checkProject(config, root).map((e) => e.message), ['"C:/x" is outside the project'])
})

// ---------------------------------------------------------------------------------------------------------------
// globs and files

test('glob: * stays in a segment, ** spans whole segments (none included), ? is one character, the rest is literal', () => {
  const m = (/** @type {string} */ g, /** @type {string} */ f) => globToRegExp(g).test(f)
  assert.ok(m('docs/*.md', 'docs/a.md'))
  assert.ok(!m('docs/*.md', 'docs/x/a.md'))
  assert.ok(!m('docs/*.md', 'docs/a.mdx'))
  assert.ok(!m('docs/*.md', 'xdocs/a.md'))
  assert.ok(m('docs/**/*.md', 'docs/a.md'))
  assert.ok(m('docs/**/*.md', 'docs/x/y/a.md'))
  assert.ok(!m('docs/**/*.md', 'docsx/a.md'))
  assert.ok(m('docs/**', 'docs/x/y'))
  assert.ok(m('**/spec.md', 'spec.md'))
  assert.ok(m('**/spec.md', 'a/b/spec.md'))
  assert.ok(m('a?.md', 'ab.md'))
  assert.ok(!m('a?.md', 'a/.md'))
  assert.ok(!m('a.md', 'aXmd'))
  assert.ok(m('a+(b).md', 'a+(b).md'))
})

test('glob: absolute, empty, "." and ".." segments and a partial ** are config errors', () => {
  for (const g of ['/docs/*.md', 'docs//a.md', './a.md', 'docs/../a.md', 'docs/a**.md', 'docs/']) {
    assert.throws(() => globToRegExp(g, 'k'), ConfigError, g)
  }
})

test('listFiles: sorted, with "/", skipping node_modules and names that start with "."', () => {
  const root = project({ 'b.md': '', 'a/z.md': '', 'a/B.md': '', 'a-b.md': '', 'a.md': '', 'node_modules/x.md': '', '.git/y.md': '', 'a/.hidden.md': '' })
  // the walk visits a/ before a-b.md; code-unit order puts "-" and "." before "/"
  assert.deepEqual(listFiles(root), ['a-b.md', 'a.md', 'a/B.md', 'a/z.md', 'b.md'])
})

test('projectFiles: the files some kind matches, with every kind that matches', () => {
  const root = project({ 'docs/a.md': '', 'docs/adr-1.md': '', 'other.md': '' })
  const config = { kinds: { note: { match: 'docs/*.md', schema: titled() }, adr: { match: ['docs/adr-*.md'], schema: titled() } } }
  assert.deepEqual(projectFiles(config, root), [
    { file: 'docs/a.md', kinds: ['note'] },
    { file: 'docs/adr-1.md', kinds: ['note', 'adr'] },
  ])
})

// ---------------------------------------------------------------------------------------------------------------
// config

test('config: an object or a function of the combinators; a Project passes through', () => {
  const p = normalizeConfig((/** @type {typeof c} */ k) => ({ kinds: { note: { match: '*.md', schema: k.doc({ title: k.text() }) } } }))
  assert.ok(p instanceof Project)
  assert.deepEqual(p.kinds.map((k) => [k.name, k.match]), [['note', ['*.md']]])
  assert.equal(normalizeConfig(p), p)
  assert.deepEqual(p.kindsOf('a.md'), ['note'])
  assert.deepEqual(p.kindsOf('x/a.md'), [])
})

test('config: invalid configs are ConfigErrors with a message that says what is wrong', () => {
  const doc = titled()
  const repeatOf = () => c.repeat(c.section({ heading: c.heading(3, { id: c.token(), title: c.text() }) }))
  const cases = /** @type {[unknown, RegExp][]} */ ([
    [null, /kinds/],
    [{}, /kinds/],
    [{ kinds: [] }, /kinds/],
    [{ kinds: { '': { match: 'a', schema: doc } } }, /needs a name/],
    [{ kinds: { a: null } }, /kind "a": expected \{ match, schema \}/],
    [{ kinds: { a: { match: [], schema: doc } } }, /kind "a": match/],
    [{ kinds: { a: { match: ['x', ''], schema: doc } } }, /kind "a": match/],
    [{ kinds: { a: { match: 3, schema: doc } } }, /kind "a": match/],
    [{ kinds: { a: { match: 'x', schema: c.text() } } }, /kind "a": schema must be a doc\(\)/],
    [{ kinds: { a: { match: 'x', schema: c.doc({ title: c.text(), body: c.fields({ R: c.ref('nope') }) }) } } }, /kind "a": a ref\(\) names the unknown kind "nope"/],
    [{ kinds: { a: { match: 'x', schema: c.doc({ title: c.text(), body: c.fields({ R: c.refs('a') }) }) } } }, /kind "a" has no repeat or checklist: give the ref a field/],
    [
      { kinds: { a: { match: 'x', schema: c.doc({ title: c.text(), sections: c.sections({ One: repeatOf(), Two: repeatOf(), R: c.fields({ R: c.ref('a') }) }) }) } } },
      /kind "a" has several \(One, Two\): give the ref a field/,
    ],
    [{ kinds: { a: { match: 'x', schema: c.doc({ title: c.text(), body: c.fields({ R: c.ref('a', { field: 'title' }) }) }) } } }, /kind "a" has no repeat or checklist at "title"/],
    [{ kinds: { a: { match: 'x', schema: c.doc({ title: c.text(), body: c.fields({ R: c.ref('a', { field: 'Nope' }) }) }) } } }, /kind "a" has no repeat or checklist at "Nope"/],
    [{ kinds: { a: { match: 'x', schema: c.doc({ title: c.text(), body: c.fields({ R: c.ref('a', { field: 'a[' }) }) }) } } }, /no repeat or checklist at "a\["/],
    [() => { throw new Error('boom') }, /the config function threw: boom/],
  ])
  for (const [config, re] of cases) assert.throws(() => normalizeConfig(config), (e) => e instanceof ConfigError && re.test(e.message), String(re))
})

test('config: a ref with a field reaches a collection inside a section by name', () => {
  const coll = c.repeat(c.section({ heading: c.heading(3, { id: c.token(), title: c.text() }) }))
  const schema = c.doc({ title: c.text(), sections: c.sections({ One: coll, Two: coll, R: c.fields({ R: c.ref('a', { field: 'Two' }) }) }) })
  assert.doesNotThrow(() => normalizeConfig({ kinds: { a: { match: 'x', schema } } }))
})

test('combinators: ref, refs, path and paths check their options', () => {
  assert.throws(() => c.ref(''), /ref: expected a document kind/)
  assert.throws(() => c.refs(/** @type {any} */ (3)), /refs: expected a document kind/)
  assert.throws(() => c.ref('a', { field: '' }), /ref: field must be a schema path/)
  assert.throws(() => c.ref('a', /** @type {any} */ ({ scope: 'repo' })), /ref: scope must be "project" or "directory"/)
  assert.throws(() => c.path(/** @type {any} */ ({ relativeTo: 'cwd' })), /path: relativeTo must be "root" or "file"/)
  assert.throws(() => c.paths(/** @type {any} */ ({ relativeTo: 'cwd' })), /paths: relativeTo must be "root" or "file"/)
  assert.deepEqual([c.ref('a').scope, c.refs('a', { scope: 'directory' }).scope, c.path().relativeTo, c.paths({ relativeTo: 'file' }).relativeTo], [
    'project', 'directory', 'root', 'file',
  ])
})

test('findConfig: the nearest config in the directory or above it', () => {
  const root = project({ [CONFIG_NAME]: 'export default { kinds: {} }\n', 'a/b/x.md': '' })
  assert.equal(findConfig(join(root, 'a', 'b')), join(root, CONFIG_NAME))
  assert.equal(findConfig(root), join(root, CONFIG_NAME))
  assert.equal(findConfig(tmp()), undefined)
  const mjs = project({ 'typed-markdown.config.mjs': 'export default { kinds: {} }\n', 'a/x.md': '' })
  assert.equal(findConfig(join(mjs, 'a')), join(mjs, 'typed-markdown.config.mjs'))
  const both = project({ [CONFIG_NAME]: '', 'typed-markdown.config.mjs': '' })
  assert.throws(() => findConfig(both), (e) => e instanceof ConfigError && /has both/.test(e.message))
})

test('loadConfig: the root is the config directory; a missing, broken or default-less config is a ConfigError', async () => {
  const root = project({
    [CONFIG_NAME]: 'export default { kinds: {} }\n',
    'broken/typed-markdown.config.js': 'export default {\n',
    'nodefault/typed-markdown.config.js': 'export const kinds = {}\n',
  })
  const ok = await loadConfig(join(root, CONFIG_NAME))
  assert.equal(ok.root, root)
  assert.deepEqual(ok.project.kinds, [])
  await assert.rejects(loadConfig(join(root, 'none.js')), (e) => e instanceof ConfigError && /no config file/.test(e.message))
  await assert.rejects(loadConfig(join(root, 'broken', CONFIG_NAME)), (e) => e instanceof ConfigError && e.message.startsWith(join(root, 'broken', CONFIG_NAME)))
  await assert.rejects(loadConfig(join(root, 'nodefault', CONFIG_NAME)), (e) => e instanceof ConfigError && /no default export/.test(e.message))
})

// ---------------------------------------------------------------------------------------------------------------
// the examples (phase 5 and 6 exits): clean, and one planted error per code

test('examples: tmd check on examples/ with the repository config reports nothing', async () => {
  const { project: p, root } = await loadConfig(join(ROOT, CONFIG_NAME))
  assert.deepEqual(projectFiles(p, root).map((f) => f.file), [
    'examples/adr/0001-store-orders-in-memory.md',
    'examples/adr/0002-store-orders-in-postgresql.md',
    'examples/features/PLAN.md',
    'examples/features/create-order/spec.md',
    'examples/features/orders/progress.md',
    'examples/features/orders/spec.md',
    'examples/features/orders/tasks.md',
    'examples/rfc/retry-failed-webhooks.md',
    'examples/runbook/orders-api-5xx.md',
  ])
  assert.deepEqual(checkProject(p, root), [])
})

const F = 'examples/features/'
const SPEC_A = F + 'create-order/spec.md'
const SPEC_O = F + 'orders/spec.md'
const PLAN = F + 'PLAN.md'
const TASKS = F + 'orders/tasks.md'
const PROGRESS = F + 'orders/progress.md'
const RFC = 'examples/rfc/retry-failed-webhooks.md'
const RUNBOOK = 'examples/runbook/orders-api-5xx.md'

/**
 * One planted error per code: the file, the exact text to replace (it must occur once) and its replacement. No
 * example schema has a section check, so check-failed cannot be planted; its fixtures cover it.
 * @type {{ code: string, file: string, find: string, replace: string, extraKind?: boolean }[]}
 */
const PLANTED = [
  { code: 'suspicious-char', file: SPEC_O, find: '- **Run:** `node --test`\n- **Tests:** `tests/orders/get', replace: '- **Run:** `node\u00a0--test`\n- **Tests:** `tests/orders/get' },
  { code: 'invalid-utf8', file: SPEC_A, find: 'The shop front', replace: 'The \ufffd shop front' },
  { code: 'setext-heading', file: PLAN, find: '## Intent\n', replace: 'Intent\n------\n' },
  { code: 'heading-depth', file: PLAN, find: '### `orders`', replace: '#### `orders`' },
  { code: 'heading-token', file: SPEC_O, find: '### `AC-01` A known', replace: '### AC-01: A known' },
  { code: 'unknown-section', file: SPEC_A, find: '## Edge cases and errors', replace: '## Edge cases and error' },
  { code: 'missing-section', file: SPEC_A, find: '## Stop and ask\n\n- Orders need to survive a restart (that needs a database: a question for the human).\n\n', replace: '' },
  { code: 'duplicate-section', file: PLAN, find: '## Features', replace: '## Intent\n\nAgain.\n\n## Features' },
  {
    code: 'section-order',
    file: SPEC_O,
    find: '## Edge cases and errors\n\n- An id with no order behind it: 404, same error.\n\n## Stop and ask\n\n- Orders need an owner check before they are shown (that needs accounts: a question for the human).\n',
    replace: '## Stop and ask\n\n- Orders need an owner check before they are shown (that needs accounts: a question for the human).\n\n## Edge cases and errors\n\n- An id with no order behind it: 404, same error.\n',
  },
  { code: 'duplicate-id', file: PLAN, find: '### `create-order` Create', replace: '### `orders` Create' },
  { code: 'label-format', file: PROGRESS, find: '- **Did:**', replace: '- **Did**:' },
  { code: 'unknown-field', file: SPEC_A, find: '- **Tests:** `tests/create-order/create.test.js`', replace: '- **Test:** `tests/create-order/create.test.js`' },
  { code: 'duplicate-field', file: SPEC_O, find: '- **Tests:** `tests/orders/not-found.test.js`', replace: '- **Tests:** `tests/orders/not-found.test.js`\n- **Run:** `npm test`' },
  { code: 'missing-field', file: PROGRESS, find: '- **Next:** the 404 path for an unknown id.\n', replace: '' },
  { code: 'empty-value', file: PROGRESS, find: '- **Next:** the 404 path for an unknown id.', replace: '- **Next:**' },
  { code: 'none-not-allowed', file: PROGRESS, find: '- **Did:** `createApp` in `src/app.js`, GET /orders/:id for a known id (commit `a1b2c3d`).', replace: '- **Did:** —' },
  { code: 'spacing', file: SPEC_A, find: '- **Type:** `manual`', replace: '- **Type:**`manual`' },
  { code: 'token-extra', file: SPEC_A, find: '- **Type:** `manual`', replace: '- **Type:** `manual` please' },
  { code: 'empty-token', file: SPEC_A, find: '- **Type:** `manual`', replace: '- **Type:** ` `' },
  { code: 'missing-token', file: SPEC_A, find: '- **Type:** `manual`', replace: '- **Type:** manual' },
  { code: 'pattern-mismatch', file: TASKS, find: '`T-02`', replace: '`T-2`' },
  { code: 'invalid-choice', file: SPEC_A, find: '- **Type:** `manual`', replace: '- **Type:** `manul`' },
  { code: 'token-separator', file: SPEC_A, find: '`tests/create-order/invalid.test.js`, `', replace: '`tests/create-order/invalid.test.js` `' },
  { code: 'list-merged', file: SPEC_A, find: '- **Type:** `manual`\n', replace: '- **Type:** `manual`\n\n- a note\n' },
  { code: 'ordered-list', file: SPEC_O, find: '- An id with no order', replace: '1. An id with no order' },
  { code: 'indented-code', file: SPEC_A, find: '## Stop and ask\n\n', replace: '## Stop and ask\n\n    indented\n\n' },
  { code: 'steps-merged', file: SPEC_A, find: '**Given** the API runs with npm start\n\n**When**', replace: '**Given** the API runs with npm start\n**When**' },
  { code: 'step-keyword', file: SPEC_A, find: '**Then** the console shows', replace: '**Than** the console shows' },
  { code: 'task-format', file: TASKS, find: '- [ ] `T-02`', replace: '- `T-02`' },
  { code: 'item-count', file: PLAN, find: '### `orders` Look up an order\n\nGET /orders/:id returns the order, 404 for an unknown id.\n\n### `create-order` Create an order\n\n- **Depends:** `orders`\n\nPOST /orders validates the body, stores the order and returns it with its new id.\n', replace: '' },
  { code: 'unexpected-node', file: SPEC_A, find: '- **Out:** payment, stock, persistence across restarts.\n', replace: '- **Out:** payment, stock, persistence across restarts.\n\n> a quote\n' },
  { code: 'unclosed-fence', file: PROGRESS, find: '- **Shortcuts:** —\n', replace: '- **Shortcuts:** —\n\n```\nnotes\n' },
  { code: 'unclosed-comment', file: TASKS, find: '  - **Covers:** `AC-02`\n', replace: '  - **Covers:** `AC-02`\n\n<!-- todo\n' },
  { code: 'comment-trailing-text', file: SPEC_A, find: '## Contracts\n', replace: '<!-- note --> text\n\n## Contracts\n' },
  { code: 'inline-comment', file: SPEC_A, find: '- **Type:** `manual`', replace: '- **Type:** <!-- x --> `manual`' },
  { code: 'ambiguous-match', file: PLAN, find: '# Plan', replace: '# Plan', extraKind: true },
  { code: 'dangling-ref', file: TASKS, find: '- **Covers:** `AC-02`', replace: '- **Covers:** `AC-07`' },
  { code: 'missing-path', file: SPEC_O, find: '`tests/orders/get.test.js`', replace: '`tests/orders/gets.test.js`' },
  { code: 'table-header', file: RFC, find: '| Stage | Date | Owner |', replace: '| Stage | Day | Owner |' },
  { code: 'table-cells', file: RUNBOOK, find: 'points at the database. |', replace: 'points at the database. | now |' },
  { code: 'code-lang', file: RUNBOOK, find: '```sh', replace: '```bash' },
]
const NOT_PLANTABLE = ['check-failed']

/**
 * A copy of examples/ in a new project whose config uses the example schemas, with every paths() of the features'
 * spec checked for existence and the test files those specs name; `extraKind` adds a second kind matching PLAN.md.
 * @param {boolean} extraKind
 */
function examplesCopy(extraKind) {
  const root = tmp()
  cpSync(join(ROOT, 'examples'), join(root, 'examples'), { recursive: true })
  for (const f of ['create-order/create.test.js', 'create-order/invalid.test.js', 'create-order/not-json.test.js', 'orders/get.test.js', 'orders/not-found.test.js']) {
    mkdirSync(join(root, 'tests', f, '..'), { recursive: true })
    writeFileSync(join(root, 'tests', f), '')
  }
  const schema = (/** @type {string} */ n) => JSON.stringify(join(ROOT, 'examples', 'features', 'schemas', `${n}.js`))
  const example = (/** @type {string} */ n) => JSON.stringify(join(ROOT, 'examples', n, 'schema.js'))
  writeFileSync(
    join(root, CONFIG_NAME),
    `import plan from ${schema('plan')}
import spec from ${schema('spec')}
import tasks from ${schema('tasks')}
import progress from ${schema('progress')}
import adr from ${example('adr')}
import rfc from ${example('rfc')}
import runbook from ${example('runbook')}
export default (c) => {
  const checked = { ...c, paths: (o) => c.paths({ ...o, exists: true }) }
  return {
    kinds: {
      plan: { match: 'examples/features/PLAN.md', schema: plan(c) },
      spec: { match: 'examples/features/*/spec.md', schema: spec(checked) },
      tasks: { match: 'examples/features/*/tasks.md', schema: tasks(c) },
      progress: { match: 'examples/features/*/progress.md', schema: progress(c) },
      adr: { match: 'examples/adr/*.md', schema: adr(c) },
      rfc: { match: 'examples/rfc/*.md', schema: rfc(c) },
      runbook: { match: 'examples/runbook/*.md', schema: runbook(c) },
      ${extraKind ? "again: { match: 'examples/features/PLAN.md', schema: plan(c) }," : ''}
    },
  }
}
`,
  )
  return root
}

test('examples: the copy with checked paths and no planted error is clean', async () => {
  const root = examplesCopy(false)
  const { project: p } = await loadConfig(join(root, CONFIG_NAME))
  assert.deepEqual(checkProject(p, root), [])
})

test('examples: every documented code is planted once, or is listed as not plantable', () => {
  const documented = [...readFileSync(join(ROOT, 'docs', 'errors.md'), 'utf8').matchAll(/^### `([a-z0-9-]+)`$/gm)].map((m) => m[1])
  assert.deepEqual([...PLANTED.map((x) => x.code), ...NOT_PLANTABLE].sort(), [...documented].sort())
})

for (const pl of PLANTED) {
  test(`examples: a planted ${pl.code} is the one error reported`, async () => {
    const root = examplesCopy(pl.extraKind === true)
    const file = join(root, pl.file)
    const text = readFileSync(file, 'utf8')
    assert.equal(text.split(pl.find).length, 2, 'the text to replace occurs once')
    writeFileSync(file, text.replace(pl.find, pl.replace))
    const { project: p } = await loadConfig(join(root, CONFIG_NAME))
    assert.deepEqual(checkProject(p, root).map((e) => `${e.file} ${e.code}`), [`${pl.file} ${pl.code}`])
  })
}
