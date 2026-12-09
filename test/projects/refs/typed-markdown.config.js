// Project fixture: ref() and refs() across documents (dangling-ref), scope 'directory', a target with errors.
/** @param {typeof import('../../../src/schema/index.js')} c */
export default ({ doc, sections, section, heading, repeat, fields, checklist, token, ref, refs, text, prose }) => ({
  kinds: {
    plan: {
      match: 'PLAN.md',
      schema: doc({
        title: text(),
        sections: sections({
          Features: repeat(
            section({
              heading: heading(3, { id: token(), title: text() }),
              fields: fields({ Depends: refs('plan').optional() }).optional(),
              body: prose().optional(),
            }),
          ),
        }),
      }),
    },
    spec: {
      match: '*/spec.md',
      schema: doc({
        title: text(),
        sections: sections({
          'Acceptance criteria': repeat(section({ heading: heading(3, { id: token(), title: text() }), body: prose().optional() })),
        }),
      }),
    },
    tasks: {
      match: '*/tasks.md',
      schema: doc({
        title: text(),
        body: checklist(
          { id: token(), title: text() },
          { fields: fields({ Covers: refs('spec', { field: 'Acceptance criteria', scope: 'directory' }), Feature: ref('plan').optional() }) },
        ),
      }),
    },
  },
})
