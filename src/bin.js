#!/usr/bin/env node
// The tmd executable: runs the CLI on this process's arguments and sets its exit code.
import { run } from './cli.js'
import { colorDepth } from './style.js'

process.exitCode = await run(process.argv.slice(2), {
  cwd: process.cwd(),
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
  color: {
    out: colorDepth(process.env, Boolean(process.stdout.isTTY)),
    err: colorDepth(process.env, Boolean(process.stderr.isTTY)),
    columns: process.stdout.columns ?? process.stderr.columns,
  },
  input: async () => {
    let text = ''
    process.stdin.setEncoding('utf8')
    for await (const chunk of process.stdin) text += chunk
    return text
  },
})
