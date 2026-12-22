/**
 * Local smoke test for the server manager's Host half. Run with the DSH
 * Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/smoke.mjs
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
  buildSshArgs,
  explainFailure,
  parseSystemReport,
  runRemoteCommand,
  spawnRemoteShell,
  transportInfo,
} from '../lib/ssh.js'
import { normalizeServer, readServers } from '../lib/servers.js'
import * as hostPlugin from '../index.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

// ---------------------------------------------------------------- host entry
check('host half exports apply and name', () => {
  assert.equal(typeof hostPlugin.apply, 'function')
  assert.equal(hostPlugin.name, 'dsh-server-manager')
})

// -------------------------------------------------------------- args builder
const keyServer = { id: 'a', name: 'a', host: 'example.com', port: 2202, user: 'root', auth: 'key', keyPath: '/home/u/.ssh/id' }
const passwordServer = { ...keyServer, auth: 'password' }

check('key auth args use -i, IdentitiesOnly and BatchMode', () => {
  const args = buildSshArgs(keyServer, 'uptime')
  assert.deepEqual(args.slice(-2), ['root@example.com', 'uptime'])
  assert.ok(args.includes('-i') && args.includes('/home/u/.ssh/id'))
  assert.ok(args.join(' ').includes('-o IdentitiesOnly=yes'))
  assert.ok(args.join(' ').includes('-o BatchMode=yes'))
  assert.ok(args.join(' ').includes('-p 2202'))
  assert.ok(!args.includes('sudo'))
})

check('password args disable pubkey and batch mode', () => {
  const joined = buildSshArgs(passwordServer, 'uptime', { passwordAuth: true }).join(' ')
  assert.ok(joined.includes('-o BatchMode=no'))
  assert.ok(joined.includes('-o PubkeyAuthentication=no'))
  assert.ok(joined.includes('PreferredAuthentications=password,keyboard-interactive'))
  assert.ok(!joined.includes('IdentitiesOnly'))
})

check('command stays a single argv element (no local shell)', () => {
  const args = buildSshArgs(keyServer, 'echo hi; rm -rf /tmp/x')
  assert.equal(args.at(-1), 'echo hi; rm -rf /tmp/x')
  const quoted = buildSshArgs(keyServer, `echo "it's"`)
  assert.equal(quoted.at(-1), `echo "it's"`)
})

// ------------------------------------------------------------------- parsing
const SAMPLE = `###hostname
web-01
###uname
Linux 6.8.0-45-generic x86_64
###os
PRETTY_NAME="Ubuntu 24.04.1 LTS"
###uptime
184560.42 721334.11
 20:55:00 up 2 days,  3:16,  2 users,  load average: 0.42, 0.31, 0.25
###loadavg
0.42 0.31 0.25 1/312 88421
###nproc
8
###meminfo
MemTotal:       16283916 kB
MemFree:          812344 kB
MemAvailable:    6102336 kB
Buffers:          123456 kB
Cached:          4321984 kB
###mem
              total        used        free      shared  buff/cache   available
Mem:    16283916     9876543     812344      123456     5595029     6102336
###disk
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/nvme0n1p2   102687672  41234567  56190456      43% /
/dev/nvme0n1p1      523248     12640    510608       3% /boot/efi
###users
2
###date
2026-12-08T12:55:00Z
###cpustat
cpu  123456 200 34567 987654 4321 0 1234 0 0 0
###cpustat2
cpu  123756 200 34587 988154 4321 0 1234 0 0 0
###end
`

check('probe report parses every section', () => {
  const metrics = parseSystemReport(SAMPLE)
  assert.equal(metrics.hostname, 'web-01')
  assert.equal(metrics.kernel, 'Linux 6.8.0-45-generic x86_64')
  assert.equal(metrics.os, 'Ubuntu 24.04.1 LTS')
  assert.equal(metrics.uptimeSeconds, 184560)
  assert.ok(metrics.uptimeText.includes('load average'))
  assert.deepEqual(metrics.loadAverage, [0.42, 0.31, 0.25])
  assert.equal(metrics.cpuCount, 8)
  assert.equal(metrics.memory.totalBytes, 16283916 * 1024)
  // 16283916 kB total with 6102336 kB available → about 62.5% used.
  assert.ok(metrics.memory.usedPercent > 60 && metrics.memory.usedPercent < 65, `usedPercent=${metrics.memory.usedPercent}`)
  assert.equal(metrics.disks.length, 2)
  assert.equal(metrics.disks[0].mount, '/')
  assert.equal(metrics.disks[0].usedPercent, 43)
  assert.equal(metrics.loggedInUsers, 2)
  assert.equal(metrics.remoteTime, '2026-12-08T12:55:00Z')
  assert.ok(typeof metrics.cpuUsagePercent === 'number' && metrics.cpuUsagePercent >= 0 && metrics.cpuUsagePercent <= 100)
})

check('missing sections are omitted instead of guessed', () => {
  const metrics = parseSystemReport('###hostname\nonly-this\n###end')
  assert.equal(metrics.hostname, 'only-this')
  assert.equal(metrics.os, null)
  assert.equal(metrics.memory, undefined)
  assert.equal(metrics.disks, undefined)
})

// ----------------------------------------------------------- server entries
check('server entry validation', () => {
  const entry = normalizeServer({ name: 'web', host: '10.0.0.5', user: 'deploy', auth: 'password' })
  assert.equal(entry.port, 22)
  assert.equal(entry.auth, 'password')
  assert.ok(!('keyPath' in entry))
  assert.throws(() => normalizeServer({ name: '', host: 'x', user: 'u' }), /display name/)
  assert.throws(() => normalizeServer({ name: 'a', host: 'x', user: 'u', port: 0 }), /port/)
  assert.throws(() => normalizeServer({ name: 'a', host: 'x', user: 'u', auth: 'key' }), /private key path/)
  assert.throws(() => normalizeServer({ name: 'a', host: 'has space', user: 'u' }), /whitespace/)
})

check('stored config list drops unusable rows', () => {
  const servers = readServers({ servers: [
    { id: 'ok', name: 'good', host: 'h', user: 'u', auth: 'agent' },
    { id: 'bad', name: '', host: 'h', user: 'u' },
    { name: 'no id', host: 'h2', user: 'u', auth: 'agent' },
  ] })
  assert.equal(servers.length, 2)
  assert.equal(servers[0].id, 'ok')
  assert.equal(servers[1].id, 'srv-2')
})

// ------------------------------------------------------------- transport run
check('transport detects this machine', () => {
  const info = transportInfo()
  assert.equal(info.ssh, true)
  assert.equal(typeof info.passwordSupport, 'boolean')
})

const liveResults = []
async function live() {
  // A discard port that nothing listens on: ssh must fail fast and report it.
  const refused = await runRemoteCommand({ ...keyServer, host: '127.0.0.1', port: 9, keyPath: '/nonexistent/key' }, undefined, 'true', { timeoutMs: 12000 })
  liveResults.push(`ssh exit=${refused.code} transport=${refused.transport} stderr=${String(refused.stderr).trim().split(/\r?\n/).slice(-1)[0]}`)
  if (typeof refused.spawnError === 'string' && /EPERM|EACCES/.test(refused.spawnError)) {
    // A confined sandbox blocks spawning the ssh client; the explanation path is
    // covered by the pure checks above and by runs outside the sandbox.
    liveResults.push('ssh spawn is blocked by the current sandbox; skipped the live transport probe')
  } else {
    const failure = explainFailure({ ...keyServer, host: '127.0.0.1', port: 9 }, refused)
    liveResults.push(`explained code=${failure.code} message=${failure.message}`)
    assert.ok(['ssh-refused', 'ssh-failed', 'ssh-timeout', 'ssh-auth'].includes(failure.code))
  }

  // Password auth without a helper and without a password must fail loudly.
  const noPassword = await runRemoteCommand({ ...passwordServer, host: '127.0.0.1', port: 9 }, undefined, 'true', { timeoutMs: 5000 })
    .then(() => 'unexpected success')
    .catch((error) => `rejected: ${error.code}`)
  liveResults.push(`password without secret → ${noPassword}`)

  // Interactive shell plumbing, driven through a fake process: the session must
  // force a remote PTY, size it, forward keystrokes to stdin, and report split
  // UTF-8 output as well as the exit code.
  const events = []
  const writes = []
  let fakeChild = null
  let spawnOptions = null
  let spawnArgs = null
  const fakeSpawn = (command, args, options) => {
    const child = new EventEmitter()
    child.stdin = {
      write(data) {
        writes.push(data)
        return true
      },
      end() {},
    }
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.kill = () => true
    fakeChild = child
    spawnArgs = args
    spawnOptions = options
    return child
  }
  const shell = await spawnRemoteShell(
    { ...keyServer, host: 'example.com' },
    undefined,
    {
      cols: 120,
      rows: 40,
      spawnProcess: fakeSpawn,
      onData: (text) => events.push(`data:${text}`),
      onExit: (exit) => events.push(`exit:${exit.code}`),
    },
  )
  assert.ok(spawnArgs.includes('-tt'), 'an interactive shell forces a remote PTY')
  assert.ok(
    spawnArgs.some((argument) => typeof argument === 'string' && argument.includes('stty rows 40 cols 120')),
    `the PTY is sized from the panel: ${spawnArgs.at(-1)}`,
  )
  assert.equal(spawnOptions.env.TERM, 'xterm-256color')

  shell.write('ls\n')
  shell.write('\x03')
  assert.deepEqual(writes, ['ls\n', '\x03'], 'keystrokes reach the ssh stdin')

  // A multi-byte character split across two reads must be joined, not mangled.
  const bytes = Buffer.from('中文', 'utf8')
  fakeChild.stdout.emit('data', bytes.subarray(0, 4))
  fakeChild.stdout.emit('data', bytes.subarray(4))
  fakeChild.emit('close', 0)
  assert.deepEqual(events, ['data:中', 'data:文', 'exit:0'], `output and exit reach the session: ${JSON.stringify(events)}`)
  liveResults.push(`shell plan=[${spawnArgs.at(-1)}] writes=${writes.length} events=${events.join(',')}`)
}

await live()
console.log([...results, ...liveResults.map((line) => `info ${line}`)].join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log(`\nall ${results.length} checks passed`)
}
