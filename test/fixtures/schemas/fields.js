// Fixture schema: one required section holding a fields list with every kind of field value.
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, fields, token, tokens, text, oneOf, path }) =>
  doc({
    title: text(),
    sections: sections({
      Details: fields({
        Owner: token(),
        Kind: oneOf(['alpha', 'beta']).optional(),
        Tags: tokens().optional(),
        Note: text().optional(),
        Blocker: token().none().optional(),
        Test: path().optional(),
      }),
    }),
  })
