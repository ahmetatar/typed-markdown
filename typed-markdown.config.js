// The config for this repository's own documents: the example schemas in examples/ with their documents.
// `tmd check` from the repository root checks them, references across documents included.
import plan from './examples/features/schemas/plan.js'
import spec from './examples/features/schemas/spec.js'
import tasks from './examples/features/schemas/tasks.js'
import progress from './examples/features/schemas/progress.js'
import adr from './examples/adr/schema.js'
import rfc from './examples/rfc/schema.js'
import runbook from './examples/runbook/schema.js'

/** @param {typeof import('typed-markdown')} c */
export default (c) => ({
  kinds: {
    plan: { match: 'examples/features/PLAN.md', schema: plan(c) },
    spec: { match: 'examples/features/*/spec.md', schema: spec(c) },
    tasks: { match: 'examples/features/*/tasks.md', schema: tasks(c) },
    progress: { match: 'examples/features/*/progress.md', schema: progress(c) },
    adr: { match: 'examples/adr/*.md', schema: adr(c) },
    rfc: { match: 'examples/rfc/*.md', schema: rfc(c) },
    runbook: { match: 'examples/runbook/*.md', schema: runbook(c) },
  },
})
