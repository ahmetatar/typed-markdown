// Schema for samples/features/<id>/progress.md (feature-workflow style): one `##` section per dated entry.
/** @param {import('../../cases/fixtures.cases.js').Combinators} c */
export default ({ doc, section, heading, repeat, fields, inline, text, oneOf }) =>
  doc({
    title: text(),
    intro: text(),
    body: repeat(
      section({
        heading: heading(2, { date: text({ pattern: /^\d{4}-\d{2}-\d{2}$/ }) }),
        fields: fields({
          Did: text(),
          State: inline({ status: oneOf(['in-progress', 'blocked', 'done']), note: text() }),
          Next: text(),
          'Blocked on': text().none(),
          Shortcuts: text().none(),
        }),
      }),
    ),
  })
