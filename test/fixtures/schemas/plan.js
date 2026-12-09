// Schema for samples/features/PLAN.md.
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, section, heading, repeat, fields, token, refs, text, prose }) =>
  doc({
    title: text(),
    sections: sections({
      Intent: prose(),
      Features: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/, example: 'orders' }), title: text() }),
          fields: fields({ Depends: refs('plan', { example: ['orders'] }).optional() }).optional(),
          body: prose(),
        }),
        { min: 1 },
      ),
    }),
  })
