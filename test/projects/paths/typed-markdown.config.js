// Project fixture: path() and paths() with exists (missing-path), relative to the root and to the file.
/** @param {typeof import('../../../src/schema/index.js')} c */
export default ({ doc, sections, fields, path, paths, text }) => ({
  kinds: {
    page: {
      match: 'docs/**/*.md',
      schema: doc({
        title: text(),
        sections: sections({
          Links: fields({
            Home: path({ exists: true }),
            Near: path({ exists: true, relativeTo: 'file' }).optional(),
            Files: paths({ exists: true }).optional(),
            Loose: path().optional(),
          }),
        }),
      }),
    },
  },
})
