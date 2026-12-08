// Schema for samples/features/PLAN.md (feature-workflow style).
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, section, heading, repeat, fields, token, tokens, text, prose }) =>
  doc({
    title: text(),
    sections: sections({
      Intent: prose(),
      Features: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/ }), title: text() }),
          fields: fields({ Depends: tokens().optional() }).optional(),
          body: prose(),
        }),
        { min: 1 },
      ),
    }),
  })
