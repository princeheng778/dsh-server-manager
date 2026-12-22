/**
 * Run every smoke suite and exit non-zero when one fails.
 * Usage: node tests/run.mjs   (or: npm test)
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const suites = [
  'smoke.mjs',
  'terminal-smoke.mjs',
  'inspect-smoke.mjs',
  'ai-smoke.mjs',
  'actions-smoke.mjs',
  'chat-smoke.mjs',
  'route-smoke.mjs',
  'tools-smoke.mjs',
  'client-smoke.mjs',
]

let failed = 0
for (const suite of suites) {
  process.stdout.write(`\n=== ${suite} ===\n`)
  const result = spawnSync(process.execPath, [join(here, suite)], { stdio: 'inherit' })
  if (result.status !== 0 || result.signal !== null) {
    failed += 1
    process.stderr.write(`FAILED: ${suite} (status ${String(result.status)}, signal ${String(result.signal)})\n`)
  }
}

if (failed > 0) {
  process.stderr.write(`\n${failed} of ${suites.length} suites failed\n`)
  process.exitCode = 1
} else {
  process.stdout.write(`\nall ${suites.length} suites passed\n`)
}
