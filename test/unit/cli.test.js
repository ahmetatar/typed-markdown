// CLI suite in-process: run() with collected output, so coverage sees src/cli.js.
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { run } from '../../src/cli.js'
import { cliSuite } from '../cases/cli.cases.js'

cliSuite(
  async (args, cwd, input = '') => {
    let out = ''
    let err = ''
    const code = await run(args, { cwd, out: (s) => (out += s), err: (s) => (err += s), input: async () => input })
    return { code, out, err }
  },
  api,
  test,
)
