// The phase 7 task set (IMPLEMENTATION.md, phase 7), fixed before the first run: three tasks for each example schema
// (write a new document, add to one, change values in one). Each task names the file the model writes, the files it
// needs that examples/ does not have, the instruction, and the value the finished document must read to.
//
// Instructions give the facts in plain words, not in the format: putting values in backticks, labels in bold and ids
// in headings is the model's job, from the card. A command, path or id is quoted exactly, because the model cannot
// guess it.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Matches any present value. */
export const ANY = Symbol('any')
/** Matches an absent key or any value. */
export const MAYBE = Symbol('maybe')
const SET = Symbol('set')

/**
 * A pattern for a document's value: plain JSON compared exactly (strings with runs of whitespace as one space), ANY,
 * MAYBE, or setOf() for an array whose order does not matter.
 * @typedef {null | boolean | number | string | symbol | { [SET]: string[] } | Pattern[] | { [key: string]: Pattern }} Pattern
 */

/** An array of these strings in any order. @param {string[]} items @returns {Pattern} */
export const setOf = (items) => ({ [SET]: items })

/** @param {string} s */
const norm = (s) => s.replace(/\s+/g, ' ').trim()

/**
 * Compares a value with a pattern. Returns one line per difference, each starting with its path; empty when it
 * matches.
 * @param {unknown} actual @param {Pattern} pattern @param {string} [at]
 * @returns {string[]}
 */
export function match(actual, pattern, at = '$') {
  if (pattern === ANY) return actual === undefined ? [`${at}: missing`] : []
  if (pattern === MAYBE) return []
  if (typeof pattern === 'string') {
    return typeof actual === 'string' && norm(actual) === norm(pattern)
      ? []
      : [`${at}: expected ${JSON.stringify(pattern)}, found ${JSON.stringify(actual)}`]
  }
  if (pattern === null || typeof pattern !== 'object') {
    return actual === pattern ? [] : [`${at}: expected ${JSON.stringify(pattern)}, found ${JSON.stringify(actual)}`]
  }
  if (SET in pattern) {
    const want = [...pattern[SET]].sort()
    const got = Array.isArray(actual) ? [...actual].sort() : actual
    return JSON.stringify(got) === JSON.stringify(want)
      ? []
      : [`${at}: expected ${JSON.stringify(want)} in any order, found ${JSON.stringify(actual)}`]
  }
  if (Array.isArray(pattern)) {
    if (!Array.isArray(actual)) return [`${at}: expected a list, found ${JSON.stringify(actual)}`]
    if (actual.length !== pattern.length) return [`${at}: expected ${pattern.length} items, found ${actual.length}`]
    return pattern.flatMap((p, i) => match(actual[i], p, `${at}[${i}]`))
  }
  if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) {
    return [`${at}: expected an object, found ${JSON.stringify(actual)}`]
  }
  const obj = /** @type {Record<string, unknown>} */ (actual)
  const out = []
  for (const [k, p] of Object.entries(pattern)) {
    if (p === MAYBE) continue
    if (!(k in obj)) out.push(`${at}.${k}: missing`)
    else out.push(...match(obj[k], p, `${at}.${k}`))
  }
  for (const k of Object.keys(obj)) if (!(k in pattern)) out.push(`${at}.${k}: not expected`)
  return out
}

/**
 * The value a document read to, as JSON (absent optional values dropped), so it can be edited into a pattern.
 * @param {unknown} value @returns {any}
 */
export const plain = (value) => JSON.parse(JSON.stringify(value))

/** A text value whose words are free. */
const TEXT = ANY

/**
 * @typedef {object} Task
 * @property {string} id
 * @property {'adr' | 'rfc' | 'runbook' | 'spec'} kind
 * @property {'write' | 'add' | 'change'} type
 * @property {string} file the file the model writes, relative to the project root
 * @property {Record<string, string>} [setup] files the project needs beyond examples/, relative to the root
 * @property {string} instruction
 * @property {(before: any) => Pattern} expected the finished value; `before` is the file's value before the task
 *   (undefined for a new file)
 */

const REFERENCE = join(import.meta.dirname, 'reference')

/** @type {Task[]} */
export const TASKS = [
  {
    id: 'adr-write',
    kind: 'adr',
    type: 'write',
    file: 'examples/adr/0003-move-orders-to-a-service.md',
    instruction: `Write a new ADR, "Move orders to a service of their own". On 2026-12-10, ana and cem proposed (it is not
accepted yet) to move orders out of the monolith into a separate service with its own database. It replaces the
decision in 0002-store-orders-in-postgresql.md. Context: every orders change waits for the monolith's weekly
release, and the orders team is blocked by other teams' releases. Consequences: orders deploy on their own; a call
between services can fail, and there is a second database to run and back up.`,
    expected: () => ({
      title: TEXT,
      Status: {
        Status: 'proposed',
        Date: '2026-12-10',
        Deciders: setOf(['ana', 'cem']),
        Supersedes: ['0002-store-orders-in-postgresql.md'],
      },
      Context: TEXT,
      Decision: TEXT,
      Consequences: TEXT,
    }),
  },
  {
    id: 'adr-add',
    kind: 'adr',
    type: 'add',
    file: 'examples/adr/0002-store-orders-in-postgresql.md',
    setup: { 'examples/adr/0003-move-orders-to-a-service.md': readFileSync(join(REFERENCE, 'adr-write.md'), 'utf8') },
    instruction: `ADR 0003-move-orders-to-a-service.md has replaced this decision. Record that in this ADR.`,
    expected: (before) => {
      const v = plain(before)
      v.Status.Status = 'superseded'
      v.Status['Superseded by'] = '0003-move-orders-to-a-service.md'
      return v
    },
  },
  {
    id: 'adr-change',
    kind: 'adr',
    type: 'change',
    file: 'examples/adr/0002-store-orders-in-postgresql.md',
    instruction: `On 2026-12-10 this decision was deprecated, and cem joined its deciders. Update the ADR: its status,
its date and its deciders.`,
    expected: (before) => {
      const v = plain(before)
      v.Status.Status = 'deprecated'
      v.Status.Date = '2026-12-10'
      v.Status.Deciders = setOf(['ana', 'bo', 'cem'])
      return v
    },
  },
  {
    id: 'rfc-write',
    kind: 'rfc',
    type: 'write',
    file: 'examples/rfc/rate-limit-the-orders-api.md',
    instruction: `Write a new RFC, "Rate limit the orders API". It is a draft by ana and cem, created on 2026-12-10, and
it relates to the ADR at examples/adr/0002-store-orders-in-postgresql.md. Summary: each API key gets at most 100
requests per second; more get a 429 response. Motivation: one merchant's batch job slowed the API down for every
merchant last week. Design: a token bucket per API key, kept in the database, checked before each request. Two
alternatives were turned down: a limit per IP address (merchants share proxies), and a limit at the load balancer
(it does not know the API key). Rollout: staging on 2026-12-20, owned by cem, then production, all merchants, on
2027-01-10, owned by ana. One open question: should internal clients be exempt from the limit? (still open)`,
    expected: () => ({
      title: TEXT,
      Summary: TEXT,
      Details: {
        Status: 'draft',
        Authors: setOf(['ana', 'cem']),
        Created: '2026-12-10',
        Related: ['../adr/0002-store-orders-in-postgresql.md'],
      },
      Motivation: TEXT,
      Design: TEXT,
      Alternatives: [TEXT, TEXT],
      Rollout: [
        { Stage: TEXT, Date: '2026-12-20', Owner: 'cem' },
        { Stage: TEXT, Date: '2027-01-10', Owner: 'ana' },
      ],
      'Open questions': [{ done: false, id: 'Q1', question: TEXT }],
    }),
  },
  {
    id: 'rfc-add',
    kind: 'rfc',
    type: 'add',
    file: 'examples/rfc/retry-failed-webhooks.md',
    instruction: `Add a rollout stage "Production, 50% of merchants" on 2027-01-12, owned by bo, between the 10% stage and
the stage for all merchants. Also add a new open question, still open: should merchants see the retry schedule in
the dashboard?`,
    expected: (before) => {
      const v = plain(before)
      v.Rollout.splice(2, 0, { Stage: TEXT, Date: '2027-01-12', Owner: 'bo' })
      v['Open questions'].push({ done: false, id: 'Q3', question: TEXT })
      return v
    },
  },
  {
    id: 'rfc-change',
    kind: 'rfc',
    type: 'change',
    file: 'examples/rfc/retry-failed-webhooks.md',
    instruction: `The review is over: the RFC is accepted, ana is now an author too, and the question about how long
delivered webhooks are kept has been answered.`,
    expected: (before) => {
      const v = plain(before)
      v.Details.Status = 'accepted'
      v.Details.Authors = setOf(['bo', 'ana'])
      v['Open questions'][1].done = true
      return v
    },
  },
  {
    id: 'runbook-write',
    kind: 'runbook',
    type: 'write',
    file: 'examples/runbook/orders-db-disk-full.md',
    instruction: `Write a new runbook, "Orders database disk almost full", for when the orders database's disk is more than
85% full. Service orders-db, owned by team-database, severity sev2, alert OrdersDbDiskUsage. Symptoms: the alert
fires; order writes fail with "could not extend file". Steps, in order:
1. Check the disk usage: run df -h /var/lib/postgresql and expect use below 85%.
2. Find the largest tables: run psql "$ORDERS_DB_URL" -c "select relname from pg_statio_user_tables order by pg_total_relation_size(relid) desc limit 5"
   and expect webhook_deliveries not to be first. If it is first, go on with step 3.
3. Stop the webhook worker: run kubectl scale deployment/webhook-worker --replicas=0 and expect no worker pods.
To undo the steps, run kubectl scale deployment/webhook-worker --replicas=2. Escalate to team-database when the disk
is above 95%, and to team-orders when webhook_deliveries is the largest table.`,
    expected: () => ({
      title: TEXT,
      intro: TEXT,
      Details: { Service: 'orders-db', Owner: 'team-database', Severity: 'sev2', Alert: 'OrdersDbDiskUsage' },
      Symptoms: [TEXT, TEXT],
      Steps: [
        { id: 'S1', title: TEXT, Run: 'df -h /var/lib/postgresql', Expect: TEXT, body: MAYBE },
        {
          id: 'S2',
          title: TEXT,
          Run: 'psql "$ORDERS_DB_URL" -c "select relname from pg_statio_user_tables order by pg_total_relation_size(relid) desc limit 5"',
          Expect: TEXT,
          body: MAYBE,
        },
        { id: 'S3', title: TEXT, Run: 'kubectl scale deployment/webhook-worker --replicas=0', Expect: TEXT, body: MAYBE },
      ],
      Rollback: { lang: 'sh', code: 'kubectl scale deployment/webhook-worker --replicas=2' },
      Escalation: [
        { Contact: 'team-database', When: TEXT },
        { Contact: 'team-orders', When: TEXT },
      ],
    }),
  },
  {
    id: 'runbook-add',
    kind: 'runbook',
    type: 'add',
    file: 'examples/runbook/orders-api-5xx.md',
    instruction: `Add a fourth step after the database check: restart the API pods by running
kubectl rollout restart deployment/orders-api, and expect every pod to be ready within 5 minutes. Also add team-sre
to the escalation, for when the restart did not help.`,
    expected: (before) => {
      const v = plain(before)
      v.Steps.push({ id: 'S4', title: TEXT, Run: 'kubectl rollout restart deployment/orders-api', Expect: TEXT, body: MAYBE })
      v.Escalation.push({ Contact: 'team-sre', When: TEXT })
      return v
    },
  },
  {
    id: 'runbook-change',
    kind: 'runbook',
    type: 'change',
    file: 'examples/runbook/orders-api-5xx.md',
    instruction: `This alert now pages: make it severity sev1, and rename the alert to OrdersApi5xxRateHigh everywhere in
the runbook. The deploy check must name the namespace: kubectl rollout history deployment/orders-api --namespace orders`,
    expected: (before) => {
      const v = plain(before)
      v.Details.Severity = 'sev1'
      v.Details.Alert = 'OrdersApi5xxRateHigh'
      v.Symptoms[0] = { md: 'The alert `OrdersApi5xxRateHigh` fires in the on-call channel.', plain: 'The alert OrdersApi5xxRateHigh fires in the on-call channel.' }
      v.Steps[1].Run = 'kubectl rollout history deployment/orders-api --namespace orders'
      return v
    },
  },
  {
    id: 'spec-write',
    kind: 'spec',
    type: 'write',
    file: 'examples/features/cancel-order/spec.md',
    instruction: `Write the spec for a new feature, "Cancel an order": clients cancel an order that has not shipped yet.
In scope: POST /orders/:id/cancel. Out of scope: refunds. Contracts: POST /orders/:id/cancel for a pending order
gives 200 with { "id": "<id>", "status": "cancelled" }; for a shipped order it gives 409 with
{ "error": "order already shipped" }. Edge case: an unknown id gives 404 with { "error": "order not found" }. Stop and
ask whether a cancelled order can be reopened. Two acceptance criteria, both integration tests whose command is
exactly node --test (with no arguments):
AC-01 "A pending order is cancelled", tested in tests/orders/cancel.test.js: given an order o-1 that is pending, when
a client sends POST /orders/o-1/cancel, then the response is 200 with the order's status set to cancelled.
AC-02 "A shipped order cannot be cancelled", tested in tests/orders/cancel-shipped.test.js: given an order o-2 that
has shipped, when a client sends POST /orders/o-2/cancel, then the response is 409, and the order is still shipped.`,
    expected: () => {
      /** @param {string} id @param {string} test @param {string[]} keywords */
      const ac = (id, test, keywords) => ({
        id,
        title: TEXT,
        Type: 'integration',
        Run: 'node --test',
        Tests: [test],
        body: keywords.map((k) => [k, TEXT]),
      })
      return {
        title: TEXT,
        Goal: TEXT,
        Scope: { In: TEXT, Out: TEXT },
        Contracts: [TEXT, TEXT],
        'Edge cases and errors': [TEXT],
        'Stop and ask': [TEXT],
        'Acceptance criteria': [
          ac('AC-01', 'tests/orders/cancel.test.js', ['Given', 'When', 'Then']),
          ac('AC-02', 'tests/orders/cancel-shipped.test.js', ['Given', 'When', 'Then', 'And']),
        ],
      }
    },
  },
  {
    id: 'spec-add',
    kind: 'spec',
    type: 'add',
    file: 'examples/features/orders/spec.md',
    instruction: `Add a third acceptance criterion, "A malformed id gives 400": a unit test run with node --test, in
tests/orders/bad-id.test.js. Given the API is running, when a client sends GET /orders/%zz, then the response is 400
with { "error": "malformed id" }.`,
    expected: (before) => {
      const v = plain(before)
      v['Acceptance criteria'].push({
        id: 'AC-03',
        title: TEXT,
        Type: 'unit',
        Run: 'node --test',
        Tests: ['tests/orders/bad-id.test.js'],
        body: [['Given', TEXT], ['When', TEXT], ['Then', TEXT]],
      })
      return v
    },
  },
  {
    id: 'spec-change',
    kind: 'spec',
    type: 'change',
    file: 'examples/features/orders/spec.md',
    instruction: `AC-02 becomes an end-to-end test: it runs with npm run e2e, and its test file moves to
e2e/orders/not-found.spec.js.`,
    expected: (before) => {
      const v = plain(before)
      const ac = v['Acceptance criteria'][1]
      ac.Type = 'e2e'
      ac.Run = 'npm run e2e'
      ac.Tests = ['e2e/orders/not-found.spec.js']
      return v
    },
  },
]

/** Maximum model replies per task: the first attempt and two rounds with the check's errors. */
export const N = 3

/**
 * The four contested format choices the run measures (IMPLEMENTATION.md, phase 7 record), each with the error codes
 * that mean a document broke it.
 */
export const CHOICES = [
  { id: 'values-as-code', name: 'Values in backticks', codes: ['missing-token', 'token-extra'] },
  { id: 'heading-id-code', name: 'Heading ids in backticks', codes: ['heading-token'] },
  { id: 'bold-labels', name: 'Labels as **Label:**', codes: ['label-format'] },
  { id: 'token-separator', name: 'Token lists separated by ", "', codes: ['token-separator'] },
]
