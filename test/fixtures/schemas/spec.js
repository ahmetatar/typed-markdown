// Schema for samples/features/<id>/spec.md (feature-workflow style).
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, section, heading, repeat, fields, list, token, text, oneOf, command, paths, steps, prose }) =>
  doc({
    title: text(),
    sections: sections({
      Goal: prose(),
      Scope: fields({ In: text(), Out: text() }),
      Contracts: list(text()),
      'Edge cases and errors': list(text()),
      'Stop and ask': list(text()),
      'Acceptance criteria': repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^AC-\d{2}$/ }), title: text() }),
          fields: fields({
            Type: oneOf(['e2e', 'integration', 'unit', 'manual']),
            Run: command().optional(),
            Tests: paths().optional(),
          }),
          body: steps(['Given', 'When', 'Then', 'And']),
        }),
        { min: 1 },
      ),
    }),
  })
