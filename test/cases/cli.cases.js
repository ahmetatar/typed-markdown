// CLI suite (IMPLEMENTATION.md 7.2): tmd's commands, exit codes and output. Shared by test/unit/cli.test.js (run()
// in-process, for coverage), test/cli/cli.test.js (spawns src/bin.js) and test/dist/ (spawns dist/cli.mjs alone).

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROOT } from './fixtures.cases.js'

export const PROJECTS = join(ROOT, 'test', 'projects')
const CONFIG = 'typed-markdown.config.js'
const INIT_CONFIG = 'typed-markdown.config.mjs'

/** A copy of test/projects/<name> in a new temporary directory. @param {string} name */
export function copyProject(name) {
  const dir = mkdtempSync(join(tmpdir(), `tmd-${name}-`))
  cpSync(join(PROJECTS, name), dir, { recursive: true })
  return dir
}

/** @param {Record<string, string>} files */
function project(files) {
  const dir = mkdtempSync(join(tmpdir(), 'tmd-cli-'))
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  return dir
}

/** An error reduced to what a project fixture's expected.json asserts. @param {any} e */
export function reduceProjectError(e) {
  /** @type {Record<string, unknown>} */
  const out = {
    file: e.file,
    code: e.code,
    path: e.path,
    start: { line: e.range.start.line, column: e.range.start.column },
    end: { line: e.range.end.line, column: e.range.end.column },
  }
  if (e.fix) out.fix = { replacement: e.fix.replacement }
  return out
}

/** @param {string} name */
const expectedOf = (name) => JSON.parse(readFileSync(join(PROJECTS, name, 'expected.json'), 'utf8')).errors

/** A small project for fmt, get and set: notes with a fields list. */
const NOTES_CONFIG = `export default ({ doc, sections, fields, token, tokens, text, prose }) => ({
  kinds: {
    note: {
      match: 'notes/*.md',
      schema: doc({ title: text(), sections: sections({ Summary: prose(), Details: fields({ Owner: token(), Tags: tokens().optional() }) }) }),
    },
  },
})
`
const NOTE = '# A note\n\n## Summary\n\nFree text.\n\n## Details\n\n- **Owner:** `ana`\n- **Tags:** `x`, `y`\n'
const NOTE_LOOSE = '# A note\n\n## Summary\n\nFree text.\n\n## Details\n\n* __Tags:__ `x`,\n  `y`\n* **Owner:** `ana`\n'
const notes = () => project({ [CONFIG]: NOTES_CONFIG, 'notes/a.md': NOTE, 'notes/loose.md': NOTE_LOOSE })

/**
 * @typedef {{ code: number, out: string, err: string }} Result
 * @param {(args: string[], cwd: string, input?: string) => Promise<Result>} tmd  input is the standard input
 * @param {Record<string, any>} api  the library, to compare card, template and example output with
 * @param {(name: string, fn: () => Promise<void>) => void} test
 */
export function cliSuite(tmd, api, test) {
  // usage and config errors: 2

  test('CLI usage: --help prints the usage and exits 0; no command, an unknown command or option exits 2', async () => {
    const help = await tmd(['--help'], ROOT)
    assert.equal(help.code, 0)
    assert.match(help.out, /^Usage: tmd <command>/)
    for (const args of [[], ['nope'], ['check', '--nope'], ['fmt', '--json'], ['check', '--check'], ['get', 'a'], ['init', 'x'], ['card'], ['check', '--config']]) {
      const r = await tmd(args, ROOT)
      assert.equal(r.code, 2, args.join(' '))
      assert.equal(r.out, '', args.join(' '))
      assert.match(r.err, /^tmd: /, args.join(' '))
    }
  })

  test('CLI config: no config found, a config that does not load, an invalid config: exit 2', async () => {
    const none = await tmd(['check'], mkdtempSync(join(tmpdir(), 'tmd-none-')))
    assert.equal(none.code, 2)
    assert.match(none.err, /no typed-markdown\.config\.js or typed-markdown\.config\.mjs in .* or above; run tmd init/)
    const broken = await tmd(['check'], project({ [CONFIG]: 'export default {\n' }))
    assert.equal(broken.code, 2)
    const invalid = await tmd(['check'], project({ [CONFIG]: "export default { kinds: { a: { match: '/x', schema: null } } }\n" }))
    assert.equal(invalid.code, 2)
    assert.match(invalid.err, /^tmd: kind "a": schema must be a doc\(\)\n$/)
    const missing = await tmd(['check', '--config', 'nope.js'], ROOT)
    assert.equal(missing.code, 2)
    assert.match(missing.err, /no config file at /)
  })

  test('CLI check: an explicit file no kind matches, a missing path or one outside the project: exit 2', async () => {
    const root = copyProject('refs')
    for (const arg of ['expected.json', 'nope.md', '..']) {
      const r = await tmd(['check', arg], root)
      assert.equal(r.code, 2, arg)
      assert.equal(r.out, '', arg)
    }
  })

  test('CLI internal error: a schema check that throws exits 2 and says it is internal', async () => {
    const root = project({
      [CONFIG]: "export default ({ doc, sections, repeat, section, heading, token, text }) => ({ kinds: { a: { match: 'a.md', schema: doc({ title: text(), sections: sections({ B: repeat(section({ heading: heading(3, { id: token(), title: text() }), check: () => { throw new Error('bug') } })) }) }) } } })\n",
      'a.md': '# A\n\n## B\n\n### `x` T\n',
    })
    const r = await tmd(['check'], root)
    assert.equal(r.code, 2)
    assert.match(r.err, /^tmd: internal error: Error: bug/)
  })

  // check

  test('CLI check: the repository examples are clean: exit 0, no output', async () => {
    const r = await tmd(['check'], ROOT)
    assert.deepEqual(r, { code: 0, out: '', err: '' })
    assert.deepEqual(await tmd(['check', '--json'], ROOT), { code: 0, out: '{\n  "errors": []\n}\n', err: '' })
  })

  for (const name of ['refs', 'paths', 'ambiguous']) {
    test(`CLI check --json: project ${name} gives exactly the expected errors, exit 1`, async () => {
      const r = await tmd(['check', '--json'], join(PROJECTS, name))
      assert.equal(r.code, 1)
      assert.equal(r.err, '')
      const { errors } = JSON.parse(r.out)
      assert.deepEqual(errors.map(reduceProjectError), expectedOf(name))
    })
  }

  test('CLI check --json: the whole error object', async () => {
    const r = await tmd(['check', '--json'], join(PROJECTS, 'ambiguous'))
    assert.equal(
      r.out,
      JSON.stringify(
        {
          errors: [
            {
              code: 'ambiguous-match',
              file: 'docs/adr-001.md',
              range: { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 1, offset: 0 } },
              path: '',
              message: 'the file is matched by 2 kinds: "note", "adr"; each file needs exactly one',
              found: 'note, adr',
            },
          ],
        },
        null,
        2,
      ) + '\n',
    )
  })

  test('CLI check: human output is file:line:column code message, one line each, then a count', async () => {
    const r = await tmd(['check'], join(PROJECTS, 'paths'))
    assert.equal(r.code, 1)
    assert.equal(
      r.out,
      [
        'docs/guide/bad.md:5:13 missing-path "src/App.js" does not exist in the project',
        'docs/guide/bad.md:7:28 missing-path "../outside.md" is outside the project',
        'docs/guide/bad.md:7:45 missing-path "/etc/hosts" is outside the project',
        'docs/guide/more.md:5:13 missing-path "src/app.js/x" does not exist in the project',
        'docs/guide/more.md:6:13 missing-path "nothing.txt" does not exist in docs/guide/',
        '5 errors in 2 files',
        '',
      ].join('\n'),
    )
    const one = await tmd(['check'], join(PROJECTS, 'ambiguous'))
    assert.match(one.out, /\n1 error in 1 file\n$/)
  })

  test('CLI check: file and directory arguments limit what is reported; refs still see every document', async () => {
    const root = join(PROJECTS, 'refs')
    const lines = async (/** @type {string[]} */ args, cwd = root) => {
      const r = await tmd(['check', ...args], cwd)
      return { code: r.code, lines: r.out.split('\n').filter((l) => /:\d+:\d+ /.test(l)).map((l) => l.split(' ')[0]) }
    }
    assert.deepEqual(await lines(['beta/tasks.md']), { code: 1, lines: ['beta/tasks.md:4:17'] })
    assert.deepEqual(await lines(['alpha']), { code: 1, lines: ['alpha/tasks.md:4:26', 'alpha/tasks.md:8:18'] })
    assert.deepEqual(await lines(['alpha/spec.md']), { code: 0, lines: [] })
    assert.deepEqual(await lines(['tasks.md'], join(root, 'beta')), { code: 1, lines: ['beta/tasks.md:4:17'] })
    assert.deepEqual(await lines(['.'], join(root, 'gamma')), { code: 1, lines: ['gamma/spec.md:7:5'] })
    assert.deepEqual(await lines(['beta', 'beta/tasks.md']), { code: 1, lines: ['beta/tasks.md:4:17'] })
  })

  test('CLI --config: a config file anywhere; its directory is the root', async () => {
    const r = await tmd(['check', '--json', '--config', join(PROJECTS, 'ambiguous', CONFIG)], ROOT)
    assert.equal(r.code, 1)
    assert.deepEqual(JSON.parse(r.out).errors.map(reduceProjectError), expectedOf('ambiguous'))
  })

  // fmt

  test('CLI fmt: rewrites files in canonical form and lists them; a second run changes nothing', async () => {
    const root = notes()
    const r = await tmd(['fmt'], root)
    assert.deepEqual(r, { code: 0, out: 'formatted: notes/loose.md\n', err: '' })
    assert.equal(readFileSync(join(root, 'notes/loose.md'), 'utf8'), NOTE)
    assert.equal(readFileSync(join(root, 'notes/a.md'), 'utf8'), NOTE)
    assert.deepEqual(await tmd(['fmt'], root), { code: 0, out: '', err: '' })
  })

  test('CLI fmt --check: lists the files that are not canonical and exits 1; writes nothing', async () => {
    const root = notes()
    const r = await tmd(['fmt', '--check'], root)
    assert.deepEqual(r, { code: 1, out: 'not formatted: notes/loose.md\n', err: '' })
    assert.equal(readFileSync(join(root, 'notes/loose.md'), 'utf8'), NOTE_LOOSE)
    assert.deepEqual(await tmd(['fmt', '--check', 'notes/a.md'], root), { code: 0, out: '', err: '' })
  })

  test('CLI fmt: a file with errors is left alone, its errors are printed, exit 1', async () => {
    const root = notes()
    const bad = NOTE_LOOSE.replace('**Owner:**', '**Owner**:')
    writeFileSync(join(root, 'notes/loose.md'), bad)
    const r = await tmd(['fmt'], root)
    assert.equal(r.code, 1)
    assert.match(r.out, /^notes\/loose\.md:11:3 label-format .*\n1 error in 1 file\n$/)
    assert.equal(readFileSync(join(root, 'notes/loose.md'), 'utf8'), bad)
  })

  test('CLI fmt: a file matched by two kinds is reported, not formatted', async () => {
    const r = await tmd(['fmt'], copyProject('ambiguous'))
    assert.equal(r.code, 1)
    assert.match(r.out, /^docs\/adr-001\.md:1:1 ambiguous-match /)
  })

  // card, template, example

  test('CLI card, template, example: by kind name or by a matched file, as the library prints them', async () => {
    const root = notes()
    const { pathToFileURL } = await import('node:url')
    const schema = (await import(pathToFileURL(join(root, CONFIG)).href)).default(api).kinds.note.schema
    const want = { card: api.card(schema, { name: 'note' }), template: api.template(schema), example: api.example(schema) }
    for (const cmd of /** @type {const} */ (['card', 'template', 'example'])) {
      assert.deepEqual(await tmd([cmd, 'note'], root), { code: 0, out: want[cmd], err: '' }, cmd)
      assert.deepEqual(await tmd([cmd, 'notes/a.md'], root), { code: 0, out: want[cmd], err: '' }, cmd)
    }
    assert.equal((await tmd(['card', 'nope'], root)).code, 2)
    assert.deepEqual(await tmd(['card', CONFIG], root), { code: 2, out: '', err: `tmd: ${CONFIG}: no kind in the config matches this file\n` })
    const amb = await tmd(['card', 'docs/adr-001.md'], join(PROJECTS, 'ambiguous'))
    assert.equal(amb.code, 1)
    assert.match(amb.out, /ambiguous-match/)
  })

  // get, set

  test('CLI get: the value as JSON; an absent value prints nothing; a bad path exits 2; a document with errors 1', async () => {
    const root = notes()
    assert.deepEqual(await tmd(['get', 'notes/a.md', 'Details.Tags'], root), { code: 0, out: '[\n  "x",\n  "y"\n]\n', err: '' })
    assert.deepEqual(await tmd(['get', 'notes/a.md', 'Details.Owner'], root), { code: 0, out: '"ana"\n', err: '' })
    writeFileSync(join(root, 'notes/b.md'), NOTE.replace('- **Tags:** `x`, `y`\n', ''))
    assert.deepEqual(await tmd(['get', 'notes/b.md', 'Details.Tags'], root), { code: 0, out: '', err: '' })
    const bad = await tmd(['get', 'notes/a.md', 'Details.Nope'], root)
    assert.equal(bad.code, 2)
    assert.match(bad.err, /^tmd: path "Details\.Nope": no "Nope" here\n$/)
    writeFileSync(join(root, 'notes/c.md'), NOTE.replace('`ana`', 'ana'))
    const errs = await tmd(['get', 'notes/c.md', 'Details.Owner'], root)
    assert.equal(errs.code, 1)
    assert.match(errs.out, /^notes\/c\.md:9:14 missing-token /)
    assert.equal((await tmd(['get', 'docs/adr-001.md', 'title'], join(PROJECTS, 'ambiguous'))).code, 1)
  })

  test('CLI set: writes the file; bad JSON or path exits 2; a result that would not read cleanly exits 1 and writes nothing', async () => {
    const root = notes()
    const file = join(root, 'notes/a.md')
    assert.deepEqual(await tmd(['set', 'notes/a.md', 'Details.Owner', '"bo"'], root), { code: 0, out: '', err: '' })
    assert.equal(readFileSync(file, 'utf8'), NOTE.replace('`ana`', '`bo`'))
    assert.deepEqual(await tmd(['set', 'a.md', 'Details.Tags', '["z"]'], join(root, 'notes')), { code: 0, out: '', err: '' })
    assert.equal(readFileSync(file, 'utf8'), NOTE.replace('`ana`', '`bo`').replace('`x`, `y`', '`z`'))
    const json = await tmd(['set', 'notes/a.md', 'Details.Owner', 'bo'], root)
    assert.equal(json.code, 2)
    assert.match(json.err, /^tmd: the value is not JSON: /)
    assert.equal((await tmd(['set', 'notes/a.md', 'Nope', '1'], root)).code, 2)
    const before = readFileSync(file, 'utf8')
    const r = await tmd(['set', 'notes/a.md', 'Details.Owner', '"a`b"'], root)
    assert.equal(r.code, 0) // a backtick inside a token gets a longer fence
    writeFileSync(file, before)
    const empty = await tmd(['set', 'notes/a.md', 'Details.Owner', '""'], root)
    assert.equal(empty.code, 1)
    assert.equal(empty.err, 'tmd: set: the result would not read cleanly\n')
    assert.match(empty.out, /^notes\/a\.md:9:14 missing-token .*\n1 error in 1 file\n$/)
    assert.equal(readFileSync(file, 'utf8'), before)
  })

  // hook: a Claude Code PostToolUse hook. Exit 0 says nothing; exit 2 shows stderr to the model; exit 1 to the user.

  /** @param {string} file @param {Record<string, unknown>} [extra] */
  const payload = (file, extra = {}) =>
    JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: file }, cwd: ROOT, ...extra })

  test('CLI hook: a matched file with errors: its errors as check prints them, on stderr, exit 2', async () => {
    const root = join(PROJECTS, 'refs')
    const check = await tmd(['check', 'beta/tasks.md'], root)
    const r = await tmd(['hook'], ROOT, payload(join(root, 'beta', 'tasks.md')))
    assert.deepEqual(r, { code: 2, out: '', err: `typed-markdown: beta/tasks.md does not read cleanly against its schema\n${check.out}` })
    assert.match(r.err, /\nbeta\/tasks\.md:4:17 dangling-ref .*\n1 error in 1 file\n$/)
  })

  test('CLI hook: only the edited file is reported; a file matched by two kinds is reported too', async () => {
    const r = await tmd(['hook'], ROOT, payload(join(PROJECTS, 'refs', 'alpha', 'tasks.md')))
    assert.equal(r.code, 2)
    assert.deepEqual(r.err.split('\n').filter((l) => /:\d+:\d+ /.test(l)).map((l) => l.split(' ')[0]), ['alpha/tasks.md:4:26', 'alpha/tasks.md:8:18'])
    const amb = await tmd(['hook'], ROOT, payload(join(PROJECTS, 'ambiguous', 'docs', 'adr-001.md')))
    assert.equal(amb.code, 2)
    assert.match(amb.err, /\ndocs\/adr-001\.md:1:1 ambiguous-match /)
  })

  test('CLI hook: a clean matched file, an unmatched file, a file with no config above it: exit 0, no output', async () => {
    const none = mkdtempSync(join(tmpdir(), 'tmd-hook-none-'))
    writeFileSync(join(none, 'a.md'), '# A\n')
    for (const file of [join(PROJECTS, 'refs', 'alpha', 'spec.md'), join(PROJECTS, 'refs', 'expected.json'), join(none, 'a.md')]) {
      assert.deepEqual(await tmd(['hook'], ROOT, payload(file)), { code: 0, out: '', err: '' }, file)
    }
  })

  test('CLI hook: a deleted file, a tool with no file_path: exit 0, no output', async () => {
    assert.deepEqual(await tmd(['hook'], ROOT, payload(join(PROJECTS, 'refs', 'nope.md'))), { code: 0, out: '', err: '' })
    const bash = JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: ROOT })
    assert.deepEqual(await tmd(['hook'], ROOT, bash), { code: 0, out: '', err: '' })
  })

  test('CLI hook: a relative file_path is taken from the payload cwd, not the process cwd', async () => {
    const r = await tmd(['hook'], ROOT, payload('beta/tasks.md', { cwd: join(PROJECTS, 'refs') }))
    assert.equal(r.code, 2)
    assert.match(r.err, /\nbeta\/tasks\.md:4:17 dangling-ref /)
    // Without a cwd in the payload, the process's own.
    const own = await tmd(['hook'], join(PROJECTS, 'refs'), JSON.stringify({ tool_input: { file_path: 'beta/tasks.md' } }))
    assert.equal(own.code, 2)
    assert.match(own.err, /\nbeta\/tasks\.md:4:17 dangling-ref /)
  })

  test('CLI hook: a config error goes to the model (exit 2); input that is not a payload goes to the user (exit 1)', async () => {
    const root = project({ [CONFIG]: "export default { kinds: { a: { match: '/x', schema: null } } }\n", 'a.md': '# A\n' })
    assert.deepEqual(await tmd(['hook'], ROOT, payload(join(root, 'a.md'))), { code: 2, out: '', err: 'tmd: kind "a": schema must be a doc()\n' })
    for (const input of ['', 'not json', '[]', 'null', '{"tool_input": {"file_path": 3}}']) {
      const r = await tmd(['hook'], ROOT, input)
      assert.equal(r.code, 1, input)
      assert.equal(r.out, '', input)
      assert.match(r.err, /^tmd hook: the input is not a hook payload/, input)
    }
    const notString = await tmd(['hook'], ROOT, '{"tool_input": {"file_path": 3}}')
    assert.equal(notString.err, 'tmd hook: the input is not a hook payload: tool_input.file_path is not a string\n')
  })

  test('CLI hook: takes no arguments and no options', async () => {
    for (const args of [['hook', 'x'], ['hook', '--json'], ['hook', '--config', 'x']]) {
      const r = await tmd(args, ROOT, payload(join(PROJECTS, 'refs', 'beta', 'tasks.md')))
      assert.equal(r.code, 2, args.join(' '))
      assert.match(r.err, /^tmd: /, args.join(' '))
    }
  })

  // init

  test('CLI init: writes a config that loads; a second init exits 2', async () => {
    const root = mkdtempSync(join(tmpdir(), 'tmd-init-'))
    assert.deepEqual(await tmd(['init'], root), { code: 0, out: `wrote ${INIT_CONFIG}\n`, err: '' })
    assert.ok(existsSync(join(root, INIT_CONFIG)))
    assert.deepEqual(await tmd(['check'], root), { code: 0, out: '', err: '' })
    mkdirSync(join(root, 'docs', 'notes'), { recursive: true })
    writeFileSync(join(root, 'docs/notes/a.md'), '# A\n\n## Summary\n\nText.\n\n## Details\n\n- **Owner:** `ana`\n')
    assert.deepEqual(await tmd(['check'], root), { code: 0, out: '', err: '' })
    const again = await tmd(['init'], root)
    assert.equal(again.code, 2)
    assert.match(again.err, /typed-markdown\.config\.mjs already exists/)
  })

  test('CLI init: the config loads in a package whose type is commonjs', async () => {
    const root = project({ 'package.json': '{ "name": "app", "type": "commonjs" }\n' })
    assert.equal((await tmd(['init'], root)).code, 0)
    assert.deepEqual(await tmd(['check'], root), { code: 0, out: '', err: '' })
  })

  test('CLI init: an existing typed-markdown.config.js is not overwritten', async () => {
    const root = project({ [CONFIG]: 'export default { kinds: {} }\n' })
    assert.deepEqual(await tmd(['init'], root), { code: 2, out: '', err: `tmd: ${CONFIG} already exists\n` })
    assert.equal(existsSync(join(root, INIT_CONFIG)), false)
  })

  test('CLI config: a directory with both config names exits 2', async () => {
    const root = project({ [CONFIG]: 'export default { kinds: {} }\n', [INIT_CONFIG]: 'export default { kinds: {} }\n' })
    const r = await tmd(['check'], root)
    assert.equal(r.code, 2)
    assert.match(r.err, /has both typed-markdown\.config\.js and typed-markdown\.config\.mjs; keep one/)
  })
}
