// Schema for samples/features/<id>/tasks.md: no `##` sections, one checklist.
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, checklist, fields, token, tokens, text }) =>
  doc({
    title: text(),
    intro: text(),
    body: checklist({ id: token({ pattern: /^T-\d{2}$/, example: 'T-01' }), title: text() }, { fields: fields({ Covers: tokens() }) }),
  })
