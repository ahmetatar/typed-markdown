// Writer API (SPEC.md sections 5 and 6): print, format, get, set, example, template, card. Shared
// by test/unit (src/) and test/dist (the bundle). Every expected text is written by hand from the canonical-form
// rules of SPEC.md, not taken from the library's output.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { loadFixtures, loadSchemaModule } from './fixtures.cases.js'

/** @param {string[]} lines */
const md = (lines) => lines.join('\n')

/**
 * @param {Record<string, any>} api
 * @param {(name: string, fn: () => void | Promise<void>) => unknown} test
 */
export function writeSuite(api, test) {
  const { doc, sections, section, heading, repeat, fields, token, tokens, oneOf, text, prose, list, checklist, steps, table, code, command, path, paths } = api
  const { print, format, get, set, example, template, card, read, check, DocumentError } = api

  const specS = doc({
    title: text(),
    sections: sections({
      Goal: prose(),
      Items: list(text()).optional(),
      Acs: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^AC-\d{2}$/ }), title: text() }),
          fields: fields({ Type: oneOf(['unit', 'e2e']), Run: command().optional() }),
          body: steps(['Given', 'When', 'Then']),
        }),
      ),
    }),
  })
  const SPEC = md([
    '# Orders', // 1
    '',
    '## Goal',
    '',
    'Serve   orders.', // 5
    '',
    '## Items',
    '',
    '* one',
    '* two', // 10
    '',
    '## Acs',
    '',
    '### `AC-01` Create',
    '', // 15
    '- **Type:** `unit`',
    '- __Run:__ `npm test`',
    '',
    '**Given** a',
    '', // 20
    '**Then** b',
    '',
    '### `AC-02` Read',
    '',
    '- **Type:** `e2e`', // 25
    '',
    '**Given** c',
    '',
  ])
  /** SPEC with `from` replaced by `to`; `from` must occur once. @param {string} from @param {string} to */
  const spec = (from, to) => {
    assert.equal(SPEC.split(from).length, 2, `"${from}" occurs once in SPEC`)
    return SPEC.replace(from, to)
  }

  const tasksS = doc({ title: text(), body: checklist({ id: token(), title: text() }, { fields: fields({ Covers: tokens() }).optional() }) })
  const TASKS = md(['# Tasks', '', '- [ ] `T-1` One', '  - **Covers:** `a`', '- [x] `T-2` Two', ''])

  const gridS = doc({ title: text(), sections: sections({ Grid: table({ Key: token(), Note: text().optional() }), Code: code({ lang: 'sh' }).optional() }) })
  const GRID = md(['# T', '', '## Grid', '', '| Key | Note |', '| :--- | --- |', '| `a` | one |', ''])

  // -------------------------------------------------------------------------------------------------------------
  // format

  const PAIRS = [
    ['M-05-closing-hashes', 'M-05-no-closing'],
    ['M-12-underscores', 'M-12-asterisks'],
    ['M-16-other-order', 'M-16-schema-order'],
    ['M-20-wrapped', 'M-20-comma-space'],
    ['M-22-asterisk', 'M-22-dash'],
    ['M-22-plus', 'M-22-dash'],
    ['M-24-loose', 'M-24-tight'],
    ['M-25-lazy-in-text', 'M-25-indented-continuation'],
  ]
  const fixtures = new Map(loadFixtures().map((f) => [f.name, f]))
  /** @param {string} name */
  const fixtureText = (name) => readFileSync(/** @type {any} */ (fixtures.get(name)).mdPath, 'utf8')

  for (const [deviant, canonical] of PAIRS) {
    test(`API format: ${deviant} formats to ${canonical}`, async () => {
      const f = /** @type {any} */ (fixtures.get(deviant))
      const schema = (await loadSchemaModule(f.expected.schema))(/** @type {any} */ (api))
      assert.equal(format(fixtureText(deviant), schema), fixtureText(canonical))
    })
  }

  test('API format: every canonical fixture is already in canonical form', async () => {
    for (const f of loadFixtures()) {
      if (f.expected.side !== 'canonical') continue
      const schema = (await loadSchemaModule(f.expected.schema))(/** @type {any} */ (api))
      assert.equal(format(fixtureText(f.name), schema), fixtureText(f.name), f.name)
    }
  })

  test('API format: M-02 mixed line endings become the dominant one; M-01 the BOM stays', async () => {
    const schema = (await loadSchemaModule('fields'))(/** @type {any} */ (api))
    assert.equal(format(fixtureText('M-02-mixed'), schema), '# Sample\r\n\r\n## Details\r\n\r\n- **Owner:** `ana`\r\n')
    const bom = fixtureText('M-01-bom')
    assert.equal(bom.charCodeAt(0), 0xfeff)
    assert.equal(format(bom, schema), bom)
    assert.equal(format(new TextEncoder().encode(bom), schema), bom)
  })

  test('API format: headings, labels, bullets, blank lines, comments, prose and steps', () => {
    const input = md([
      '# Orders #',
      '',
      '<!-- after title -->',
      '',
      '',
      '## Goal',
      '',
      'Serve   orders.',
      '<!-- in prose -->',
      '',
      '## Items',
      '',
      '+ one',
      '+ two',
      'continued',
      '',
      '## Acs',
      '',
      '<!-- lead comment -->',
      '',
      '### `AC-01` Create ###',
      '',
      '<!-- before fields -->',
      '',
      '- __Type:__ `unit`',
      '',
      '- **Run:** `npm test`',
      '',
      '__Given__ a',
      '',
      '',
      '**Then** b',
    ])
    const want = md([
      '# Orders',
      '',
      '<!-- after title -->',
      '',
      '## Goal',
      '',
      'Serve   orders.',
      '<!-- in prose -->',
      '',
      '## Items',
      '',
      '- one',
      '- two',
      '  continued',
      '',
      '## Acs',
      '',
      '<!-- lead comment -->',
      '',
      '### `AC-01` Create',
      '',
      '<!-- before fields -->',
      '',
      '- **Type:** `unit`',
      '- **Run:** `npm test`',
      '',
      '**Given** a',
      '',
      '**Then** b',
      '',
    ])
    assert.equal(format(input, specS), want)
  })

  test('API format: tasks, nested lists, [X], tables keep their alignment, fences', () => {
    assert.equal(
      format(md(['# Tasks', '', '* [X] `T-1` One', '    * **Covers:** `a`, `b`', '* [ ] `T-2` Two']), tasksS),
      md(['# Tasks', '', '- [x] `T-1` One', '  - **Covers:** `a`, `b`', '- [ ] `T-2` Two', '']),
    )
    assert.equal(
      format(md(['# T', '', '## Grid', '', '|Key|Note|', '|:-|-:|', '|`a`|one|', '|`b`||', '', '## Code', '', '~~~~sh', 'echo ```', '~~~~']), gridS),
      md(['# T', '', '## Grid', '', '| Key | Note |', '| :--- | ---: |', '| `a` | one |', '| `b` |  |', '', '## Code', '', '````sh', 'echo ```', '````', '']),
    )
  })

  test('API format: refuses a document with errors, and a schema that is not a doc()', () => {
    const bad = spec('`unit`', 'unit')
    assert.throws(() => format(bad, specS), (/** @type {any} */ e) => e instanceof DocumentError && e.name === 'DocumentError' && /has errors/.test(e.message) && e.errors.length === 1 && e.errors[0].code === 'missing-token')
    assert.throws(() => format(SPEC, token()), TypeError)
  })

  // -------------------------------------------------------------------------------------------------------------
  // get

  test('API get: values by path', () => {
    assert.deepEqual(get(SPEC, specS, ''), read(SPEC, specS).value)
    assert.deepEqual(get(SPEC, specS, 'title'), { md: 'Orders', plain: 'Orders' })
    assert.equal(get(SPEC, specS, 'title.md'), 'Orders')
    assert.deepEqual(get(SPEC, specS, 'Goal'), { md: 'Serve   orders.' })
    assert.deepEqual(get(SPEC, specS, 'Items[1]'), { md: 'two', plain: 'two' })
    assert.equal(get(SPEC, specS, 'Items[2]'), undefined)
    assert.equal(get(SPEC, specS, 'Acs[AC-01].Run'), 'npm test')
    assert.equal(get(SPEC, specS, 'Acs[AC-02].Run'), undefined)
    assert.equal(get(SPEC, specS, 'Acs[AC-09]'), undefined)
    assert.deepEqual(get(SPEC, specS, 'Acs[AC-01].body[1]'), ['Then', { md: 'b', plain: 'b' }])
    assert.equal(get(TASKS, tasksS, 'body[T-2].done'), true)
    assert.deepEqual(get(TASKS, tasksS, 'body[T-1].Covers'), ['a'])
    assert.equal(get(TASKS, tasksS, 'body[T-1].Covers[0]'), 'a')
    assert.deepEqual(get(GRID, gridS, 'Grid[0].Note'), { md: 'one', plain: 'one' })
    assert.equal(get(GRID, gridS, 'Code'), undefined)
  })

  test('API get: a path the schema does not have is a TypeError', () => {
    for (const p of ['Nope', 'Acs[AC-01].Nope', 'Items[x]', 'Items.x', 'Acs.x', 'Goal[0]', 'a..b', 'a.', 'Acs[AC-01', 'Acs[AC-01]x', '.Goal', '[0]']) {
      assert.throws(() => get(SPEC, specS, p), TypeError, p)
    }
    assert.throws(() => get(SPEC, specS, /** @type {any} */ (1)), TypeError)
  })

  test('API get: refuses a document with errors', () => {
    assert.throws(() => get(spec('`unit`', 'unit'), specS, 'title'), DocumentError)
  })

  // -------------------------------------------------------------------------------------------------------------
  // set

  test('API set: a field value: only its span is replaced, in canonical form', () => {
    const r = set(SPEC, specS, 'Acs[AC-02].Type', 'unit')
    assert.equal(r.text, spec('- **Type:** `e2e`', '- **Type:** `unit`'))
    assert.deepEqual(r.edits, [
      // Line 25 starts at offset 172 (the 24 lines before it hold 148 characters and 24 line endings).
      { range: { start: { line: 25, column: 13, offset: 184 }, end: { line: 25, column: 18, offset: 189 } }, replacement: '`unit`' },
    ])
  })

  test('API set: adds a field after the one before it in schema order, with the list\'s bullet', () => {
    assert.equal(set(SPEC, specS, 'Acs[AC-02].Run', 'make').text, spec('- **Type:** `e2e`\n', '- **Type:** `e2e`\n- **Run:** `make`\n'))
    const starred = spec('- **Type:** `e2e`', '* **Type:** `e2e`')
    assert.equal(set(starred, specS, 'Acs[AC-02].Run', 'make').text, spec('- **Type:** `e2e`\n', '* **Type:** `e2e`\n* **Run:** `make`\n'))
    // Before the first field when the new one comes first in schema order.
    const ab = doc({ title: text(), sections: sections({ F: fields({ A: token().optional(), B: token() }) }) })
    assert.equal(set('# T\n\n## F\n\n* **B:** `b`\n', ab, 'F.A', 'a').text, '# T\n\n## F\n\n* **A:** `a`\n* **B:** `b`\n')
  })

  test('API set: removes a field with its line', () => {
    assert.equal(set(SPEC, specS, 'Acs[AC-01].Run', undefined).text, spec('- **Type:** `unit`\n- __Run:__ `npm test`\n', '- **Type:** `unit`\n'))
  })

  test('API set: list items by index: change, append, remove from the end', () => {
    assert.equal(set(SPEC, specS, 'Items[0]', 'uno').text, spec('* one', '* uno'))
    assert.equal(set(SPEC, specS, 'Items[2]', 'three').text, spec('* two\n', '* two\n* three\n'))
    assert.equal(set(SPEC, specS, 'Items[1]', undefined).text, spec('* one\n* two\n', '* one\n'))
    assert.throws(() => set(SPEC, specS, 'Items[3]', 'four'), TypeError)
    assert.throws(() => set(SPEC, specS, 'Items[2]', undefined), TypeError)
  })

  test('API set: entries: add after the last, remove, rename in place, change the title', () => {
    const ac3 = { id: 'AC-03', title: 'Delete', Type: 'unit', body: [['Given', 'd']] }
    assert.equal(set(SPEC, specS, 'Acs[AC-03]', ac3).text, spec('**Given** c\n', '**Given** c\n\n### `AC-03` Delete\n\n- **Type:** `unit`\n\n**Given** d\n'))
    assert.equal(
      set(SPEC, specS, 'Acs[AC-01]', undefined).text,
      spec('### `AC-01` Create\n\n- **Type:** `unit`\n- __Run:__ `npm test`\n\n**Given** a\n\n**Then** b\n\n', ''),
    )
    assert.equal(set(SPEC, specS, 'Acs[AC-02]', undefined).text, spec('**Then** b\n\n### `AC-02` Read\n\n- **Type:** `e2e`\n\n**Given** c\n', '**Then** b\n'))
    assert.equal(set(SPEC, specS, 'Acs[AC-01].id', 'AC-09').text, spec('### `AC-01` Create', '### `AC-09` Create'))
    assert.equal(set(SPEC, specS, 'Acs[AC-01].title', 'Make').text, spec('### `AC-01` Create', '### `AC-01` Make'))
  })

  test('API set: steps by index', () => {
    const body = [['Given', 'a'], ['When', 'x'], ['Then', 'b']]
    assert.equal(set(SPEC, specS, 'Acs[AC-01].body', body).text, spec('**Then** b\n', '**When** x\n\n**Then** b\n'))
    assert.equal(set(SPEC, specS, 'Acs[AC-01].body[1]', undefined).text, spec('**Given** a\n\n**Then** b\n', '**Given** a\n'))
  })

  test('API set: title, prose, a whole section added or removed', () => {
    assert.equal(set(SPEC, specS, 'title', 'Orders API').text, spec('# Orders\n', '# Orders API\n'))
    assert.equal(set(SPEC, specS, 'Goal', 'New goal.').text, spec('Serve   orders.', 'New goal.'))
    assert.equal(set(SPEC, specS, 'Items', undefined).text, spec('## Items\n\n* one\n* two\n\n', ''))
    const noItems = spec('## Items\n\n* one\n* two\n\n', '')
    assert.equal(set(noItems, specS, 'Items', ['one']).text, spec('* one\n* two\n', '- one\n'))
  })

  test('API set: entries that change order are rewritten in canonical form; with a comment inside, refused', () => {
    const v = read(SPEC, specS).value
    const want = spec(
      '### `AC-01` Create\n\n- **Type:** `unit`\n- __Run:__ `npm test`\n\n**Given** a\n\n**Then** b\n\n### `AC-02` Read\n\n- **Type:** `e2e`\n\n**Given** c\n',
      '### `AC-02` Read\n\n- **Type:** `e2e`\n\n**Given** c\n\n### `AC-01` Create\n\n- **Type:** `unit`\n- **Run:** `npm test`\n\n**Given** a\n\n**Then** b\n',
    )
    assert.equal(set(SPEC, specS, 'Acs', [v.Acs[1], v.Acs[0]]).text, want)
    const commented = spec('**Then** b\n', '**Then** b\n\n<!-- note -->\n')
    assert.throws(() => set(commented, specS, 'Acs', [v.Acs[1], v.Acs[0]]), (/** @type {any} */ e) => e instanceof DocumentError && /HTML comment/.test(e.message))
  })

  test('API set: tasks: the box, nested fields, a new task, a removed task', () => {
    const r = set(TASKS, tasksS, 'body[T-1].done', true)
    assert.equal(r.text, TASKS.replace('- [ ] `T-1`', '- [x] `T-1`'))
    assert.deepEqual(r.edits, [{ range: { start: { line: 3, column: 4, offset: 12 }, end: { line: 3, column: 5, offset: 13 } }, replacement: 'x' }])
    assert.equal(set(TASKS, tasksS, 'body[T-2].done', false).text, TASKS.replace('- [x] `T-2`', '- [ ] `T-2`'))
    assert.equal(set(TASKS, tasksS, 'body[T-2].Covers', ['b']).text, TASKS.replace('`T-2` Two\n', '`T-2` Two\n  - **Covers:** `b`\n'))
    assert.equal(set(TASKS, tasksS, 'body[T-1].Covers', undefined).text, TASKS.replace('  - **Covers:** `a`\n', ''))
    assert.equal(set(TASKS, tasksS, 'body[T-1].Covers[1]', 'c').text, TASKS.replace('`a`\n', '`a`, `c`\n'))
    assert.equal(set(TASKS, tasksS, 'body[T-3]', { done: false, id: 'T-3', title: 'Three' }).text, TASKS + '- [ ] `T-3` Three\n')
    assert.equal(set(TASKS, tasksS, 'body[T-1]', undefined).text, md(['# Tasks', '', '- [x] `T-2` Two', '']))
    // tasks that change order: the list is rewritten in canonical form
    const swapped = [...get(TASKS, tasksS, 'body')].reverse()
    assert.equal(set(TASKS, tasksS, 'body', swapped).text, md(['# Tasks', '', '- [x] `T-2` Two', '- [ ] `T-1` One', '  - **Covers:** `a`', '']))
  })

  test('API set: table rows and a new section', () => {
    assert.equal(set(GRID, gridS, 'Grid[0].Note', 'uno').text, GRID.replace('| one |', '| uno |'))
    assert.equal(set(GRID, gridS, 'Grid[1]', { Key: 'b' }).text, GRID + '| `b` |  |\n')
    const empty = md(['# T', '', '## Grid', '', '| Key | Note |', '| --- | --- |', ''])
    assert.equal(set(empty, gridS, 'Grid[0]', { Key: 'a' }).text, empty + '| `a` |  |\n')
    assert.equal(set(GRID, gridS, 'Grid', []).text, md(['# T', '', '## Grid', '', '| Key | Note |', '| :--- | --- |', '']))
    assert.equal(set(GRID, gridS, 'Code', { lang: 'sh', code: 'ls' }).text, GRID + '\n## Code\n\n```sh\nls\n```\n')
    assert.equal(set(GRID, gridS, 'Code', { lang: 'sh', code: '' }).text, GRID + '\n## Code\n\n```sh\n```\n')
  })

  test('canonical form: a | in a token in a table cell is escaped (print, set, format)', () => {
    const pipeS = doc({ title: text(), sections: sections({ Rules: table({ Files: token(), Pattern: token(), Also: tokens().optional(), Why: text() }) }) })
    const PIPE = md(['# T', '', '## Rules', '', '| Files | Pattern | Also | Why |', '| --- | --- | --- | --- |', '| `*.css` | `a\\|b` | `c\\|d`, `e` | x \\| y |', ''])
    const row = { Files: '*.css', Pattern: 'a|b', Also: ['c|d', 'e'], Why: { md: 'x \\| y', plain: 'x | y' } }
    assert.deepEqual(read(PIPE, pipeS), { value: { title: { md: 'T', plain: 'T' }, Rules: [row] }, errors: [] })
    assert.equal(print(pipeS, { title: 'T', Rules: [{ ...row, Why: 'x \\| y' }] }), PIPE)
    assert.equal(format(PIPE, pipeS), PIPE)
    assert.equal(set(PIPE, pipeS, 'Rules[0].Pattern', 'p|q|r').text, PIPE.replace('`a\\|b`', '`p\\|q\\|r`'))
    // outside a table a | needs no escape
    assert.equal(set(SPEC, specS, 'Acs[AC-02].Run', 'a|b').text, spec('- **Type:** `e2e`\n', '- **Type:** `e2e`\n- **Run:** `a|b`\n'))
    // GFM cannot keep a backslash right before a | in a cell: refused, not written
    assert.throws(() => set(PIPE, pipeS, 'Rules[0].Pattern', 'a\\|b'), DocumentError)
    const pairS = doc({ title: text(), sections: sections({ P: table({ Pair: api.inline({ id: token(), note: text() }) }) }) })
    assert.equal(print(pairS, { title: 'T', P: [{ Pair: { id: 'a|b', note: 'n' } }] }), md(['# T', '', '## P', '', '| Pair |', '| --- |', '| `a\\|b` n |', '']))
  })

  test('API set: CRLF files get CRLF, a BOM stays', () => {
    const crlf = SPEC.replace(/\n/g, '\r\n')
    const r = set(crlf, specS, 'Acs[AC-02].Run', 'make')
    assert.equal(r.text, spec('- **Type:** `e2e`\n', '- **Type:** `e2e`\n- **Run:** `make`\n').replace(/\n/g, '\r\n'))
    assert.equal(r.edits[0].replacement, '\r\n- **Run:** `make`')
    assert.equal(set('﻿' + SPEC, specS, 'title', 'X').text, '﻿' + spec('# Orders\n', '# X\n'))
  })

  test('API set: setting a value to itself changes nothing (GetPut), even in a non-canonical document', () => {
    assert.deepEqual(set(SPEC, specS, 'Acs[AC-01]', get(SPEC, specS, 'Acs[AC-01]')), { text: SPEC, edits: [] })
    assert.deepEqual(set(SPEC, specS, '', get(SPEC, specS, '')), { text: SPEC, edits: [] })
  })

  test('API set: refuses a result that would not read cleanly, and a document with errors', () => {
    assert.throws(() => set(SPEC, specS, 'Acs[AC-01].id', 'X-1'), (/** @type {any} */ e) => e instanceof DocumentError && e.errors.map((/** @type {any} */ x) => x.code).join() === 'pattern-mismatch')
    assert.throws(() => set(SPEC, specS, 'title', 'a\nb'), (/** @type {any} */ e) => e instanceof DocumentError && e.errors.length > 0)
    assert.throws(() => set(SPEC, specS, 'Acs[AC-01].Type', undefined), (/** @type {any} */ e) => e instanceof DocumentError && e.errors.map((/** @type {any} */ x) => x.code).join() === 'missing-field')
    assert.throws(() => set(SPEC, specS, 'Items', []), (/** @type {any} */ e) => e instanceof DocumentError && /read back/.test(e.message))
    assert.throws(() => set(SPEC, specS, 'title', ' X'), (/** @type {any} */ e) => e instanceof DocumentError && /read back/.test(e.message))
    const bad = spec('`unit`', 'unit')
    assert.throws(() => set(bad, specS, 'title', 'X'), (/** @type {any} */ e) => e instanceof DocumentError && /has errors/.test(e.message) && e.errors.length === check(bad, specS).length)
    assert.throws(() => set(SPEC, specS, 'Nope', 1), TypeError)
  })

  test('API set: optional parts that are absent: a section, a field region, an entry, a list', () => {
    const notesS = doc({ title: text(), sections: sections({ Notes: repeat(section({ heading: heading(3, { id: token(), title: text() }) })).optional() }) })
    assert.equal(get('# T\n', notesS, 'Notes[a]'), undefined)
    assert.equal(get('# T\n', notesS, 'title.md.length'), undefined)
    assert.equal(set('# T\n', notesS, 'Notes[a]', { id: 'a', title: 'A' }).text, '# T\n\n## Notes\n\n### `a` A\n')
    assert.equal(set('# T\n\n## Notes\n\n### `a` A\n', notesS, 'Notes[a].title', 'B').text, '# T\n\n## Notes\n\n### `a` B\n')
    assert.throws(() => set(SPEC, specS, 'Acs[AC-03].title', 'X'), DocumentError) // a new entry with no id
    const noItems = spec('## Items\n\n* one\n* two\n\n', '')
    assert.equal(set(noItems, specS, 'Items[0]', 'one').text, spec('* one\n* two\n', '- one\n'))
    // An item whose content starts on the next line has its content one column after the bullet.
    assert.equal(set(spec('* two', '*\n  two'), specS, 'Items[1]', 'a\nb').text, spec('* two', '*\n  a\n  b'))
    // An entry before the first kept one.
    const ac0 = { id: 'AC-00', title: 'Zero', Type: 'unit', body: [['Given', 'z']] }
    const v = read(SPEC, specS).value
    assert.equal(set(SPEC, specS, 'Acs', [ac0, ...v.Acs]).text, spec('### `AC-01` Create', '### `AC-00` Zero\n\n- **Type:** `unit`\n\n**Given** z\n\n### `AC-01` Create'))
  })

  test('API set: a fields region with only optional fields: add to an empty one, replace all, remove all', () => {
    const ab = doc({ title: text(), sections: sections({ F: fields({ A: token().optional(), B: token().optional() }) }) })
    assert.equal(set('# T\n\n## F\n\n<!-- c -->\n', ab, 'F.A', 'a').text, '# T\n\n## F\n\n<!-- c -->\n\n- **A:** `a`\n')
    assert.equal(set('# T\n\n## F\n\n* **A:** `a`\n', ab, 'F', { B: 'b' }).text, '# T\n\n## F\n\n- **B:** `b`\n')
    assert.equal(set('# T\n\n## F\n\n- **A:** `a`\n', ab, 'F.A', undefined).text, '# T\n\n## F\n')
    const abc = doc({ title: text(), sections: sections({ F: fields({ A: token().optional(), B: token().optional(), C: token().optional() }) }) })
    assert.equal(set('# T\n\n## F\n\n- **A:** `a`\n- **C:** `c`\n', abc, 'F', { A: 'a', B: 'b' }).text, '# T\n\n## F\n\n- **A:** `a`\n- **B:** `b`\n')
  })

  test('API set: a fields list that goes takes the comments before it', () => {
    const nb = doc({
      title: text(),
      sections: sections({ N: repeat(section({ heading: heading(3, { id: token(), title: text() }), fields: fields({ L: tokens() }).optional(), body: prose().optional() })) }),
    })
    assert.equal(set('# T\n\n## N\n\n### `a` A\n\n<!-- c -->\n\n- **L:** `x`\n\nProse.\n', nb, 'N[a].L', undefined).text, '# T\n\n## N\n\n### `a` A\n\nProse.\n')
  })

  test('API set and format: a checklist without fields, a tab after the bullet, an entry with no body', () => {
    const plainTasks = doc({ title: text(), body: checklist({ id: token(), title: text() }) })
    assert.equal(set('# T\n\n- [ ] `a` A\n', plainTasks, 'body[a].done', true).text, '# T\n\n- [x] `a` A\n')
    assert.equal(set('# T\n\n- [ ] `a` A\n', plainTasks, 'body[b]', { done: false, id: 'b', title: 'B' }).text, '# T\n\n- [ ] `a` A\n- [ ] `b` B\n')
    assert.equal(set('# T\n\n- [ ] `a` A\n', plainTasks, 'body[a]', { done: true, id: 'a', title: 'A' }).text, '# T\n\n- [x] `a` A\n')
    assert.equal(set(TASKS.replace('- [x] `T-2`', '-\t[x] `T-2`'), tasksS, 'body[T-2].Covers', ['b']).text, TASKS.replace('- [x] `T-2` Two\n', '-\t[x] `T-2` Two\n    - **Covers:** `b`\n'))
    const bodyless = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }), fields: fields({ S: token() }) })) }) })
    assert.equal(format('# T\n\n## E\n\n### `a` A\n\n* **S:** `s`\n\n<!-- c -->\n', bodyless), '# T\n\n## E\n\n### `a` A\n\n- **S:** `s`\n\n<!-- c -->\n')
  })

  // -------------------------------------------------------------------------------------------------------------
  // print, example, template, card

  test('API print: a value in canonical form; token fences fit their value', () => {
    const v = {
      title: 'Orders',
      Goal: 'Serve orders.',
      Acs: [{ id: 'AC-01', title: 'Create', Type: 'unit', Run: 'a`b', body: [['Given', 'a'], ['Then', 'b']] }],
    }
    assert.equal(
      print(specS, v),
      md(['# Orders', '', '## Goal', '', 'Serve orders.', '', '## Acs', '', '### `AC-01` Create', '', '- **Type:** `unit`', '- **Run:** ``a`b``', '', '**Given** a', '', '**Then** b', '']),
    )
    const toks = doc({ title: text(), sections: sections({ F: fields({ T: tokens() }) }) })
    assert.equal(print(toks, { title: 'T', F: { T: ['`a', ' b ', 'a``b', 'x`y``z'] } }), '# T\n\n## F\n\n- **T:** `` `a ``, `  b  `, `a``b`, ```x`y``z```\n')
    const items = doc({ title: text(), sections: sections({ L: list(api.inline({ id: token(), note: text().optional() })) }) })
    assert.equal(print(items, { title: 'T', L: [{ id: 'a' }, { id: 'b', note: 'n' }] }), '# T\n\n## L\n\n- `a`\n- `b` n\n')
  })

  test('API print: refuses a value that does not print to itself, a value of the wrong shape and a schema that is not a doc()', () => {
    assert.throws(() => print(specS, { title: 'T', Goal: 'g', Acs: [{ id: 'X', title: 't', Type: 'unit', body: [['Given', 'a']] }] }), (/** @type {any} */ e) => e instanceof DocumentError && e.errors.length > 0)
    assert.throws(() => print(specS, { title: 1, Goal: 'g', Acs: [] }), TypeError)
    assert.throws(() => print(specS, null), TypeError)
    assert.throws(() => print(specS, { title: 'T', Goal: 'g', Acs: [], Extra: 1 }), (/** @type {any} */ e) => e instanceof DocumentError && /different value/.test(e.message))
    assert.throws(() => print(specS, { title: 'T', Goal: 'g', Acs: [{ id: 1, title: 't', Type: 'unit', body: [] }] }), /expected a token value/)
    assert.throws(() => print(specS, { title: 'T', Goal: 'g', Acs: {} }), /expected an array/)
    assert.throws(() => print(gridS, { title: 'T', Grid: [], Code: 'ls' }), /expected \{ lang, code \}/)
    const toks = doc({ title: text(), sections: sections({ F: fields({ T: tokens() }) }) })
    assert.throws(() => print(toks, { title: 'T', F: { T: 'a' } }), /expected a list of tokens/)
    assert.throws(() => print(token(), {}), TypeError)
  })

  const small = doc({
    title: text({ example: 'Orders' }),
    intro: text().optional(),
    sections: sections({
      Scope: fields({ Owner: token({ example: 'ana' }), Note: text().none().optional() }),
      Acs: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^AC-\d{2}$/ }), title: text() }),
          body: steps(['Given', 'Then']),
          example: [
            { id: 'AC-01', title: 'Create', body: [['Given', 'a']] },
            { id: 'AC-02', title: 'Read', body: [['Then', 'b']] },
          ],
        }),
        { min: 1 },
      ),
    }),
  })
  const SMALL_EXAMPLE = md([
    '# Orders',
    '',
    'Text',
    '',
    '## Scope',
    '',
    '- **Owner:** `ana`',
    '- **Note:** —',
    '',
    '## Acs',
    '',
    '### `AC-01` Create',
    '',
    '**Given** a',
    '',
    '### `AC-02` Read',
    '',
    '**Then** b',
    '',
  ])

  test('API example: built from the examples and placeholders', () => {
    assert.equal(example(small), SMALL_EXAMPLE)
    const noIntro = read(SMALL_EXAMPLE, small).value
    delete noIntro.intro
    assert.equal(print(small, noIntro), SMALL_EXAMPLE.replace('Text\n\n', ''))
    const plain = doc({ title: text(), sections: sections({ Tags: list(tokens({ min: 2 })), Code: code(), Notes: prose() }), })
    assert.equal(example(plain), md(['# Title', '', '## Tags', '', '- `value`, `value`', '', '## Code', '', '```', 'code', '```', '', '## Notes', '', 'Text.', '']))
    const todo = doc({ title: text(), body: checklist({ id: token({ example: 'T-1' }), title: text() }) })
    assert.equal(example(todo), '# Title\n\n- [ ] `T-1` Text\n')
  })

  test('API example: a pattern needs an example; ids must differ', () => {
    assert.throws(() => example(doc({ title: text(), sections: sections({ F: fields({ Id: token({ pattern: /^x$/ }) }) }) })), /F\.Id has a pattern/)
    assert.throws(() => example(doc({ title: text({ pattern: /^x$/ }) })), /title has a pattern/)
    const twice = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }) }), { min: 2 }) }) })
    assert.throws(() => example(twice), /distinct ids/)
    assert.throws(() => example(token()), TypeError)
  })

  test('API template: headings, required field labels, a comment for the rest', () => {
    const t = template(small)
    assert.equal(
      t,
      md([
        '#',
        '',
        '<!-- intro: one paragraph of text. -->',
        '',
        '## Scope',
        '',
        '- **Owner:**',
        '',
        '<!-- optional fields: **Note:** -->',
        '',
        '## Acs',
        '',
        '<!-- entries (at least 1), each: A `###` heading: a value in backticks matching /^AC-\\d{2}$/, then text. Then: paragraphs, one per step, each starting with one of **Given**, **Then**, then text. -->',
        '',
      ]),
    )
    assert.deepEqual(read(t, small).errors.map((/** @type {any} */ e) => `${e.code} ${e.path}`), ['empty-value title', 'empty-value Scope.Owner', 'item-count Acs'])
    assert.throws(() => template(token()), TypeError)
  })

  test('API card: structure, rules and the example', () => {
    const want = [
      '# Format: small',
      '',
      'Write the document in plain GitHub Markdown with this structure. Only the parts marked "free Markdown" may hold anything else.',
      '',
      '## Structure',
      '',
      '- The first line is the title: `# ` then text.',
      '- Then the intro (optional): one paragraph of text.',
      '- Then these sections, in this order, with exactly these titles:',
      '  - `## Scope`: a bullet list of fields, one per line, in this order:',
      '    - `**Owner:**` then a value in backticks.',
      '    - `**Note:**` then text, or — when there is none (optional).',
      '  - `## Acs`: entries (at least 1), each:',
      '    - A `###` heading: a value in backticks matching /^AC-\\d{2}$/, then text.',
      '    - Then: paragraphs, one per step, each starting with one of **Given**, **Then**, then text.',
      '',
      '## Rules',
      '',
      '- Write ids, choices, paths, commands and references in backticks, as in `AC-01`. Separate several with ", ".',
      '- Write a field as a list item "- **Label:** value": the label in bold with the colon inside, then one space.',
      '- A heading with an id starts with the id in backticks, then one space and the title.',
      '- Put one blank line between blocks. An HTML comment on a line of its own is ignored.',
      '- When you edit a document, change only what you were asked to change, and copy every other line as it is.',
      '- Where a field allows none, write — (an em dash) as its whole value.',
      '',
      '## Example',
      '',
      '```markdown',
      SMALL_EXAMPLE + '```',
      '',
    ].join('\n')
    assert.equal(card(small, { name: 'small' }), want)
    const fenced = doc({ title: text(), sections: sections({ Code: code({ example: '```' }) }) })
    // The example holds a four-backtick fence (its code is ```), so the card's fence has five.
    assert.match(card(fenced), /\n`````markdown\n# Title\n[\s\S]*\n`````\n$/)
    assert.doesNotMatch(card(fenced), /em dash/)
    assert.match(card(fenced), /^# Format\n/)
    const choice = doc({ title: text(), sections: sections({ F: fields({ State: oneOf(['open', 'done']) }) }) })
    assert.match(card(choice), /\n    - `\*\*State:\*\*` then one of `open`, `done`, in backticks\.\n/)
    // A path says what it is relative to (the evaluation: models gave a root path where the file's directory was meant).
    const located = doc({
      title: text(),
      sections: sections({
        F: fields({
          A: path(),
          B: path({ relativeTo: 'file' }),
          C: paths({ exists: true }),
          D: paths({ relativeTo: 'file', min: 1 }),
        }),
      }),
    })
    assert.match(
      card(located),
      new RegExp(
        [
          "    - `\\*\\*A:\\*\\*` then a file path in backticks, relative to the project root\\.",
          "    - `\\*\\*B:\\*\\*` then a file path in backticks, relative to this file's directory\\.",
          '    - `\\*\\*C:\\*\\*` then file paths in backticks, relative to the project root, separated by ", "\\.',
          "    - `\\*\\*D:\\*\\*` then file paths in backticks, relative to this file's directory, separated by \", \" \\(at least 1\\)\\.",
        ].join('\n'),
      ),
    )
  })
}

