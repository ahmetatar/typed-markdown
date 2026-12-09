// The config for this repository's own documents: the samples in samples/features/, read with the fixture schemas.
// `tmd check` from the repository root checks them, references across documents included.
import plan from './test/fixtures/schemas/plan.js'
import spec from './test/fixtures/schemas/spec.js'
import tasks from './test/fixtures/schemas/tasks.js'
import progress from './test/fixtures/schemas/progress.js'

/** @param {typeof import('./src/schema/index.js')} c */
export default (c) => ({
  kinds: {
    plan: { match: 'samples/features/PLAN.md', schema: plan(c) },
    spec: { match: 'samples/features/*/spec.md', schema: spec(c) },
    tasks: { match: 'samples/features/*/tasks.md', schema: tasks(c) },
    progress: { match: 'samples/features/*/progress.md', schema: progress(c) },
  },
})
