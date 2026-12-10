// Example schema: a request for comments, one proposal per file, with its status, a rollout plan and the questions
// still open.
/** @param {typeof import('typed-markdown')} c */
export default ({ doc, sections, fields, oneOf, token, tokens, paths, text, prose, list, table, checklist }) =>
  doc({
    title: text({ example: 'Retry failed webhooks' }),
    sections: sections({
      Summary: prose({ example: 'One paragraph: what changes, for whom.' }),
      Details: fields({
        Status: oneOf(['draft', 'review', 'accepted', 'rejected', 'withdrawn']),
        Authors: tokens({ min: 1, example: ['ana'] }),
        Created: token({ pattern: /^\d{4}-\d{2}-\d{2}$/, example: '2026-12-01' }),
        Related: paths({ exists: true, relativeTo: 'file', example: ['../adr/0002-store-orders-in-postgresql.md'] }).optional(),
      }),
      Motivation: prose({ example: 'The problem today, and who has it.' }),
      Design: prose({ example: 'How it works: data, interfaces, failure cases.' }),
      Alternatives: list(text({ example: 'Another way, and why it was not chosen.' }), { min: 1 }),
      Rollout: table({
        Stage: text({ example: 'Staging' }),
        Date: token({ pattern: /^\d{4}-\d{2}-\d{2}$/, example: '2026-12-15' }),
        Owner: token({ example: 'ana' }),
      }),
      'Open questions': checklist({ id: token({ pattern: /^Q\d+$/, example: 'Q1' }), question: text({ example: 'A question the review must answer.' }) }).optional(),
    }),
  })
