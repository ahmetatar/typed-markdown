// How the evaluation calls a model (IMPLEMENTATION.md, phase 7 record): Claude models through the `claude` CLI, the
// others through the GitHub Copilot CLI. Both run with no tools, no project instructions and no MCP servers, in an
// empty directory, so the reply depends only on the prompt. Each call is a new conversation: the prompt carries the
// task, the last version and the check's output (harness.js).

import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The models of a run: the name in RESULTS.md, the CLI, and the CLI's model id. */
export const MODELS = [
  { name: 'claude-opus-5-5', cli: 'claude', id: 'claude-opus-5-5' },
  { name: 'claude-sonnet-5-5', cli: 'claude', id: 'claude-sonnet-5-5' },
  { name: 'claude-haiku-5-5', cli: 'claude', id: 'claude-haiku-5-5' },
  { name: 'gpt-6.2-sol', cli: 'copilot', id: 'gpt-6.2-sol' },
  { name: 'gemini-4-neon', cli: 'copilot', id: 'gemini-4-neon' },
]

/**
 * The command line for one call. The prompt goes on stdin for `claude` and as the -p argument for `copilot`.
 * @param {'claude' | 'copilot'} cli @param {string} id @param {string} prompt
 * @returns {{ command: string, args: string[], stdin: string }}
 */
export function commandFor(cli, id, prompt) {
  if (cli === 'claude') {
    return {
      command: 'claude',
      args: [
        '-p', '--model', id, '--tools', '', '--system-prompt', 'You are a helpful assistant.', '--strict-mcp-config',
        '--setting-sources', '', '--no-session-persistence', '--output-format', 'json',
      ],
      stdin: prompt,
    }
  }
  return {
    command: 'copilot',
    args: [
      '-p', prompt, '--model', id, '--available-tools', '', '-s', '--no-custom-instructions', '--disable-builtin-mcps',
      '--no-auto-update',
    ],
    stdin: '',
  }
}

/**
 * The reply text and what the CLI reported about the call.
 * @param {'claude' | 'copilot'} cli @param {string} stdout
 * @returns {{ text: string, meta: unknown }}
 */
export function parseOutput(cli, stdout) {
  if (cli === 'claude') {
    const j = JSON.parse(stdout)
    if (j.is_error) throw new Error(`claude reported an error: ${j.result}`)
    return { text: j.result, meta: { modelUsage: Object.keys(j.modelUsage ?? {}), usage: j.usage, durationMs: j.duration_ms } }
  }
  return { text: stdout, meta: {} }
}

/**
 * A model function for harness.runTask.
 * @param {{ cli: string, id: string }} m @param {{ timeoutMs?: number }} [opts]
 * @returns {import('./harness.js').Model}
 */
export function modelFor(m, { timeoutMs = 600_000 } = {}) {
  const cli = /** @type {'claude' | 'copilot'} */ (m.cli)
  return (prompt) =>
    new Promise((resolve, reject) => {
      const cwd = mkdtempSync(join(tmpdir(), 'tmd-eval-cwd-'))
      const { command, args, stdin } = commandFor(cli, m.id, prompt)
      const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] })
      let out = ''
      let err = ''
      const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
      child.stdout.on('data', (d) => (out += d))
      child.stderr.on('data', (d) => (err += d))
      child.on('error', reject)
      child.on('close', (code) => {
        clearTimeout(timer)
        rmSync(cwd, { recursive: true, force: true })
        if (code !== 0) return reject(new Error(`${command} exited ${code}: ${err.slice(0, 500)}`))
        try {
          resolve(parseOutput(cli, out))
        } catch (e) {
          reject(e)
        }
      })
      child.stdin.end(stdin)
    })
}
