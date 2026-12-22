/**
 * Route-level smoke test: build the Host API around a fake Context and call the
 * Fetch operations directly, including the streamed ones. This is the only way
 * to exercise the chat routes without a live DSH Host or a remote server.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/route-smoke.mjs
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi, respond, serverOpsGuidance } from '../index.js'
import { ChatStore } from '../lib/chat.js'
import { adaptAuditEntry, AuditLog, AUDIT_MAX_ENTRIES, classifyAuditCategory } from '../lib/audit.js'
import { CLASSIFICATION_VERSION } from '../lib/inspect.js'

// Keep test writes out of the real profile: every change record goes to a
// throwaway trail unless a check points the environment somewhere else.
const routeAuditFile = join(mkdtempSync(join(tmpdir(), 'dsm-audit-route-')), 'audit.jsonl')
process.env.DSH_SERVER_MANAGER_AUDIT_FILE = routeAuditFile
// Likewise keep persisted inspection records out of the real profile: some
// routes schedule a save, and tests must never overwrite the user's reports.
process.env.DSH_SERVER_MANAGER_DATA_DIR = mkdtempSync(join(tmpdir(), 'dsm-data-'))

const results = []
async function check(name, fn) {
  try {
    await fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? `${error.code ?? ''} ${error.message}` : String(error)}`)
  }
}

/** A fake model that answers with one delta and a stop. */
function fakeLlm(answer = '建议：先备份配置，再执行升级。') {
  const calls = []
  return {
    calls,
    stream(options) {
      calls.push(options)
      return (async function* generate() {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: answer }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
}

const report = {
  serverId: 's1',
  startedAt: 1,
  finishedAt: 2,
  durationMs: 1,
  status: 'warn',
  counts: { ok: 1, info: 0, warn: 1, critical: 0 },
  categories: [{ id: 'application', status: 'warn', total: 1, problems: 1, passed: 0, counts: { ok: 0, info: 0, warn: 1, critical: 0 } }],
  checks: [{ code: 'app.memory-high', category: 'application', severity: 'warn', params: { name: 'nginx', percent: 35 } }],
  facts: { hostname: 'web-01', os: 'Ubuntu 24.04.1 LTS', cpuCount: 8, uptimeSeconds: 100 },
  packageManager: 'apt-get',
  apps: [
    {
      id: 'systemd:nginx.service',
      name: 'nginx',
      source: 'systemd',
      state: 'running',
      status: 'running',
      description: 'A high performance web server',
      version: '1.24.0-2ubuntu7',
      packageName: 'nginx',
      cpuPercent: 1.5,
      memoryPercent: 3.2,
      memoryBytes: 104857600,
      availableActions: ['stop', 'restart', 'reload', 'upgrade'],
      kind: 'user',
      kindReason: 'installed-package',
      maintenance: {
        unit: 'nginx.service',
        unitPath: '/lib/systemd/system/nginx.service',
        exec: '/usr/sbin/nginx -g daemon on;',
        reload: '/usr/sbin/nginx -s reload',
        stop: '/usr/sbin/nginx -s stop',
        since: 'Mon 2026-12-08 20:55:00 CST',
        cron: [],
      },
    },
    {
      id: 'systemd:zookeeper.service',
      name: 'zookeeper',
      source: 'systemd',
      state: 'running',
      status: 'running',
      description: 'ZooKeeper coordination service',
      availableActions: ['stop', 'restart', 'upgrade'],
      kind: 'user',
      kindReason: 'admin-unit',
      maintenance: { unit: 'zookeeper.service' },
    },
  ],
  ports: [{ port: 22, exposed: true }],
  firewall: { state: 'active', engines: ['ufw'], privileged: true, rules: [] },
}

const server = { id: 's1', name: 'demo', host: '127.0.0.1', user: 'root', port: 22, auth: 'key', keyPath: '' }
const services = {}
const ctx = {
  get: (key) => services[key],
  inject: (names, callback) => callback({ get: (key) => services[key], effect: () => () => {} }),
  effect: () => () => {},
  logger: { warn() {}, error() {} },
  fiber: { entry: {} },
  loggerText: () => {},
}

function build(overrides = {}) {
  const state = {
    servers: [server],
    status: new Map(),
    reports: new Map([['s1', report]]),
    analyses: new Map([['s1', { text: '总体结论：正常。', model: 'p/ m', finishedAt: 3 }]]),
    chats: new ChatStore(),
    overrides: new Map(),
    secrets: new Map(),
    ...overrides,
  }
  return { api: createApi(ctx, state), state }
}

const fakeRequest = (body) => new Request('http://127.0.0.1/api/dsh-server-manager', {
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
})

/** Call one operation through the same wrapper the Host uses. */
async function call(api, operation, body) {
  const response = await respond(api.routes[operation], fakeRequest(body))
  const text = await response.text()
  if (/text\/event-stream/.test(response.headers.get('content-type') ?? '')) {
    return { stream: text, events: parseEvents(text) }
  }
  return JSON.parse(text)
}

function parseEvents(text) {
  const events = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('data: ')) continue
    events.push(JSON.parse(line.slice(6)))
  }
  return events
}

await check('the audit log appends JSON lines, filters, bounds itself, and skips corrupt lines', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsm-audit-unit-'))
  const file = join(dir, 'audit.jsonl')
  const log = new AuditLog(file)
  log.append({ serverId: 's1', appId: 'systemd:nginx.service', source: 'subagent', kind: 'exec', command: 'hostname', outcome: 'ran', exitCode: 0 })
  log.append({ serverId: 's2', source: 'panel-action', kind: 'app_action', command: 'x', outcome: 'ran', exitCode: 0 })
  appendFileSync(file, 'not json\n', 'utf8')
  log.append({ serverId: 's1', appId: 'systemd:nginx.service', source: 'subagent', kind: 'exec', command: 'uptime', outcome: 'ran', exitCode: 0 })
  const entries = log.list({ serverId: 's1' })
  assert.equal(entries.length, 2)
  assert.equal(entries[0].command, 'uptime', 'records are newest first')
  assert.equal(typeof entries[0].id, 'string')
  assert.equal(typeof entries[0].time, 'string')
  assert.equal(log.list({ serverId: 's1', appId: 'systemd:nginx.service', limit: 1 }).length, 1)
  assert.equal(log.list({ serverId: 's2' })[0].source, 'panel-action')
  assert.equal(log.list({ serverId: 's3' }).length, 0)
  // Bounding: after growing past twice the kept size the trail compacts.
  const big = new AuditLog(join(dir, 'big.jsonl'))
  for (let i = 0; i < AUDIT_MAX_ENTRIES * 2 + 5; i += 1) big.append({ serverId: 's1', seq: i, outcome: 'ran' })
  const newest = big.list({ serverId: 's1', limit: 200 })
  assert.equal(newest.length, 200)
  assert.equal(newest[0].seq, AUDIT_MAX_ENTRIES * 2 + 4)
  assert.ok(big.lines().length <= AUDIT_MAX_ENTRIES * 2, 'the trail stays bounded')
  // Category grouping: application, firewall, or system.
  assert.equal(classifyAuditCategory({ kind: 'app_action', appName: 'nginx', appId: 'systemd:nginx.service' }), 'application')
  assert.equal(classifyAuditCategory({ kind: 'app_lookup', appName: 'nginx' }), 'application')
  assert.equal(classifyAuditCategory({ kind: 'exec', appId: 'docker:es', appName: 'es', command: 'docker inspect es' }), 'application')
  assert.equal(classifyAuditCategory({ kind: 'app_action', appName: 'ufw', appId: 'systemd:ufw.service' }), 'firewall')
  assert.equal(classifyAuditCategory({ kind: 'exec', command: 'ufw status verbose' }), 'firewall')
  assert.equal(classifyAuditCategory({ kind: 'exec', command: 'sudo -n iptables -S' }), 'firewall')
  assert.equal(classifyAuditCategory({ kind: 'exec', command: 'sudo -n systemctl restart firewalld' }), 'firewall')
  assert.equal(classifyAuditCategory({ kind: 'exec', command: "sudo -n cat /etc/ufw/ufw.conf" }), 'firewall')
  assert.equal(classifyAuditCategory({ kind: 'exec', command: 'hostname' }), 'system')
  assert.equal(classifyAuditCategory({ kind: 'exec', command: 'sudo -n apt-get update' }), 'system')
  const catLog = new AuditLog(join(dir, 'cat.jsonl'))
  const appendedCat = catLog.append({ serverId: 's1', kind: 'exec', command: 'ufw status', outcome: 'ran' })
  assert.equal(appendedCat.category, 'firewall', 'append classifies and stores the category')
  appendFileSync(join(dir, 'cat.jsonl'), `${JSON.stringify({ serverId: 's1', kind: 'exec', command: 'hostname', outcome: 'ran' })}\n`)
  const catEntries = catLog.list({ serverId: 's1' })
  assert.equal(catEntries[0].category, 'system', 'records written before categories were grouped on read')
  assert.equal(catEntries[1].category, 'firewall')
  // Legacy adaptation: fill category and app attribution from report facts.
  const apps = [
    { id: 'docker:etf', name: 'sample-app', source: 'docker', maintenance: { composeDir: '/home/u/sample-app', composeFile: '/home/u/sample-app/docker-compose.yml' } },
    { id: 'systemd:nginx.service', name: 'nginx', source: 'systemd', maintenance: { unit: 'nginx.service', unitPath: '/lib/systemd/system/nginx.service' } },
    { id: 'systemd:ufw.service', name: 'ufw', source: 'systemd', maintenance: { unit: 'ufw.service' } },
  ]
  const legacyExec = adaptAuditEntry({ serverId: 's1', kind: 'exec', source: 'subagent', command: 'cd /home/u/sample-app && docker exec sample-app python -m tracker.cli weekly --force', outcome: 'ran', category: 'system' }, apps)
  assert.equal(legacyExec.appId, 'docker:etf')
  assert.equal(legacyExec.appName, 'sample-app')
  assert.equal(legacyExec.category, 'application')
  const legacyUpload = adaptAuditEntry({ serverId: 's1', kind: 'upload', command: "upload '/home/u/sample-app/tracker/notify.py' (10 bytes)" }, apps)
  assert.equal(legacyUpload.appId, 'docker:etf')
  assert.equal(legacyUpload.category, 'application')
  const legacyNameOnly = adaptAuditEntry({ serverId: 's1', kind: 'exec', source: 'app-chat', appName: 'nginx', command: 'x', outcome: 'ran' }, apps)
  assert.equal(legacyNameOnly.appId, 'systemd:nginx.service')
  assert.equal(legacyNameOnly.category, 'application')
  const legacyIdOnly = adaptAuditEntry({ serverId: 's1', kind: 'app_action', appId: 'systemd:nginx.service', action: 'restart', outcome: 'ran' }, apps)
  assert.equal(legacyIdOnly.appName, 'nginx')
  const legacyFirewallApp = adaptAuditEntry({ serverId: 's1', kind: 'exec', command: 'systemctl restart ufw.service', outcome: 'ran' }, apps)
  assert.equal(legacyFirewallApp.appName, 'ufw')
  assert.equal(legacyFirewallApp.category, 'firewall')
  const legacyHostname = adaptAuditEntry({ serverId: 's1', kind: 'exec', command: 'hostname', outcome: 'ran' }, apps)
  assert.equal(legacyHostname.appId, undefined)
  assert.equal(legacyHostname.category, 'system')
  // migrate rewrites only when a record changed.
  const migLog = new AuditLog(join(dir, 'legacy.jsonl'))
  migLog.append({ serverId: 's1', kind: 'exec', command: 'hostname', outcome: 'ran', category: 'system' })
  appendFileSync(join(dir, 'legacy.jsonl'), `${JSON.stringify({ serverId: 's1', kind: 'exec', command: 'cd /home/u/sample-app && make', outcome: 'ran' })}\n`)
  const migrated = migLog.migrate((entry) => (entry.serverId === 's1' ? adaptAuditEntry(entry, apps) : entry))
  assert.equal(migrated, 1)
  const migratedEntries = migLog.list({ serverId: 's1' })
  assert.equal(migratedEntries[0].appId, 'docker:etf')
  assert.equal(migratedEntries[0].category, 'application')
  rmSync(dir, { recursive: true, force: true })
})

await check('the chat history starts empty and is scoped to one application', async () => {
  const { api } = build()
  const value = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.equal(value.ok, true)
  assert.deepEqual(value.value.messages, [])
})

await check('a chat message streams an answer and stores one isolated turn', async () => {
  const llm = fakeLlm()
  services.llm = llm
  services.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
  const { api } = build()
  const value = await call(api, 'app/chat', {
    serverId: 's1',
    appId: 'systemd:nginx.service',
    message: '怎么升级 nginx？',
    locale: 'zh',
  })
  const displays = value.events.filter((event) => event.type === 'display').map((event) => event.text)
  assert.ok(displays.length > 0)
  assert.match(displays.at(-1), /先备份配置/)
  const doneEvent = value.events.at(-1)
  assert.equal(doneEvent.type, 'done')
  assert.equal(doneEvent.text, '建议：先备份配置，再执行升级。')
  assert.equal(doneEvent.action ?? null, null)
  assert.equal(llm.calls.length, 1)
  assert.match(llm.calls[0].system, /Simplified Chinese/)
  assert.match(llm.calls[0].system, /nginx\.service/)
  assert.match(llm.calls[0].system, /dsm-action/, 'the application chat gets the scoped action protocol')
  assert.match(llm.calls[0].system, /scoped to this application only/i)
  assert.ok(!llm.calls[0].system.includes('zookeeper'), 'the prompt carries one application only')
  const history = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.deepEqual(history.value.messages.map((message) => message.role), ['user', 'assistant'])
  assert.equal(history.value.pending, null)
  const other = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:zookeeper.service' })
  assert.deepEqual(other.value.messages, [], 'another application keeps its own history')
})

await check('the second turn carries the first one for that application only', async () => {
  const llm = fakeLlm('第二轮回答')
  services.llm = llm
  const { api } = build()
  await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '第一问', locale: 'zh' })
  await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '第二问', locale: 'zh' })
  assert.equal(llm.calls.length, 2)
  const messages = llm.calls[1].messages
  assert.equal(messages.length, 3, 'history plus the new message')
  assert.equal(messages[0].content[0].text, '第一问')
  assert.equal(messages[1].role, 'assistant')
  assert.equal(messages[2].content[0].text, '第二问')
  assert.match(llm.calls[1].system, /nginx/)
  // The protocol accepts a durable Message (id + source) or a bare first user
  // input; an assistant turn without them is what broke the second round.
  for (const request of [llm.calls[0], llm.calls[1]]) {
    for (const entry of request.messages) {
      assert.equal(typeof entry.id, 'string', `${entry.role} turn carries an id`)
      assert.ok(entry.id.length > 0, `${entry.role} turn has a non-empty id`)
      assert.ok(Array.isArray(entry.content) && entry.content[0].type === 'text', `${entry.role} turn has text content`)
      assert.equal(typeof entry.source, 'object', `${entry.role} turn carries a source`)
    }
  }
  assert.deepEqual(messages[0].source, { kind: 'user' })
  assert.deepEqual(messages[1].source, { kind: 'model', provider: 'deepseek-account', model: 'deepseek-flash' })
  assert.deepEqual(messages[2].source, { kind: 'user' })
  assert.notEqual(messages[0].id, messages[1].id, 'every turn has its own identity')
})

await check('a failed model call stores nothing and reports a code', async () => {
  services.llm = {
    stream() {
      return (async function* generate() {
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'rate limited' } } }
      })()
    },
  }
  const { api, state } = build()
  const value = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '问', locale: 'en' })
  const error = value.events.find((event) => event.type === 'error')
  assert.ok(error, 'an error event is sent')
  assert.equal(error.error.code, 'ai-failed')
  assert.equal(state.chats.history('s1::systemd:nginx.service').length, 0, 'nothing was stored')
})

await check('bad input and unknown applications are refused', async () => {
  const { api } = build()
  for (const [name, body, code] of [
    ['empty message', { serverId: 's1', appId: 'systemd:nginx.service', message: '   ' }, 'bad-request'],
    ['unknown app', { serverId: 's1', appId: 'systemd:nope.service', message: 'hi' }, 'unknown-app'],
    ['unknown server', { serverId: 'nope', appId: 'systemd:nginx.service', message: 'hi' }, 'unknown-server'],
  ]) {
    const value = await call(api, 'app/chat', body)
    assert.equal(value.ok, false, `${name} is rejected`)
    assert.equal(value.error.code, code, `${name} uses ${code}`)
  }
})

await check('no cached inspection refuses the chat instead of throwing', async () => {
  const { api } = build({ reports: new Map() })
  const value = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: 'hi' })
  assert.equal(value.ok, false)
  assert.equal(value.error.code, 'inspection-missing')
})

await check('clearing forgets one conversation only', async () => {
  services.llm = fakeLlm()
  const { api } = build()
  await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '问', locale: 'zh' })
  const cleared = await call(api, 'app/chat/clear', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.deepEqual(cleared.value.messages, [])
  const history = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.deepEqual(history.value.messages, [])
})

await check('the restored inspection and analysis are returned', async () => {
  const { api } = build()
  const value = await call(api, 'inspect/last', { serverId: 's1' })
  assert.equal(value.value.report.serverId, 's1')
  assert.equal(value.value.analysis.text, '总体结论：正常。')
})

await check('unsupported actions answer with a code, never a shell line', async () => {
  const { api } = build()
  const value = await call(api, 'app/action', {
    serverId: 's1',
    appId: 'systemd:zookeeper.service',
    action: 'reload',
  })
  assert.equal(value.ok, false)
  assert.equal(value.error.code, 'unsupported-action')
})

await check('reclassifying an application updates the report and its summary', async () => {
  const { api } = build()
  const before = await call(api, 'inspect/last', { serverId: 's1' })
  assert.equal(before.value.report.apps.find((app) => app.id === 'systemd:zookeeper.service').kind, 'user')
  const value = await call(api, 'app/classify', { serverId: 's1', appId: 'systemd:zookeeper.service', kind: 'system' })
  assert.equal(value.ok, true)
  assert.equal(value.value.kind, 'system')
  const app = value.value.report.apps.find((entry) => entry.id === 'systemd:zookeeper.service')
  assert.equal(app.kind, 'system')
  assert.equal(app.kindReason, 'manual')
  assert.deepEqual(value.value.report.appsSummary, { total: 2, system: 1, component: 0, user: 1 })
  const again = await call(api, 'inspect/last', { serverId: 's1' })
  assert.equal(again.value.report.apps.find((entry) => entry.id === 'systemd:zookeeper.service').kind, 'system', 'the override is cached')
  const bad = await call(api, 'app/classify', { serverId: 's1', appId: 'systemd:zookeeper.service', kind: 'other' })
  assert.equal(bad.ok, false)
  assert.equal(bad.error.code, 'bad-request')
  const missing = await call(api, 'app/classify', { serverId: 's1', appId: 'systemd:nope.service', kind: 'user' })
  assert.equal(missing.ok, false)
  assert.equal(missing.error.code, 'unknown-app')
})
await check('the analysis route still streams', async () => {
  services.llm = fakeLlm('总体结论：运行正常。')
  const { api } = build()
  const value = await call(api, 'inspect/analyze', { serverId: 's1', locale: 'zh' })
  const deltas = value.events.filter((event) => event.type === 'delta').map((event) => event.text)
  assert.deepEqual(deltas, ['总体结论：运行正常。'])
  assert.equal(value.events.at(-1).type, 'done')
})

await check('the serverOps service lists servers without credentials', async () => {
  const { api } = build()
  const rows = await api.ops.listServers()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 's1')
  assert.equal(rows[0].name, 'demo')
  assert.equal(rows[0].connected, 'unknown')
  assert.ok(!('keyPath' in rows[0]) && !('password' in rows[0]), 'no credentials reach the agent')
})

await check('serverOps returns a fresh cached inspection without connecting', async () => {
  const cached = { ...report, classificationVersion: CLASSIFICATION_VERSION, finishedAt: Date.now() }
  const { api } = build({ reports: new Map([['s1', cached]]) })
  const summary = await api.ops.inspectServer('demo')
  assert.equal(summary.serverId, 's1')
  assert.equal(summary.status, 'warn')
  assert.deepEqual(summary.findings.map((finding) => finding.code), ['app.memory-high'])
  assert.equal(summary.apps.length, 2)
  assert.deepEqual(summary.apps[0].availableActions, ['stop', 'restart', 'reload', 'upgrade'])
  assert.deepEqual(summary.apps[1].availableActions, ['stop', 'restart', 'upgrade'])
})

await check('serverOps refuses bad references and unsupported actions before connecting', async () => {
  const cached = { ...report, classificationVersion: CLASSIFICATION_VERSION, finishedAt: Date.now() }
  const { api } = build({ reports: new Map([['s1', cached]]) })
  await assert.rejects(() => api.ops.inspectServer('ghost'), (error) => error.code === 'SERVER_NOT_FOUND')
  await assert.rejects(() => api.ops.runAppAction('demo', 'nginx', 'explode'), (error) => error.code === 'ACTION_UNSUPPORTED')
  await assert.rejects(() => api.ops.runAppAction('demo', 'zookeeper', 'reload'), (error) => error.code === 'ACTION_UNSUPPORTED')
  await assert.rejects(() => api.ops.runAppAction('demo', 'ghost', 'start'), (error) => error.code === 'APP_NOT_FOUND')
  await assert.rejects(() => api.ops.runAppAction('name', 'nginx', 'start'), (error) => error.code === 'SERVER_NOT_FOUND')
  await assert.rejects(() => api.ops.runCommand('demo', '   '), (error) => error.code === 'BAD_REQUEST')
  await assert.rejects(() => api.ops.runCommand('demo', 'x'.repeat(8001)), (error) => error.code === 'BAD_REQUEST')
})

await check('confirmation tokens are bound to the server and target and are single-use', async () => {
  const cached = { ...report, classificationVersion: CLASSIFICATION_VERSION, finishedAt: Date.now() }
  const { api, state } = build({ reports: new Map([['s1', cached]]) })
  const minted = api.ops.mintConfirmation({ server: 'demo', command: 'hostname && uptime', purpose: 'check' })
  assert.equal(minted.kind, 'exec')
  assert.equal(minted.serverId, 's1')
  assert.throws(() => api.ops.mintConfirmation({ server: 'demo', app: 'nginx', action: 'start' }), (error) => error.code === 'BAD_REQUEST')
  assert.throws(() => api.ops.mintConfirmation({ server: 'ghost', command: 'ls' }), (error) => error.code === 'SERVER_NOT_FOUND')
  assert.throws(() => api.ops.mintConfirmation({ server: 'demo', app: 'nginx' }), (error) => error.code === 'BAD_REQUEST')
  assert.throws(() => api.ops.consumeConfirmation(minted.token, { server: 'demo', command: 'ls' }), (error) => error.code === 'CONFIRMATION_MISMATCH')
  assert.throws(() => api.ops.consumeConfirmation(minted.token, { server: 'demo', app: 'nginx', action: 'stop' }), (error) => error.code === 'CONFIRMATION_MISMATCH')
  const used = api.ops.consumeConfirmation(minted.token, { server: 'demo', command: 'hostname && uptime' })
  assert.equal(used.command, 'hostname && uptime')
  assert.throws(() => api.ops.consumeConfirmation(minted.token, { server: 'demo', command: 'hostname && uptime' }), (error) => error.code === 'CONFIRMATION_INVALID')
  const appMinted = api.ops.mintConfirmation({ server: 'demo', app: 'nginx', action: 'upgrade' })
  assert.equal(appMinted.kind, 'app')
  assert.throws(() => api.ops.consumeConfirmation(appMinted.token, { server: 'demo', app: 'nginx', action: 'stop' }), (error) => error.code === 'CONFIRMATION_MISMATCH')
  assert.throws(() => api.ops.consumeConfirmation(appMinted.token, { server: 'demo', app: 'zookeeper', action: 'upgrade' }), (error) => error.code === 'CONFIRMATION_MISMATCH')
  const usedApp = api.ops.consumeConfirmation(appMinted.token, { server: 'demo', app: 'systemd:nginx.service', action: 'upgrade' })
  assert.equal(usedApp.action, 'upgrade')
  const upMinted = api.ops.mintConfirmation({ server: 'demo', upload: '/home/u/app/a.py', purpose: 'deploy' })
  assert.equal(upMinted.kind, 'upload')
  assert.equal(upMinted.upload, '/home/u/app/a.py')
  assert.throws(() => api.ops.consumeConfirmation(upMinted.token, { server: 'demo', upload: '/home/u/app/b.py' }), (error) => error.code === 'CONFIRMATION_MISMATCH')
  assert.throws(() => api.ops.consumeConfirmation(upMinted.token, { server: 'demo', command: 'ls' }), (error) => error.code === 'CONFIRMATION_MISMATCH')
  const usedUpload = api.ops.consumeConfirmation(upMinted.token, { server: 'demo', upload: '/home/u/app/a.py' })
  assert.equal(usedUpload.kind, 'upload')
  assert.throws(() => api.ops.mintConfirmation({ server: 'demo', upload: 'relative/path' }), (error) => error.code === 'BAD_REQUEST')
  await assert.rejects(() => api.ops.uploadFile('s1', 'relative/a.py', 'x'), (error) => error.code === 'BAD_REQUEST')
  await assert.rejects(() => api.ops.uploadFile('s1', '/home/u/a.py', 'x', { mode: '999' }), (error) => error.code === 'BAD_REQUEST')
  await assert.rejects(() => api.ops.uploadFile('s1', '/home/u/a.py', '', { localPath: 'relative/local.py' }), (error) => error.code === 'BAD_REQUEST')
  await assert.rejects(() => api.ops.uploadFile('s1', '/home/u/a.py', '', { localPath: join(tmpdir(), 'dsm-no-such-local-file-xyz.txt') }), (error) => error.code === 'BAD_REQUEST')
  await assert.rejects(() => api.ops.uploadFile('s1', '/home/u/a.py', 'x', { localPath: join(tmpdir(), 'dsm-no-such-local-file-xyz.txt') }), (error) => error.code === 'BAD_REQUEST')
  // A localPath upload reads the local file on the Host, then records the path in the audit trail
  // (this test host cannot reach SSH, so the attempt ends as an error record).
  const localFile = join(mkdtempSync(join(tmpdir(), 'dsm-local-upload-')), 'local.txt')
  writeFileSync(localFile, 'local upload payload', 'utf8')
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = join(mkdtempSync(join(tmpdir(), 'dsm-upload-audit-')), 'audit.jsonl')
  try {
    await api.ops.uploadFile('s1', '/home/u/a.py', '', {
      localPath: localFile,
      audit: { source: 'subagent', authorization: { mode: 'session-approval' } },
    })
  } catch {
    /* SSH is unreachable in tests; the attempt is still audited */
  }
  const uploadEntries = (await call(api, 'audit/list', { serverId: 's1' })).value.entries
  assert.equal(uploadEntries[0].kind, 'upload')
  assert.equal(uploadEntries[0].localPath, localFile)
  assert.equal(uploadEntries[0].bytes, 20)
  assert.match(uploadEntries[0].command, /upload '\/home\/u\/a\.py'/)
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = routeAuditFile
  const expired = api.ops.mintConfirmation({ server: 'demo', command: 'uptime' })
  state.confirmations.get(expired.token).expiresAt = Date.now() - 1
  assert.throws(() => api.ops.consumeConfirmation(expired.token, { server: 'demo', command: 'uptime' }), (error) => error.code === 'CONFIRMATION_EXPIRED')
})

await check('application chat proposes only its own actions and rejects out-of-scope proposals', async () => {
  services.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
  services.llm = fakeLlm('可以重启 nginx。\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart","reason":"配置变了"}\n```')
  const { api } = build()
  const value = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '重启 nginx', locale: 'zh' })
  const done = value.events.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.action.kind, 'app_action')
  assert.equal(done.action.app, 'nginx')
  assert.equal(done.action.action, 'restart')
  assert.match(done.action.command, /systemctl restart 'nginx\.service'/)
  assert.equal(done.text, '可以重启 nginx。')
  const history = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.equal(history.value.pending.id, done.action.id)
  for (const [label, answer] of [
    ['another application', '换 zookeeper 试一下。\n```dsm-action\n{"kind":"app_action","app":"zookeeper","action":"restart"}\n```'],
    ['an exec command', '直接执行。\n```dsm-action\n{"kind":"exec","command":"hostname"}\n```'],
    ['an action this app does not offer', '启动看看。\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"start"}\n```'],
  ]) {
    services.llm = fakeLlm(answer)
    const next = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '试试', locale: 'zh' })
    const nextDone = next.events.at(-1)
    assert.equal(nextDone.type, 'done')
    assert.equal(nextDone.action ?? null, null, `${label} never becomes a proposal`)
    assert.ok(nextDone.text.includes('dsm-action'), `${label} stays visible as an unusable block`)
  }
})

await check('application chat decisions execute only in-scope operations', async () => {
  services.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
  services.llm = fakeLlm('先重启。\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart"}\n```')
  const { api, state } = build()
  const chat = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '重启 nginx', locale: 'zh' })
  const action = chat.events.at(-1).action
  assert.ok(action)
  const wrongRoute = await call(api, 'server/chat/action', { serverId: 's1', proposalId: action.id, decision: 'allow', locale: 'zh' })
  assert.equal(wrongRoute.ok, false)
  assert.equal(wrongRoute.error.code, 'bad-request')
  const wrongApp = await call(api, 'app/chat/action', { serverId: 's1', appId: 'systemd:zookeeper.service', proposalId: action.id, decision: 'allow', locale: 'zh' })
  assert.equal(wrongApp.ok, false)
  assert.equal(wrongApp.error.code, 'bad-request')
  services.llm = fakeLlm('好的，不重启。')
  const decided = await call(api, 'app/chat/action', { serverId: 's1', appId: 'systemd:nginx.service', proposalId: action.id, decision: 'reject', locale: 'zh' })
  const result = decided.events.find((event) => event.type === 'result')
  assert.equal(result.entry.result.rejected, true)
  const done = decided.events.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.text, '好的，不重启。')
  const history = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.deepEqual(history.value.messages.map((message) => message.role), ['user', 'assistant', 'tool', 'assistant'])
  assert.equal(history.value.pending, null)
  const serverHistory = await call(api, 'server/chat/history', { serverId: 's1' })
  assert.deepEqual(serverHistory.value.messages, [], 'application chat turns stay out of the server chat')
  assert.equal(serverHistory.value.pending, null)
  assert.ok(state.opsChats.has('app:s1:systemd:nginx.service'))
  assert.ok(!state.opsChats.has('s1'))
})

await check('application chat looks up its own configuration read-only through app_lookup', async () => {
  const auditFile = join(mkdtempSync(join(tmpdir(), 'dsm-audit-lookup-')), 'audit.jsonl')
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = auditFile
  services.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
  services.llm = fakeLlm('先查看环境变量里的密码。\n```dsm-action\n{"kind":"app_lookup","app":"nginx","target":"env","filter":"Environment|PASS","reason":"查找密码"}\n```')
  const { api } = build()
  const value = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '密码是多少', locale: 'zh' })
  const done = value.events.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.action.kind, 'app_lookup')
  assert.equal(done.action.app, 'nginx')
  assert.equal(done.text, '先查看环境变量里的密码。')
  assert.match(done.action.command, /systemctl show 'nginx\.service' -p Environment -p EnvironmentFiles/)
  assert.match(done.action.command, /cat '\/lib\/systemd\/system\/nginx\.service'/)
  assert.match(done.action.command, /grep -Ei 'Environment\|PASS'/)
  const history = await call(api, 'app/chat/history', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.equal(history.value.pending.id, done.action.id)
  services.llm = fakeLlm('试试另一个应用。\n```dsm-action\n{"kind":"app_lookup","app":"zookeeper","target":"env"}\n```')
  const other = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '试试', locale: 'zh' })
  assert.equal(other.events.at(-1).action ?? null, null)
  assert.ok(other.events.at(-1).text.includes('dsm-action'))
  services.llm = fakeLlm('读取系统文件。\n```dsm-action\n{"kind":"app_lookup","app":"nginx","target":"file","path":"/etc/passwd"}\n```')
  const outside = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '试试', locale: 'zh' })
  assert.equal(outside.events.at(-1).action ?? null, null)
  assert.ok(outside.events.at(-1).text.includes('dsm-action'))
  services.llm = fakeLlm('结果已读取。')
  const allowed = await call(api, 'app/chat/action', { serverId: 's1', appId: 'systemd:nginx.service', proposalId: done.action.id, decision: 'allow', locale: 'zh' })
  const result = allowed.events.find((event) => event.type === 'result')
  assert.equal(result.entry.result.kind, 'app_lookup')
  assert.match(result.entry.result.command, /systemctl show 'nginx\.service'/)
  const listed = await call(api, 'audit/list', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.equal(listed.value.entries[0].source, 'app-chat')
  assert.equal(listed.value.entries[0].appId, 'systemd:nginx.service')
  assert.equal(listed.value.entries[0].appName, 'nginx', 'the audit record names the exact application')
  assert.equal(listed.value.entries[0].category, 'application')
  assert.match(listed.value.entries[0].command, /systemctl show 'nginx\.service'/)
  assert.ok(['ran', 'error'].includes(listed.value.entries[0].outcome))
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = routeAuditFile
})

await check('the server-ops guidance lists saved servers and forbids raw ssh/scp deployment', async () => {
  const text = serverOpsGuidance({ servers: [{ id: 'srv-x', name: 'web-1', host: '192.0.2.10', port: 2222, user: 'deploy' }] })
  assert.match(text, /web-1 \(id srv-x\) — deploy@192\.0\.2\.10:2222/)
  assert.match(text, /server_upload/)
  assert.match(text, /ssh, scp/)
  assert.match(text, /server_list/)
  assert.match(text, /audit trail/)
  assert.match(text, /server_confirm.*upload path/s)
  const empty = serverOpsGuidance({ servers: [] })
  assert.ok(!empty.includes('Saved servers:'))
})

await check('the secret test route checks SSH and sudo secrets without saving', async () => {
  const { api, state } = build()
  const base = { id: 'srv-test', name: 'demo', host: '127.0.0.1', port: 22, user: 'root', auth: 'agent', keyPath: '', note: '' }
  const noSudo = await call(api, 'test', { server: base, kind: 'sudo' })
  assert.equal(noSudo.ok, true)
  assert.equal(noSudo.value.ok, false)
  assert.equal(noSudo.value.code, 'sudo-password-missing')
  const noPassword = await call(api, 'test', { server: { ...base, auth: 'password' }, kind: 'ssh' })
  assert.equal(noPassword.ok, true)
  assert.equal(noPassword.value.ok, false)
  assert.equal(noPassword.value.code, 'password-missing')
  const badSsh = await call(api, 'test', { server: { ...base, auth: 'password' }, kind: 'ssh', password: 'wrong' })
  assert.equal(badSsh.ok, true)
  assert.equal(badSsh.value.ok, false)
  assert.equal(typeof badSsh.value.code, 'string')
  const sudoTry = await call(api, 'test', { server: base, kind: 'sudo', sudoPassword: 'secret' })
  assert.equal(sudoTry.ok, true)
  assert.equal(sudoTry.value.kind, 'sudo')
  assert.equal(sudoTry.value.ok, false)
  assert.equal(typeof sudoTry.value.code, 'string')
  assert.equal(state.servers.length, 1, 'testing never saves a server entry')
  assert.equal(state.sudoSecrets?.size ?? 0, 0, 'testing never stores a sudo password')
  const bad = await call(api, 'test', { server: { ...base, host: '' }, kind: 'sudo' })
  assert.equal(bad.ok, false)
})

await check('the audit route lists changes per server and records rejected decisions and attempts', async () => {
  const auditFile = join(mkdtempSync(join(tmpdir(), 'dsm-audit-list-')), 'audit.jsonl')
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = auditFile
  services.agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }
  services.llm = fakeLlm('先重启。\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart"}\n```')
  const { api } = build()
  const chat = await call(api, 'app/chat', { serverId: 's1', appId: 'systemd:nginx.service', message: '重启 nginx', locale: 'zh' })
  const action = chat.events.at(-1).action
  services.llm = fakeLlm('好的，不重启。')
  const decided = await call(api, 'app/chat/action', { serverId: 's1', appId: 'systemd:nginx.service', proposalId: action.id, decision: 'reject', locale: 'zh' })
  assert.ok(decided.events.some((event) => event.type === 'result'), 'the refusal is streamed as a result entry')
  const listed = await call(api, 'audit/list', { serverId: 's1' })
  assert.equal(listed.ok, true)
  assert.equal(listed.value.entries.length, 1)
  const entry = listed.value.entries[0]
  assert.equal(entry.source, 'app-chat')
  assert.equal(entry.outcome, 'rejected')
  assert.equal(entry.category, 'application', 'application actions are grouped under application')
  assert.equal(entry.kind, 'app_action')
  assert.equal(entry.appName, 'nginx')
  assert.equal(entry.appId, 'systemd:nginx.service')
  assert.equal(entry.action, 'restart')
  assert.equal(entry.authorization.mode, 'confirmation-card')
  assert.equal(entry.authorization.proposalId, action.id)
  assert.match(entry.command, /systemctl restart 'nginx\.service'/)
  // A subagent attempt is recorded with its source, authorization, and outcome.
  let probe = null
  let probeError = null
  try {
    probe = await api.ops.runCommand('s1', 'rm -f /tmp/dsm-audit-probe', {
      audit: { source: 'subagent', authorization: { mode: 'session-approval', purpose: 'probe' } },
    })
  } catch (error) {
    probeError = error
  }
  assert.ok(probe !== null || probeError !== null)
  const after = await call(api, 'audit/list', { serverId: 's1' })
  assert.equal(after.value.entries[0].source, 'subagent')
  assert.equal(after.value.entries[0].command, 'rm -f /tmp/dsm-audit-probe')
  assert.equal(after.value.entries[0].authorization.purpose, 'probe')
  assert.ok(['ran', 'error'].includes(after.value.entries[0].outcome))
  assert.equal(after.value.entries[0].category, 'system', 'an ordinary shell command is grouped under system')
  const filtered = await call(api, 'audit/list', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.equal(filtered.value.entries.length, 1, 'app filter narrows the trail')
  const badServer = await call(api, 'audit/list', { serverId: 'nope' })
  assert.equal(badServer.ok, false)
  assert.equal(badServer.error.code, 'unknown-server')
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = routeAuditFile
})

const opsModel = { currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }) }

await check('legacy audit records are adapted from the inspection report and persisted', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsm-audit-legacy-'))
  const file = join(dir, 'audit.jsonl')
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = file
  appendFileSync(file, `${[
    JSON.stringify({ serverId: 's1', kind: 'exec', source: 'subagent', command: 'cd /srv/zookeeper && ./bin/zkServer.sh restart', outcome: 'ran' }),
    JSON.stringify({ serverId: 's1', kind: 'exec', source: 'subagent', command: 'hostname', outcome: 'ran' }),
    JSON.stringify({ serverId: 's1', kind: 'exec', source: 'app-chat', appName: 'nginx', command: 'systemctl show nginx.service', outcome: 'ran' }),
  ].join('\n')}\n`, 'utf8')
  const { api } = build()
  const all = await call(api, 'audit/list', { serverId: 's1' })
  assert.equal(all.ok, true)
  const zk = all.value.entries.find((entry) => entry.command.includes('zookeeper'))
  assert.equal(zk.appId, 'systemd:zookeeper.service')
  assert.equal(zk.appName, 'zookeeper')
  assert.equal(zk.category, 'application')
  const host = all.value.entries.find((entry) => entry.command === 'hostname')
  assert.equal(host.category, 'system', 'an unattributable legacy command stays system')
  assert.equal(host.appId, undefined)
  const ng = all.value.entries.find((entry) => entry.command.includes('nginx.service'))
  assert.equal(ng.appId, 'systemd:nginx.service', 'a legacy appName-only record resolves its appId')
  const zkList = await call(api, 'audit/list', { serverId: 's1', appId: 'systemd:zookeeper.service' })
  assert.equal(zkList.value.entries.length, 1)
  assert.equal(zkList.value.entries[0].command.includes('zookeeper'), true)
  const ngList = await call(api, 'audit/list', { serverId: 's1', appId: 'systemd:nginx.service' })
  assert.equal(ngList.value.entries.length, 1)
  // The migration was written back to the trail.
  const stored = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  const storedZk = stored.find((entry) => entry.command.includes('zookeeper'))
  assert.equal(storedZk.appId, 'systemd:zookeeper.service')
  assert.equal(storedZk.category, 'application')
  const storedNg = stored.find((entry) => entry.command.includes('nginx.service'))
  assert.equal(storedNg.appId, 'systemd:nginx.service')
  assert.equal(storedNg.category, 'application')
  process.env.DSH_SERVER_MANAGER_AUDIT_FILE = routeAuditFile
})

await check('server chat streams a reply, stores the turn, and turns a directive into a proposal', async () => {
  const llm = fakeLlm('先重启 nginx 让配置生效。\n\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart","reason":"配置已修改"}\n```\n')
  services.llm = llm
  services.agentDefaultModel = opsModel
  const { api } = build()
  const value = await call(api, 'server/chat', { serverId: 's1', message: '重启一下 nginx', locale: 'zh' })
  assert.ok(Array.isArray(value.events), 'the chat streams events')
  const displays = value.events.filter((event) => event.type === 'display').map((event) => event.text)
  assert.ok(displays.length > 0)
  assert.ok(displays.every((text) => !text.includes('dsm-action')), 'the protocol block is hidden while streaming')
  const done = value.events.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.text, '先重启 nginx 让配置生效。')
  assert.equal(done.action.kind, 'app_action')
  assert.equal(done.action.app, 'nginx')
  assert.equal(done.action.action, 'restart')
  assert.match(done.action.command, /systemctl restart 'nginx\.service'/)
  assert.equal(llm.calls.length, 1)
  assert.match(llm.calls[0].system, /dsm-action/)
  assert.match(llm.calls[0].system, /web-01/)
  const history = await call(api, 'server/chat/history', { serverId: 's1' })
  assert.deepEqual(history.value.messages.map((message) => message.role), ['user', 'assistant'])
  assert.equal(history.value.messages[0].text, '重启一下 nginx')
  assert.equal(history.value.messages[1].text, '先重启 nginx 让配置生效。')
  assert.equal(history.value.pending.id, done.action.id)
  assert.equal(history.value.pending.command, done.action.command)
})

await check('rejecting a proposed operation streams the refusal and a follow-up without running it', async () => {
  const first = fakeLlm('先重启 nginx。\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart"}\n```')
  services.llm = first
  services.agentDefaultModel = opsModel
  const { api } = build()
  const chat = await call(api, 'server/chat', { serverId: 's1', message: '重启 nginx', locale: 'zh' })
  const action = chat.events.at(-1).action
  assert.ok(action, 'a proposal was created')
  const follow = fakeLlm('好的，不执行重启。')
  services.llm = follow
  const value = await call(api, 'server/chat/action', { serverId: 's1', proposalId: action.id, decision: 'reject', locale: 'zh' })
  const result = value.events.find((event) => event.type === 'result')
  assert.equal(result.entry.role, 'tool')
  assert.equal(result.entry.result.rejected, true)
  assert.equal(result.entry.result.ok, false)
  const done = value.events.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.text, '好的，不执行重启。')
  assert.equal(follow.calls.length, 1, 'the model explains the refusal')
  assert.equal(follow.calls[0].messages.at(-1).role, 'user', 'the tool result enters the model request as a user turn')
  assert.match(follow.calls[0].messages.at(-1).content[0].text, /Operation result/)
  assert.match(follow.calls[0].messages.at(-1).content[0].text, /Owner rejected/)
  const history = await call(api, 'server/chat/history', { serverId: 's1' })
  assert.deepEqual(history.value.messages.map((message) => message.role), ['user', 'assistant', 'tool', 'assistant'])
  assert.equal(history.value.messages[2].result.rejected, true)
  assert.equal(history.value.pending, null)
  const again = await call(api, 'server/chat/action', { serverId: 's1', proposalId: action.id, decision: 'allow', locale: 'zh' })
  assert.equal(again.ok, false)
  assert.equal(again.error.code, 'bad-request')
})

await check('an approved operation runs through the same operations and reports failure as a result', async () => {
  const first = fakeLlm('先重新巡检一次。\n```dsm-action\n{"kind":"inspect","reason":"核实当前状态"}\n```')
  services.llm = first
  services.agentDefaultModel = opsModel
  const { api } = build()
  const chat = await call(api, 'server/chat', { serverId: 's1', message: '重新巡检', locale: 'zh' })
  const action = chat.events.at(-1).action
  assert.equal(action.kind, 'inspect')
  const follow = fakeLlm('巡检没有完成，稍后再试。')
  services.llm = follow
  const value = await call(api, 'server/chat/action', { serverId: 's1', proposalId: action.id, decision: 'allow', locale: 'zh' })
  const result = value.events.find((event) => event.type === 'result')
  assert.equal(result.entry.result.kind, 'inspect')
  assert.equal(result.entry.result.ok, false, 'the inspection could not reach the server in this test environment')
  assert.match(result.entry.result.error.code, /^ssh-/)
  assert.match(result.entry.text, /Operation failed/)
  const done = value.events.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.text, '巡检没有完成，稍后再试。')
})

await check('ops chat validates its input and proposal state before streaming', async () => {
  services.llm = fakeLlm('ok')
  services.agentDefaultModel = opsModel
  const empty = build({ reports: new Map() })
  const missing = await call(empty.api, 'server/chat', { serverId: 's1', message: '你好', locale: 'zh' })
  assert.equal(missing.ok, false)
  assert.equal(missing.error.code, 'inspection-missing')
  const { api, state } = build()
  const blank = await call(api, 'server/chat', { serverId: 's1', message: '   ', locale: 'zh' })
  assert.equal(blank.ok, false)
  assert.equal(blank.error.code, 'bad-request')
  const unknown = await call(api, 'server/chat/action', { serverId: 's1', proposalId: 'nope', decision: 'allow' })
  assert.equal(unknown.ok, false)
  assert.equal(unknown.error.code, 'bad-request')
  const first = fakeLlm('执行。\n```dsm-action\n{"kind":"exec","command":"hostname"}\n```')
  services.llm = first
  const chat = await call(api, 'server/chat', { serverId: 's1', message: '看下主机名', locale: 'zh' })
  const action = chat.events.at(-1).action
  assert.equal(action.kind, 'exec')
  state.proposals.get(action.id).expiresAt = Date.now() - 1
  const expired = await call(api, 'server/chat/action', { serverId: 's1', proposalId: action.id, decision: 'allow' })
  assert.equal(expired.ok, false)
  assert.equal(expired.error.code, 'bad-request')
})

await check('clearing the ops chat forgets its turns and pending proposal', async () => {
  services.llm = fakeLlm('要重启吗？\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart"}\n```')
  services.agentDefaultModel = opsModel
  const { api } = build()
  await call(api, 'server/chat', { serverId: 's1', message: 'nginx 怎么了', locale: 'zh' })
  const before = await call(api, 'server/chat/history', { serverId: 's1' })
  assert.equal(before.value.messages.length, 2)
  assert.ok(before.value.pending !== null)
  const cleared = await call(api, 'server/chat/clear', { serverId: 's1' })
  assert.equal(cleared.value.cleared, true)
  const after = await call(api, 'server/chat/history', { serverId: 's1' })
  assert.deepEqual(after.value.messages, [])
  assert.equal(after.value.pending, null)
})

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log(`\nall ${results.length} checks passed`)
}
