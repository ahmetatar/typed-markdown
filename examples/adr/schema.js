// Example schema: an architecture decision record, one decision per file, numbered in the file name
// (`docs/adr/0002-store-orders-in-postgresql.md`). A replaced decision names its successor and the reverse, by path.
/** @param {typeof import('typed-markdown')} c */
export default ({ doc, sections, fields, oneOf, token, tokens, path, paths, text, prose }) =>
  doc({
    title: text({ example: 'Store orders in PostgreSQL' }),
    sections: sections({
      Status: fields({
        Status: oneOf(['proposed', 'accepted', 'rejected', 'deprecated', 'superseded']),
        Date: token({ pattern: /^\d{4}-\d{2}-\d{2}$/, example: '2026-12-01' }),
        Deciders: tokens({ min: 1, example: ['ana', 'bo'] }),
        Supersedes: paths({ exists: true, relativeTo: 'file', example: ['0001-store-orders-in-memory.md'] }).optional(),
        'Superseded by': path({ exists: true, relativeTo: 'file', example: '0003-move-orders-to-a-service.md' }).optional(),
      }),
      Context: prose({ example: 'What forces the decision: the problem, the constraints, what is known.' }),
      Decision: prose({ example: 'What we will do, in the active voice: "We will …".' }),
      Consequences: prose({ example: 'What becomes easier and what becomes harder once the decision is in place.' }),
    }),
  })
