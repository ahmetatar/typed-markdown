// Fixture schema: a repeated section with a cross-field check.
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, section, heading, repeat, fields, token, text, oneOf }) =>
  doc({
    title: text(),
    sections: sections({
      Entries: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^E-\d{2}$/, example: 'E-01' }), title: text() }),
          fields: fields({ Status: oneOf(['open', 'closed']), Closed: text().optional() }),
          check: (/** @type {any} */ v) => (v.Status === 'closed' && !v.Closed ? 'a closed entry says when it closed in "Closed"' : undefined),
        }),
      ),
    }),
  })
