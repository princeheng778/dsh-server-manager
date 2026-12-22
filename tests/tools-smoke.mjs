/**
 * Server-ops agent tool smoke test: pure ops helpers, the four tool
 * definitions, and the approval gate, all without a live DSH Host or SSH.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/tools-smoke.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  clampTimeout,
  buildUploadCommand,
  findAppRef,
  isDestructiveAction,
  listServerSummaries,
  normalizeUploadTarget,
  OPS_LIMITS,
  OpsError,
  resolveServerRef,
  shapeCommandResult,
  summarizeReport,
  truncateText,
  wrapBase64,
} from '../lib/ops.js'
import { apply } from '../tools.js'
import { runProcess } from '../lib/ssh.js'

const results = []
async function check(name, fn) {
  try {
    await fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? `${error.code ?? ''} ${error.message}` : String(error)}`)
  }
}

const servers = [
  { id: 'srv-1', name: 'web-1', host: '192.0.2.10', port: 2222, user: 'deploy', auth: 'key', keyPath: 'C:\\Users\\you\\.ssh\\id_ed25519' },
  { id: 'srv-2', name: 'web-01', host: '10.0.0.5', port: 22, user: 'deploy', auth: 'password' },
  { id: 'srv-3', name: 'Web-01', host: '10.0.0.6', port: 22, user: 'deploy', auth: 'agent' },
]

const report = {
  serverId: 'srv-1',
  finishedAt: 1000,
  durationMs: 12,
  status: 'warn',
  counts: { ok: 3, info: 1, warn: 2, critical: 0 },
  checks: [
    { code: 'host.ok', category: 'system', severity: 'ok', params: {} },
    { code: 'host.note', category: 'system', severity: 'info', params: {} },
    { code: 'disk.full', category: 'storage', severity: 'critical', params: { mount: '/data', percent: 96 }, detail: '96% used' },
    { code: 'app.memory-high', category: 'application', severity: 'warn', params: { name: 'nginx', percent: 35 } },
  ],
  apps: [
    {
      id: 'systemd:nginx.service',
      name: 'nginx',
      source: 'systemd',
      kind: 'user',
      kindReason: 'installed-package',
      version: '1.24.0',
      state: 'running',
      status: 'running',
      packageName: 'nginx',
      ports: [80, 443],
      availableActions: ['stop', 'restart', 'reload', 'upgrade'],
    },
    {
      id: 'docker:web',
      name: 'web',
      source: 'docker',
      kind: 'user',
      kindReason: 'container',
      version: null,
      state: 'running',
      status: 'Up 3 days',
      availableActions: ['start', 'stop', 'restart', 'upgrade'],
    },
  ],
  ports: [{ port: 22, exposed: true }],
  firewall: { state: 'active', engines: ['ufw'] },
}

await check('truncateText keeps a budgeted prefix and never splits a code point', () => {
  assert.deepEqual(truncateText('hello', 10), { text: 'hello', truncated: false, bytes: 5 })
  const wide = '中'.repeat(10) // 30 bytes
  const cut = truncateText(wide, 7)
  assert.equal(cut.truncated, true)
  assert.equal(cut.bytes, 30)
  assert.ok(cut.text.startsWith('中中\n[truncated: kept 6 of 30 bytes]'), `got: ${JSON.stringify(cut.text)}`)
  assert.equal(truncateText(undefined, 10).text, '')
})

await check('resolveServerRef matches ids, unique names, and reports ambiguity', () => {
  assert.equal(resolveServerRef(servers, 'srv-2').id, 'srv-2')
  assert.equal(resolveServerRef(servers, 'web-1').id, 'srv-1')
  assert.throws(() => resolveServerRef(servers, 'web-01'), (error) => error instanceof OpsError && error.code === 'SERVER_AMBIGUOUS')
  assert.throws(() => resolveServerRef(servers, 'nope'), (error) => error instanceof OpsError && error.code === 'SERVER_NOT_FOUND' && /web-1/.test(error.message))
  assert.throws(() => resolveServerRef(servers, '  '), (error) => error.code === 'SERVER_NOT_FOUND')
})

await check('findAppRef matches app ids and names and lists candidates when missing', () => {
  assert.equal(findAppRef(report, 'nginx').id, 'systemd:nginx.service')
  assert.equal(findAppRef(report, 'docker:web').name, 'web')
  assert.throws(() => findAppRef(report, 'ghost'), (error) => error instanceof OpsError && error.code === 'APP_NOT_FOUND' && /nginx/.test(error.message))
  assert.throws(() => findAppRef(report, ''), (error) => error.code === 'APP_NOT_FOUND')
})

await check('summarizeReport keeps problems, application facts, ports, and firewall', () => {
  const summary = summarizeReport(report)
  assert.equal(summary.findings.length, 2, 'ok and info checks are not findings')
  assert.deepEqual(summary.findings.map((finding) => finding.code), ['disk.full', 'app.memory-high'])
  assert.equal(summary.findings[0].detail, '96% used')
  assert.equal(summary.apps.length, 2)
  assert.deepEqual(summary.apps[0].availableActions, ['stop', 'restart', 'reload', 'upgrade'])
  assert.equal(summary.apps[1].version, null)
  assert.equal(summary.ports.length, 1)
  assert.equal(summary.firewall.state, 'active')
  assert.deepEqual(summary.counts, report.counts)
})

await check('shapeCommandResult keeps output, counts bytes, and flags timeouts', () => {
  const shaped = shapeCommandResult({ code: 1, stdout: 'x'.repeat(9000), stderr: 'oops', timedOut: false }, 25)
  assert.equal(shaped.exitCode, 1)
  assert.equal(shaped.durationMs, 25)
  assert.equal(shaped.truncated, true)
  assert.equal(shaped.stdoutBytes, 9000)
  assert.equal(shaped.stderr, 'oops')
  assert.equal(shaped.timedOut, false)
  const timed = shapeCommandResult({ code: null, stdout: '', stderr: 'timeout', timedOut: true }, 60000)
  assert.equal(timed.exitCode, null)
  assert.equal(timed.timedOut, true)
})

await check('listServerSummaries omits credentials and reports connection state', () => {
  const status = new Map([['srv-2', { status: 'online', checkedAt: 1234 }]])
  const rows = listServerSummaries(servers, status)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].connected, 'unknown')
  assert.equal(rows[0].lastCheckedAt, null)
  assert.equal(rows[1].connected, 'online')
  assert.equal(rows[1].lastCheckedAt, 1234)
  for (const row of rows) {
    assert.ok(!('keyPath' in row), 'no private key path leaks')
    assert.ok(!('password' in row), 'no password leaks')
  }
})

await check('action helpers and timeout clamp match the documented range', () => {
  assert.equal(isDestructiveAction('stop'), true)
  assert.equal(isDestructiveAction('upgrade'), true)
  assert.equal(isDestructiveAction('start'), false)
  assert.equal(isDestructiveAction('bogus'), false)
  assert.equal(clampTimeout(undefined), 60)
  assert.equal(clampTimeout(5), 5)
  assert.equal(clampTimeout(0), 1)
  assert.equal(clampTimeout(99999), 600)
  assert.equal(clampTimeout(NaN), 60)
})

/** Build a fake plugin context that captures tool definitions and calls. */
function buildHarness(overrides = {}) {
  const registered = []
  const calls = []
  const confirmations = []
  const services = {
    tools: {
      register(definition) {
        registered.push(definition)
        return () => {}
      },
    },
    permissionPresets: { current: () => overrides.preset ?? 'custom' },
    serverOps: {
      async listServers() {
        calls.push(['listServers'])
        return listServerSummaries(servers, new Map())
      },
      async inspectServer(server, options) {
        calls.push(['inspectServer', server, options])
        return summarizeReport(report)
      },
      async runAppAction(server, app, action, options) {
        calls.push(['runAppAction', server, app, action, options])
        return { inspection: { refreshed: true, apps: 9 }, appId: 'systemd:nginx.service', appName: 'nginx', action, command: 'sudo -n systemctl stop nginx.service', ...shapeCommandResult({ code: 0, stdout: 'ok', stderr: '' }, 30) }
      },
      async runCommand(server, command, options) {
        calls.push(['runCommand', server, command, options])
        return { inspection: { refreshed: true, apps: 9 }, command, ...shapeCommandResult({ code: 0, stdout: 'deployed', stderr: '' }, 40) }
      },
      async uploadFile(server, path, content, options) {
        calls.push(['uploadFile', server, path, content, options])
        return { path, bytes: content.length, sha256: 'abc', verified: true, ...shapeCommandResult({ code: 0, stdout: 'abc  path', stderr: '' }, 12) }
      },
      async consumeConfirmation(token, expected) {
        confirmations.push([token, expected])
        if (overrides.consumeError !== undefined) throw overrides.consumeError
        return { serverId: 'srv-1', kind: expected.command === undefined ? 'app' : 'exec' }
      },
    },
    ...overrides.services,
  }
  const ctx = {
    get: (key) => services[key],
    effect: (fn) => {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
  }
  apply(ctx)
  return { registered, calls, confirmations, services }
}

const EXEC = { name: 'server_app_action', agent: { id: 'child-1', session: { id: 'child-session' } }, callId: 'call-1', signal: undefined }

await check('the plugin registers the five server tools with clean JSON schemas', () => {
  const { registered } = buildHarness()
  assert.deepEqual(registered.map((tool) => tool.name), ['server_list', 'server_inspect', 'server_app_action', 'server_exec', 'server_upload'])
  for (const tool of registered) {
    assert.equal(typeof tool.description, 'string')
    assert.ok(tool.description.length > 40)
    assert.equal(tool.parameters.type, 'object')
    assert.equal(tool.output.schema.type, 'string')
    assert.equal(typeof tool.execute, 'function')
    assert.equal(tool.host, 'independent')
  }
  const action = registered.find((tool) => tool.name === 'server_app_action')
  assert.deepEqual(action.parameters.properties.action.enum, ['start', 'stop', 'restart', 'reload', 'upgrade'])
  assert.deepEqual(action.parameters.required, ['server', 'app', 'action'])
  assert.equal(action.parameters.properties.confirmation.type, 'string')
  const exec = registered.find((tool) => tool.name === 'server_exec')
  assert.deepEqual(exec.parameters.required, ['server', 'command'])
  assert.equal(exec.parameters.properties.confirmation.type, 'string')
  const upload = registered.find((tool) => tool.name === 'server_upload')
  assert.deepEqual(upload.parameters.required, ['server', 'path'])
  assert.deepEqual(upload.parameters.properties.encoding.enum, ['utf8', 'base64'])
  assert.equal(upload.parameters.properties.confirmation.type, 'string')
  assert.equal(upload.parameters.properties.localPath.type, 'string')
})

await check('server_list and server_inspect are read-only and need no confirmation', async () => {
  const { registered, calls, confirmations } = buildHarness()
  const list = registered.find((tool) => tool.name === 'server_list')
  const listed = JSON.parse(await list.execute({}, EXEC))
  assert.equal(listed.servers.length, 3)
  const inspect = registered.find((tool) => tool.name === 'server_inspect')
  const inspected = JSON.parse(await inspect.execute({ server: 'web-1', refresh: true }, EXEC))
  assert.equal(inspected.status, 'warn')
  assert.deepEqual(calls.at(-1), ['inspectServer', 'web-1', { refresh: true }])
  assert.equal(confirmations.length, 0)
})

await check('start runs directly while stop/restart/reload/upgrade require and redeem a token', async () => {
  const { registered, calls, confirmations } = buildHarness()
  const action = registered.find((tool) => tool.name === 'server_app_action')
  await action.execute({ server: 'srv-1', app: 'nginx', action: 'start' }, EXEC)
  assert.equal(confirmations.length, 0, 'start needs no confirmation')
  assert.deepEqual(calls.at(-1), ['runAppAction', 'srv-1', 'nginx', 'start', { audit: { source: 'subagent', authorization: { mode: 'direct' } } }])
  await assert.rejects(
    () => action.execute({ server: 'srv-1', app: 'nginx', action: 'stop' }, EXEC),
    (error) => error.message.startsWith('CONFIRMATION_REQUIRED') && /server_confirm/.test(error.message),
  )
  assert.equal(calls.length, 1, 'an unconfirmed stop never reaches the server')
  for (const name of ['stop', 'restart', 'reload', 'upgrade']) {
    const value = JSON.parse(await action.execute({ server: 'srv-1', app: 'nginx', action: name, confirmation: `tok-${name}` }, EXEC))
    assert.equal(value.action, name)
    assert.deepEqual(confirmations.at(-1), [`tok-${name}`, { server: 'srv-1', app: 'nginx', action: name }])
    assert.deepEqual(calls.at(-1), ['runAppAction', 'srv-1', 'nginx', name, { audit: { source: 'subagent', authorization: { mode: 'session-approval' } } }])
  }
})

await check('an invalid, expired, or mismatched token never reaches the server', async () => {
  for (const code of ['CONFIRMATION_INVALID', 'CONFIRMATION_EXPIRED', 'CONFIRMATION_MISMATCH']) {
    const { registered, calls } = buildHarness({ consumeError: new OpsError(code, 'the token is not usable') })
    const action = registered.find((tool) => tool.name === 'server_app_action')
    await assert.rejects(
      () => action.execute({ server: 'srv-1', app: 'nginx', action: 'stop', confirmation: 'tok' }, EXEC),
      (error) => error.message.startsWith(code),
    )
    assert.equal(calls.length, 0, `${code} does not call the server`)
  }
})

await check('a danger-full-access delegation runs destructive actions without a token', async () => {
  const { registered, calls, confirmations } = buildHarness({ preset: 'danger-full-access' })
  const action = registered.find((tool) => tool.name === 'server_app_action')
  await action.execute({ server: 'srv-1', app: 'nginx', action: 'stop' }, EXEC)
  assert.deepEqual(calls.at(-1), ['runAppAction', 'srv-1', 'nginx', 'stop', { audit: { source: 'subagent', authorization: { mode: 'pre-authorized' } } }])
  const exec = registered.find((tool) => tool.name === 'server_exec')
  await exec.execute({ server: 'srv-1', command: 'ls' }, EXEC)
  assert.deepEqual(calls.at(-1), ['runCommand', 'srv-1', 'ls', { audit: { source: 'subagent', authorization: { mode: 'pre-authorized' } } }])
  assert.equal(confirmations.length, 0, 'pre-authorized mode consumes no token')
})

await check('server_exec requires a token for the exact command and forwards timeout and purpose', async () => {
  const { registered, calls, confirmations } = buildHarness()
  const exec = registered.find((tool) => tool.name === 'server_exec')
  await assert.rejects(
    () => exec.execute({ server: 'srv-1', command: 'git pull && docker compose up -d' }, EXEC),
    (error) => error.message.startsWith('CONFIRMATION_REQUIRED'),
  )
  const value = JSON.parse(await exec.execute({ server: 'srv-1', command: 'git pull && docker compose up -d', timeoutSeconds: 120, purpose: 'deploy api', confirmation: 'tok-exec' }, EXEC))
  assert.equal(value.command, 'git pull && docker compose up -d')
  assert.equal(value.inspection.refreshed, true, 'the result reports the automatic inspection refresh')
  assert.equal(value.inspection.apps, 9)
  assert.deepEqual(confirmations.at(-1), ['tok-exec', { server: 'srv-1', command: 'git pull && docker compose up -d' }])
  assert.deepEqual(calls.at(-1), ['runCommand', 'srv-1', 'git pull && docker compose up -d', { timeoutSeconds: 120, audit: { source: 'subagent', authorization: { mode: 'session-approval', purpose: 'deploy api' } } }])
})

await check('server_upload requires a token for the exact upload path and forwards content and mode', async () => {
  const { registered, calls, confirmations } = buildHarness()
  const upload = registered.find((tool) => tool.name === 'server_upload')
  await assert.rejects(
    () => upload.execute({ server: 'srv-1', path: '/home/u/app/a.py', content: 'print(1)' }, EXEC),
    (error) => error.message.startsWith('CONFIRMATION_REQUIRED'),
  )
  assert.equal(calls.length, 0, 'an unconfirmed upload never reaches the server')
  const value = JSON.parse(await upload.execute({ server: 'srv-1', path: '/home/u/app/a.py', content: 'print(1)', mode: '755', purpose: 'deploy', confirmation: 'tok-up' }, EXEC))
  assert.equal(value.path, '/home/u/app/a.py')
  assert.deepEqual(confirmations.at(-1), ['tok-up', { server: 'srv-1', upload: '/home/u/app/a.py' }])
  assert.deepEqual(calls.at(-1), ['uploadFile', 'srv-1', '/home/u/app/a.py', 'print(1)', { mode: '755', audit: { source: 'subagent', authorization: { mode: 'session-approval', purpose: 'deploy' } } }])
  const pre = buildHarness({ preset: 'danger-full-access' })
  const preUpload = pre.registered.find((tool) => tool.name === 'server_upload')
  await preUpload.execute({ server: 'srv-1', path: '/home/u/app/b.py', content: 'x' }, EXEC)
  assert.deepEqual(pre.calls.at(-1), ['uploadFile', 'srv-1', '/home/u/app/b.py', 'x', { audit: { source: 'subagent', authorization: { mode: 'pre-authorized' } } }])
  assert.equal(pre.confirmations.length, 0)
  const viaLocal = JSON.parse(await upload.execute({ server: 'srv-1', path: '/home/u/app/c.py', localPath: 'C:\\work\\c.py', confirmation: 'tok-local' }, EXEC))
  assert.equal(viaLocal.path, '/home/u/app/c.py')
  assert.deepEqual(confirmations.at(-1), ['tok-local', { server: 'srv-1', upload: '/home/u/app/c.py' }])
  assert.deepEqual(calls.at(-1), ['uploadFile', 'srv-1', '/home/u/app/c.py', '', { localPath: 'C:\\work\\c.py', audit: { source: 'subagent', authorization: { mode: 'session-approval' } } }])
  await assert.rejects(() => upload.execute({ server: 'srv-1', path: '/home/u/app/d.py', confirmation: 'tok-missing-content' }, EXEC), /INVALID_ARGS/)
  await assert.rejects(() => upload.execute({ server: 'srv-1', path: '/home/u/app/d.py', content: 'x', localPath: 'C:\\work\\d.py', confirmation: 'tok-both' }, EXEC), /INVALID_ARGS/)
})

check('upload targets are validated and the upload command is built atomically', () => {
  assert.deepEqual(normalizeUploadTarget('/home/u/app/a.py', undefined), { path: '/home/u/app/a.py', mode: '644' })
  assert.equal(normalizeUploadTarget('/home/u/app/run.sh', '755').mode, '755')
  assert.throws(() => normalizeUploadTarget('relative/a', undefined), (error) => error.code === 'BAD_REQUEST')
  assert.throws(() => normalizeUploadTarget('/home/u/../etc/x', undefined), (error) => error.code === 'BAD_REQUEST')
  assert.throws(() => normalizeUploadTarget('/proc/self/mem', undefined), (error) => error.code === 'BAD_REQUEST')
  assert.throws(() => normalizeUploadTarget('/home/u/a', '999'), (error) => error.code === 'BAD_REQUEST')
  const command = buildUploadCommand('/home/u/app/a.py', '755')
  assert.match(command, /mkdir -p '\/home\/u\/app'/)
  assert.match(command, /base64 -d > '\/home\/u\/app\/a\.py\.dsh-upload\.tmp'/)
  assert.match(command, /chmod 755 '\/home\/u\/app\/a\.py\.dsh-upload\.tmp'/)
  assert.match(command, /mv -f '\/home\/u\/app\/a\.py\.dsh-upload\.tmp' '\/home\/u\/app\/a\.py'/)
  assert.match(command, /sha256sum '\/home\/u\/app\/a\.py'/)
  const wrapped = wrapBase64('A'.repeat(100))
  assert.equal(wrapped.split('\n').filter(Boolean).every((line) => line.length <= 76), true)
})

await check('invalid arguments fail before any confirmation check or server call', async () => {
  const { registered, calls, confirmations } = buildHarness()
  const action = registered.find((tool) => tool.name === 'server_app_action')
  await assert.rejects(() => action.execute({ server: 'srv-1', app: 'nginx', action: 'explode' }, EXEC), /INVALID_ARGS/)
  await assert.rejects(() => action.execute({ server: 'srv-1', app: '', action: 'start' }, EXEC), /INVALID_ARGS/)
  await assert.rejects(() => action.execute({ server: 'srv-1', app: 'nginx', action: 'stop', confirmation: 42 }, EXEC), /INVALID_ARGS/)
  const exec = registered.find((tool) => tool.name === 'server_exec')
  await assert.rejects(() => exec.execute({ server: 'srv-1', command: '' }, EXEC), /INVALID_ARGS/)
  await assert.rejects(() => exec.execute({ server: 'srv-1', command: 'ls', timeoutSeconds: 'soon' }, EXEC), /INVALID_ARGS/)
  assert.equal(calls.length, 0)
  assert.equal(confirmations.length, 0)
})

await check('the sudo hint is attached when the server reports a missing grant', async () => {
  const { registered } = buildHarness({
    preset: 'danger-full-access',
    services: {
      serverOps: {
        async runAppAction() {
          return { appId: 'a', appName: 'nginx', action: 'stop', command: 'sudo -n systemctl stop nginx.service', ...shapeCommandResult({ code: 1, stdout: '', stderr: 'sudo: a password is required' }, 10) }
        },
      },
    },
  })
  const action = registered.find((tool) => tool.name === 'server_app_action')
  const value = JSON.parse(await action.execute({ server: 'srv-1', app: 'nginx', action: 'restart' }, EXEC))
  assert.equal(value.exitCode, 1)
  assert.match(value.sudoHint, /passwordless sudo/)
})

await check('the bundle declares the server-ops preset and its dedicated delegation tool', () => {
  const read = (relative) => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.exports['./tools'], './tools.js')
  assert.deepEqual(pkg.dsh.bundle.patch, ['./cordis.patch.yml', './presets/server-ops.patch.yml', './delegation.patch.yml'])
  const preset = read('presets/server-ops.patch.yml')
  assert.match(preset, /id: preset-server-ops/)
  assert.match(preset, /id: server-ops/)
  assert.match(preset, /name: 'dsh-server-manager\/tools'/)
  assert.match(preset, /name: '@deepseek-ai\/dsh-persona'/)
  assert.ok(!preset.includes('dsh-tool-bash') && !preset.includes('dsh-tool-fs'), 'the ops preset mounts no local shell or file tools')
  assert.ok(!preset.includes('dsh-tool-ask-user'), 'subagents cannot ask the user; approval is the confirmation path')
  const delegation = read('delegation.patch.yml')
  assert.match(delegation, /provider: spawn/)
  assert.match(delegation, /toolName: server_ops/)
  assert.match(delegation, /agentPreset: server-ops/)
  const tools = read('tools.js')
  for (const name of ['server_list', 'server_inspect', 'server_app_action', 'server_exec']) {
    assert.match(tools, new RegExp(`name: '${name}'`))
  }
  const host = read('index.js')
  assert.match(host, /name: 'server_confirm'/, 'the main agent gets the confirmation tool')
  assert.match(host, /server-ops:delegation/, 'the delegation guidance is registered')
  assert.match(host, /mintConfirmation/, 'the host can mint confirmation tokens')
  assert.match(tools, /confirmation:/, 'the destructive tools take a confirmation token')
  assert.match(preset, /server_confirm/, 'the persona explains where the confirmation token comes from')
})

await check('runProcess feeds stdin input and closes the stream', async () => {
  if (typeof process.execPath !== 'string' || process.execPath.length === 0) return
  const result = await runProcess(process.execPath, ['-e', 'let s="";process.stdin.on("data",(d)=>{s+=d});process.stdin.on("end",()=>{process.stdout.write("got:"+s.trim())})'], {
    input: 'secret-value\n',
    timeoutMs: 10000,
  })
  assert.equal(result.code, 0, `child exit code (stderr: ${String(result.stderr ?? '').slice(0, 200)})`)
  assert.equal(result.stdout, 'got:secret-value', 'the child received exactly the stdin payload')
})

for (const line of results) console.log(line)
const failed = results.filter((line) => line.startsWith('FAIL')).length
console.log(failed === 0 ? `all ${results.length} checks passed` : `${failed} check(s) failed`)
process.exit(failed === 0 ? 0 : 1)
