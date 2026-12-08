// Fixture schema: block-level combinators (checklist, table, fenced code, token list).
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, sections, checklist, table, code, list, fields, token, tokens, text }) =>
  doc({
    title: text(),
    sections: sections({
      Tasks: checklist({ id: token(), title: text() }, { fields: fields({ Refs: tokens() }).optional() }).optional(),
      Table: table({ Name: token(), Value: text() }).optional(),
      Code: code({ lang: 'sh' }).optional(),
      Items: list(token()).optional(),
    }),
  })
