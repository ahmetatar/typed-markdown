// Fixture schema: optional intro, a free section and two kinds of repeated `###` sections.
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, section, heading, repeat, fields, token, tokens, text, oneOf, steps, prose }) =>
  doc({
    title: text(),
    intro: prose().optional(),
    sections: sections({
      Summary: prose().optional(),
      Entries: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^E-\d{2}$/, example: 'E-01' }), title: text() }),
          fields: fields({ Status: oneOf(['open', 'closed']), Links: tokens().optional() }),
          body: steps(['Given', 'When', 'Then', 'And']),
        }),
      ).optional(),
      Notes: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^N-\d{2}$/, example: 'N-01' }), title: text() }),
          fields: fields({ Links: tokens() }).optional(),
          body: prose().optional(),
        }),
      ).optional(),
    }),
  })
