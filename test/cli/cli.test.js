// CLI suite against the real executable: spawns src/bin.js, so exit codes and streams are the process's own.
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import * as api from '../../src/index.js'
import { cliSuite } from '../cases/cli.cases.js'
import { ROOT } from '../cases/fixtures.cases.js'

const bin = join(ROOT, 'src', 'bin.js')

cliSuite(
  async (args, cwd, input = '') => {
    const r = spawnSync(process.execPath, [bin, ...args], { cwd, input, encoding: 'utf8' })
    return { code: /** @type {number} */ (r.status), out: r.stdout, err: r.stderr }
  },
  api,
  (name, fn) => test(`bin ${name}`, fn),
)
