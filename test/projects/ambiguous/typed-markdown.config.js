// Project fixture: a file matched by two kinds (ambiguous-match).
/** @param {typeof import('../../../src/schema/index.js')} c */
export default ({ doc, text }) => ({
  kinds: {
    note: { match: 'docs/*.md', schema: doc({ title: text() }) },
    adr: { match: ['docs/adr-*.md', 'decisions/**'], schema: doc({ title: text() }) },
  },
})
