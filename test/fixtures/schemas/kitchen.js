// Fixture schema for the generator (IMPLEMENTATION.md 7.3): the combinators and options no other fixture schema
// uses (ref, refs, command, path, list of inline, a table with an optional column, code without a language, a repeat with
// a text heading and a max).
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, section, heading, repeat, fields, list, table, code, token, tokens, oneOf, command, path, paths, ref, refs, text, inline, prose }) =>
  doc({
    title: text(),
    intro: text().optional(),
    sections: sections({
      Links: fields({
        Spec: ref('spec', { example: 'AC-01' }),
        Run: command({ example: 'npm test' }),
        Files: paths({ min: 1, max: 3, example: ['src/a.js'] }),
        Ids: tokens({ pattern: /^[A-Z]-\d$/, min: 1, max: 2, example: ['A-1'] }),
        Note: text().none().optional(),
        Home: path().optional(),
        Covers: refs('spec', { field: 'Acceptance criteria', scope: 'directory', max: 2 }).optional(),
      }),
      Items: list(inline({ id: token({ pattern: /^I\d$/, example: 'I1' }), note: text().optional() }), { min: 1, max: 4 }).optional(),
      Grid: table({ Key: token(), Count: token({ pattern: /^\d+$/, example: '1' }), Comment: text().optional() }).optional(),
      Snippet: code().optional(),
      Log: repeat(
        section({
          heading: heading(3, { day: text({ pattern: /^\d{4}-\d{2}-\d{2}$/, example: '2026-01-01' }) }),
          fields: fields({ Mood: oneOf(['ok', 'meh']) }).optional(),
          body: prose().optional(),
        }),
        { max: 3 },
      ).optional(),
    }),
  })
