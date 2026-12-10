// Example schema: an operations runbook, one alert per file: what fires, the steps to run in order, how to undo
// them, and who to call.
/** @param {typeof import('typed-markdown')} c */
export default ({ doc, sections, section, heading, repeat, fields, oneOf, token, command, text, prose, list, table, code }) =>
  doc({
    title: text({ example: 'Orders API returns 5xx' }),
    intro: text({ example: 'When this runbook applies, in one paragraph.' }),
    sections: sections({
      Details: fields({
        Service: token({ example: 'orders-api' }),
        Owner: token({ example: 'team-orders' }),
        Severity: oneOf(['sev1', 'sev2', 'sev3']),
        Alert: token({ example: 'OrdersApi5xxRate' }).optional(),
      }),
      Symptoms: list(text({ example: 'What the on-call engineer sees.' }), { min: 1 }),
      Steps: repeat(
        section({
          heading: heading(3, { id: token({ pattern: /^S\d+$/, example: 'S1' }), title: text({ example: 'Check the health endpoint' }) }),
          fields: fields({
            Run: command({ example: 'curl -fsS https://orders.internal/health' }),
            Expect: text({ example: 'What the command prints when all is well.' }),
          }),
          body: prose({ example: 'What to do when the output differs.' }).optional(),
        }),
        { min: 1 },
      ),
      Rollback: code({ lang: 'sh', example: 'kubectl rollout undo deployment/orders-api' }),
      Escalation: table({ Contact: token({ example: 'team-orders' }), When: text({ example: 'The steps did not help within 30 minutes.' }) }),
    }),
  })
