// Reader API and combinator checks that the fixtures do not reach, shared by test/unit (src/) and test/dist (the
// bundle). Expected values are hand-written from SPEC.md (sections 2 and 3) and docs/errors.md.

import assert from 'node:assert/strict'

/** @param {any} e  an error reduced to what a fixture asserts: code, path, start and end line:column, fix */
export const brief = (e) =>
  `${e.code} ${JSON.stringify(e.path)} ${e.range.start.line}:${e.range.start.column}-${e.range.end.line}:${e.range.end.column}` +
  (e.fix ? ` fix ${JSON.stringify(e.fix.replacement)}` : '')

/**
 * @param {Record<string, any>} api
 * @param {(name: string, fn: () => void) => unknown} test
 */
export function readSuite(api, test) {
  const { read, check, doc, sections, section, heading, repeat, fields, token, tokens, oneOf, text, prose, list } = api
  const { checklist, steps, table, code, inline, ref, command, path, paths } = api

  const details = doc({ title: text(), sections: sections({ Details: fields({ Owner: token(), Tags: tokens().optional() }) }) })

  test('API check returns the errors read returns', () => {
    const src = '# T\n\n## Details\n\n- **Owner:** ana\n'
    assert.deepEqual(check(src, details), read(src, details).errors)
    assert.deepEqual(check(src, details).map(brief), ['missing-token "Details.Owner" 5:14-5:17 fix "`ana`"'])
  })

  test('API read: the schema must be a doc()', () => {
    assert.throws(() => read('# T\n', token()), TypeError)
    assert.throws(() => read('# T\n', undefined), TypeError)
  })

  test('API read: bytes with a BOM; opts.file goes into every error', () => {
    const bytes = new TextEncoder().encode('﻿# T\n\n## Details\n\n- **Owner:** ana\n')
    const r = read(bytes, details, { file: 'docs/x.md' })
    assert.deepEqual(r.value, { title: { md: 'T', plain: 'T' }, Details: {} })
    assert.deepEqual(r.errors.map((/** @type {any} */ e) => [e.code, e.file]), [['missing-token', 'docs/x.md']])
    assert.equal(read('# T\n\n## Details\n\n- **Owner:** `a`\n', details).errors.length, 0)
    assert.equal('file' in read('# T\n\n## Details\n\n- **Owner:** a\n', details).errors[0], false)
  })

  test('API read: an error carries code, range, path, message, and expected/found when known', () => {
    const [e] = read('# T\n\n## Details\n\n- **Owner:** `a`\n- **Tgas:** `x`\n', details).errors
    assert.deepEqual(Object.keys(e).sort(), ['code', 'expected', 'fix', 'found', 'message', 'path', 'range'])
    assert.equal(e.code, 'unknown-field')
    assert.equal(e.found, 'Tgas')
    assert.equal(e.expected, 'Owner, Tags')
    assert.deepEqual(e.range, { start: { line: 6, column: 3, offset: 36 }, end: { line: 6, column: 12, offset: 45 } })
    assert.deepEqual(e.fix, { range: e.range, replacement: '**Tags:**' })
    assert.match(e.message, /Did you mean "Tags"\?/)
  })

  test('combinators: modifiers return copies and keep each other', () => {
    const t = token()
    const o = t.optional()
    assert.notEqual(o, t)
    assert.equal(t.isOptional, false)
    assert.equal(o.isOptional, true)
    const both = t.none().optional()
    assert.equal(both.allowsNone, true)
    assert.equal(both.isOptional, true)
    assert.equal(t.optional().none().isOptional, true)
  })

  test('combinators: bad arguments throw a TypeError', () => {
    const h = heading(3, { id: token(), title: text() })
    const bad = [
      () => token({ pattern: '^x$' }),
      () => oneOf([]),
      () => oneOf(['a', '']),
      () => oneOf('a'),
      () => ref(''),
      () => tokens({ min: -1 }),
      () => paths({ max: 1.5 }),
      () => text({ pattern: 1 }),
      () => inline({}),
      () => inline({ a: text(), b: token() }),
      () => inline({ a: prose() }),
      () => inline({ a: 'x' }),
      () => fields({}),
      () => fields({ A: prose() }),
      () => list(prose()),
      () => list(undefined),
      () => checklist({ title: text() }),
      () => checklist({ id: token() }, { fields: token() }),
      () => steps([]),
      () => steps(['Given', '']),
      () => table({}),
      () => table({ A: prose() }),
      () => code({ lang: 'a b' }),
      () => code({ lang: 1 }),
      () => heading(1, { id: token() }),
      () => heading(7, { id: token() }),
      () => section(undefined),
      () => section({ heading: token() }),
      () => section({ heading: h, fields: token() }),
      () => section({ heading: h, body: token() }),
      () => section({ heading: h, check: 1 }),
      () => repeat(token()),
      () => sections({}),
      () => sections({ A: token() }),
      () => doc(undefined),
      () => doc({ title: token() }),
      () => doc({ title: text(), intro: token() }),
      () => doc({ title: text(), sections: prose() }),
      () => doc({ title: text(), body: token() }),
      () => doc({ title: text(), sections: sections({ A: prose() }), body: prose() }),
    ]
    bad.forEach((f, i) => assert.throws(f, TypeError, `case ${i}`))
    for (const ok of [command(), path({ exists: true }), ref('spec', { field: 'id' }), code(), heading(6, { date: text() })]) {
      assert.equal(typeof ok.kind, 'string')
    }
  })

  test('combinators: tokens min and max give item-count', () => {
    const s = doc({ title: text(), sections: sections({ D: fields({ A: tokens({ min: 2 }), B: tokens({ max: 1 }) }) }) })
    const r = read('# T\n\n## D\n\n- **A:** `a`\n- **B:** `a`, `b`\n', s)
    assert.deepEqual(r.errors.map(brief), ['item-count "D.A" 5:10-5:13', 'item-count "D.B" 6:10-6:18'])
  })

  test('combinators: a list region with too many items gives item-count over the list', () => {
    const s = doc({ title: text(), sections: sections({ L: list(text(), { max: 1 }) }) })
    assert.deepEqual(read('# T\n\n## L\n\n- a\n- b\n', s).errors.map(brief), ['item-count "L" 5:1-6:4'])
  })

  test('combinators: table cells: empty, optional, comment', () => {
    const s = doc({ title: text(), sections: sections({ T: table({ A: token(), B: text().optional() }) }) })
    const r = read('# T\n\n## T\n\n| A | B |\n| - | - |\n| `x` |  |\n|  | b |\n| `y` | <!-- c --> |\n', s)
    assert.deepEqual(r.errors.map(brief), ['empty-value "T" 8:1-8:4', 'inline-comment "T" 9:9-9:19'])
    assert.deepEqual(read('# T\n\n## T\n\n| A | B |\n| - | - |\n| `x` |  |\n', s).value.T, [{ A: 'x' }])
  })

  test('combinators: text() as a section is one paragraph', () => {
    const s = doc({ title: text(), sections: sections({ S: text() }) })
    assert.deepEqual(read('# T\n\n## S\n\nOne *line*.\n', s).value.S, { md: 'One *line*.', plain: 'One line.' })
    assert.deepEqual(read('# T\n\n## S\n\n> quote\n', s).errors.map(brief), ['unexpected-node "S" 5:1-5:8'])
    assert.deepEqual(read('# T\n\n## S\n\nOne.\n\nTwo.\n', s).errors.map(brief), ['unexpected-node "S" 7:1-7:5'])
    assert.deepEqual(read('# T\n\n## S\n', s).errors.map(brief), ['empty-value "S" 3:1-3:5'])
  })

  test('combinators: inline() with a token as its last part rejects text after it', () => {
    const s = doc({ title: text(), sections: sections({ D: fields({ State: inline({ status: oneOf(['done']) }) }) }) })
    assert.deepEqual(read('# T\n\n## D\n\n- **State:** `done`\n', s).value.D, { State: { status: 'done' } })
    assert.deepEqual(read('# T\n\n## D\n\n- **State:** `done` late\n', s).errors.map(brief), ['token-extra "D.State.status" 5:20-5:25'])
  })

  test('combinators: a prose intro before a block body takes the paragraphs before it', () => {
    const s = doc({ title: text(), intro: prose().optional(), body: list(text()) })
    const r = read('# T\n\nFirst.\n\nSecond.\n\n- a\n', s)
    assert.deepEqual(r.errors, [])
    assert.deepEqual(r.value, { title: { md: 'T', plain: 'T' }, intro: { md: 'First.\n\nSecond.' }, body: [{ md: 'a', plain: 'a' }] })
  })

  test('combinators: a document with neither sections nor body reports what follows the intro', () => {
    const s = doc({ title: text(), intro: text() })
    assert.deepEqual(read('# T\n\nIntro.\n\n***\n', s).errors.map(brief), ['unexpected-node "" 5:1-5:4'])
  })

  test('combinators: checklist ids are unique; a task needs its fields', () => {
    const s = doc({ title: text(), body: checklist({ id: token(), title: text() }, { fields: fields({ Covers: tokens() }) }) })
    const r = read('# T\n\n- [ ] `T-01` A\n  - **Covers:** `x`\n- [ ] `T-01` B\n  - **Covers:** `y`\n- [x] `T-02` C\n', s)
    assert.deepEqual(r.errors.map(brief), ['duplicate-id "body[T-01]" 5:7-5:13', 'missing-field "body[T-02].Covers" 7:15-7:15'])
  })

  test('combinators: a steps paragraph with no bold keyword', () => {
    const s = doc({ title: text(), sections: sections({ S: steps(['Given']) }) })
    assert.deepEqual(read('# T\n\n## S\n\nGiven a start\n', s).errors.map(brief), ['step-keyword "S" 5:1-5:14'])
    assert.deepEqual(read('# T\n\n## S\n\n**Given**\n', s).errors.map(brief), ['empty-value "S" 5:1-5:10'])
    assert.deepEqual(read('# T\n\n## S\n\n**Given**  two\n', s).errors.map(brief), ['spacing "S" 5:10-5:12 fix " "'])
  })

  test('M-28 the short comments <!--> and <!---> are closed', () => {
    assert.deepEqual(read('# T\n\n## Details\n\n<!-->\n\n<!--->\n\n- **Owner:** `a`\n', details).errors, [])
  })

  test('M-11 a colon outside the bold right before the value', () => {
    assert.deepEqual(read('# T\n\n## Details\n\n- **Owner**:`a`\n', details).errors.map(brief), [
      'label-format "Details" 5:3-5:13 fix "**Owner:**"',
      'spacing "Details.Owner" 5:13-5:13 fix " "',
    ])
  })

  test('M-11 a plain label right before the value, with no space', () => {
    assert.deepEqual(read('# T\n\n## Details\n\n- Owner:`a`\n', details).errors.map(brief), [
      'label-format "Details" 5:3-5:9 fix "**Owner:**"',
      'spacing "Details.Owner" 5:9-5:9 fix " "',
    ])
  })

  test('M-11 a plain label whose text differs from its source (a character reference) is not a label: no fix', () => {
    // The fix would rewrite the source from the text node, so a label written with an entity is not recognised: the
    // item is reported whole, without a fix, and the required field it may have meant is missing.
    assert.deepEqual(read('# T\n\n## Details\n\n- Own&amp;er: `ana`\n', details).errors.map(brief), [
      'label-format "Details" 5:1-5:20',
      'missing-field "Details.Owner" 5:20-5:20',
    ])
  })

  test('M-35 a label holding U+FFFD: one error, nothing reported missing', () => {
    assert.deepEqual(read('# T\n\n## Details\n\n- **Ow\uFFFDner:** `a`\n', details).errors.map(brief), ['invalid-utf8 "Details" 5:7-5:8'])
  })

  test('combinators: list items hold one paragraph with no comment', () => {
    const s = doc({ title: text(), sections: sections({ L: list(text()) }) })
    assert.deepEqual(read('# T\n\n## L\n\n- a\n\n  more\n- b <!-- c -->\n', s).errors.map(brief), [
      'unexpected-node "L" 7:3-7:7',
      'inline-comment "L" 8:5-8:15',
    ])
  })

  test('combinators: a checklist without fields reports nested blocks; a comment in a task is an error', () => {
    const s = doc({ title: text(), body: checklist({ id: token(), title: text() }) })
    assert.deepEqual(read('# T\n\n- [ ] `T-01` A\n  - nested\n- [ ] `T-02` B <!-- c -->\n', s).errors.map(brief), [
      'unexpected-node "body" 4:3-4:11',
      'inline-comment "body" 5:16-5:26',
    ])
  })

  test('combinators: steps: a bold word that is not a keyword stays in the step', () => {
    const s = doc({ title: text(), sections: sections({ S: steps(['Given', 'When']) }) })
    const r = read('# T\n\n## S\n\n**Given** a\n**bold** b\n', s)
    assert.deepEqual(r.errors, [])
    assert.deepEqual(r.value.S, [['Given', { md: 'a\n**bold** b', plain: 'a\nbold b' }]])
  })

  test('combinators: code() without a language', () => {
    const s = doc({ title: text(), sections: sections({ C: code() }) })
    assert.deepEqual(read('# T\n\n## C\n\n```\nx\n```\n', s).value.C, { lang: null, code: 'x' })
    assert.deepEqual(read('# T\n\n## C\n\n    x\n', s).errors.map(brief), ['indented-code "C" 5:1-5:6 fix "```\\nx\\n```"'])
    const sh = doc({ title: text(), sections: sections({ C: code({ lang: 'sh' }) }) })
    const [e] = read('# T\n\n## C\n\n~~~\nx\n~~~\n', sh).errors
    assert.equal(brief(e), 'code-lang "C" 5:1-5:4 fix "~~~sh"')
    assert.equal(e.found, '')
  })

  test('combinators: repeat: a heading that is not a section is claimed only through a pattern; max', () => {
    const loose = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }) })) }) })
    assert.deepEqual(read('# T\n\n## E\n\n## `x` Y\n', loose).errors.map(brief), ['unknown-section "" 5:1-5:9'])
    const capped = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }) }), { max: 1 }) }) })
    assert.deepEqual(read('# T\n\n## E\n\n### `a` A\n\n### `b` B\n', capped).errors.map(brief), ['item-count "E" 7:1-7:10'])
  })

  test('combinators: a comment before a section\'s fields list', () => {
    const s = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }), fields: fields({ S: token() }) })) }) })
    const r = read('# T\n\n## E\n\n### `a` A\n\n<!-- c -->\n\n- **S:** `x`\n', s)
    assert.deepEqual(r.errors, [])
    assert.deepEqual(r.value.E, [{ id: 'a', title: { md: 'A', plain: 'A' }, S: 'x' }])
  })

  test('combinators: a prose intro takes everything when the body is missing', () => {
    const s = doc({ title: text(), intro: prose().optional(), body: list(text()) })
    const r = read('# T\n\nIntro.\n', s)
    assert.deepEqual(r.errors.map(brief), ['empty-value "body" 3:7-3:7'])
    assert.deepEqual(r.value, { title: { md: 'T', plain: 'T' }, intro: { md: 'Intro.' } })
  })

  test('combinators: tokens: text before the first token; count messages', () => {
    assert.deepEqual(read('# T\n\n## Details\n\n- **Owner:** `a`\n- **Tags:** see `a`\n', details).errors.map(brief), [
      'token-extra "Details.Tags" 6:13-6:17',
    ])
    assert.deepEqual(read('# T\n\n## Details\n\n- **Owner:** `a`\n- **Tags:** `a`, ` `\n', details).errors.map(brief), [
      'empty-token "Details.Tags" 6:18-6:21',
    ])
    const s = doc({ title: text(), sections: sections({ D: fields({ A: tokens({ min: 2, max: 2 }), B: tokens({ min: 1, max: 3 }) }) }) })
    const r = read('# T\n\n## D\n\n- **A:** `a`\n- **B:** `a`, `b`, `c`, `d`\n', s)
    assert.deepEqual(r.errors.map((/** @type {any} */ e) => e.expected), ['exactly 2', '1 to 3'])
    assert.deepEqual(r.errors.map((/** @type {any} */ e) => e.message), ['1 token; expected exactly 2', '4 tokens; expected 1 to 3'])
  })

  test('combinators: repeat count messages name entries', () => {
    const s = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }) }), { min: 1 }) }) })
    assert.deepEqual(read('# T\n\n## E\n', s).errors.map((/** @type {any} */ e) => e.message), ['0 entries; expected at least 1'])
  })

  test('M-03 a value holding a suspicious character is left out of the value', () => {
    const r = read('# T\n\n## Details\n\n- **Owner:** `a\u200Bb`\n', details)
    assert.deepEqual(r.errors.map(brief), ['suspicious-char "Details.Owner" 5:16-5:17 fix ""'])
    assert.deepEqual(r.value, { title: { md: 'T', plain: 'T' }, Details: {} })
  })

  test('combinators: text() keeps a hard break as a line ending in plain', () => {
    const s = doc({ title: text(), sections: sections({ D: fields({ Note: text() }) }) })
    assert.deepEqual(read('# T\n\n## D\n\n- **Note:** one\\\n  two\n', s).value.D, { Note: { md: 'one\\\ntwo', plain: 'one\ntwo' } })
  })

  test('M-34 an unclosed fence before the sections: nothing after it is reported missing', () => {
    assert.deepEqual(read('# T\n\n```\n## Details\n', details).errors.map(brief), ['unclosed-fence "" 3:1-4:11'])
  })

  test('M-26 an indented code block among fields has no fix', () => {
    // Before the list: after it, the indented line would continue the last list item (CommonMark).
    assert.deepEqual(read('# T\n\n## Details\n\n    x\n\n- **Owner:** `a`\n', details).errors.map(brief), ['indented-code "Details" 5:1-5:6'])
  })

  test('combinators: tokens at exactly min and max are accepted', () => {
    const s = doc({ title: text(), sections: sections({ D: fields({ A: tokens({ min: 2 }), B: tokens({ max: 1 }) }) }) })
    assert.deepEqual(read('# T\n\n## D\n\n- **A:** `a`, `b`\n- **B:** `a`\n', s).errors, [])
  })

  test('combinators: a heading id must be followed by exactly one space', () => {
    const s = doc({ title: text(), sections: sections({ E: repeat(section({ heading: heading(3, { id: token(), title: text() }) })) }) })
    assert.deepEqual(read('# T\n\n## E\n\n### `a`A\n', s).errors.map(brief), ['spacing "E" 5:8-5:8 fix " "'])
  })

  test('combinators: a required prose region holding only comments is empty', () => {
    const s = doc({ title: text(), sections: sections({ P: prose() }) })
    assert.deepEqual(read('# T\n\n## P\n\n<!-- write here -->\n', s).errors.map(brief), ['empty-value "P" 3:1-3:5'])
    assert.deepEqual(read('# T\n\n## P\n\n<!-- a -->\n\nText.\n', s).value.P, { md: '<!-- a -->\n\nText.' })
  })

  test('M-34 an unclosed fence inside a section swallows the sections after it', () => {
    const s = doc({ title: text(), sections: sections({ Details: fields({ Owner: token() }), Other: prose() }) })
    assert.deepEqual(read('# T\n\n## Details\n\n- **Owner:** `a`\n\n```\n## Other\n\nText.\n', s).errors.map(brief), [
      'unclosed-fence "Details" 7:1-10:6',
    ])
  })

  test('M-03 several space-like characters at the end of a heading', () => {
    assert.deepEqual(read('# T\n\n## Details\u00A0\u00A0\u00A0\n\n- **Owner:** `a`\n', details).errors.map(brief), [
      'suspicious-char "" 3:11-3:12 fix " "',
      'suspicious-char "" 3:12-3:13 fix " "',
      'suspicious-char "" 3:13-3:14 fix " "',
    ])
  })

  test('L7 a code span across a line break reads the same with CRLF', () => {
    const lf = read('# T\n\n## Details\n\n- **Owner:** `a\nb`\n', details).value
    assert.deepEqual(lf.Details, { Owner: 'a\nb' })
    assert.deepEqual(read('# T\r\n\r\n## Details\r\n\r\n- **Owner:** `a\r\nb`\r\n', details).value, lf)
  })

  test('combinators: a pattern is compared with the whole value', () => {
    const s = doc({ title: text(), sections: sections({ D: fields({ Id: token({ pattern: /E-\d{2}/ }) }) }) })
    assert.deepEqual(read('# T\n\n## D\n\n- **Id:** `xE-01x`\n', s).errors.map(brief), ['pattern-mismatch "D.Id" 5:11-5:19'])
    assert.deepEqual(read('# T\n\n## D\n\n- **Id:** `E-01`\n', s).errors, [])
  })
}
