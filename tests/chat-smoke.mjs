/**
 * Smoke test for the per-application conversation: isolated storage, bounded
 * history, and a prompt that only ever contains one application's facts.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/chat-smoke.mjs
 */
import assert from 'node:assert/strict'
import { ChatStore, CHAT_LIMITS, chatKey, trimChat } from '../lib/chat.js'
import { buildAppChatPrompt, buildChatMessages, describeAppFacts } from '../lib/ai.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const nginx = {
  id: 'systemd:nginx.service',
  name: 'nginx',
  source: 'systemd',
  state: 'running',
  description: 'A high performance web server',
  version: '1.24.0-2ubuntu7',
  packageName: 'nginx',
  cpuPercent: 1.5,
  memoryPercent: 3.2,
  memoryBytes: 104_857_600,
  availableActions: ['stop', 'restart', 'reload', 'upgrade'],
  maintenance: {
    unit: 'nginx.service',
    unitPath: '/lib/systemd/system/nginx.service',
    exec: '/usr/sbin/nginx -g daemon on;',
    reload: '/usr/sbin/nginx -s reload',
    stop: '/usr/sbin/nginx -s stop',
    since: 'Mon 2026-12-08 20:55:00 CST',
    cron: ['0 4 * * * /usr/sbin/nginx -s reload'],
  },
}

const zookeeper = {
  id: 'systemd:zookeeper.service',
  name: 'zookeeper',
  source: 'systemd',
  state: 'running',
  description: 'ZooKeeper coordination service',
  version: '3.8.4',
  packageName: 'zookeeper',
  availableActions: ['stop', 'restart', 'upgrade'],
  maintenance: { unit: 'zookeeper.service', unitPath: '/etc/systemd/system/zookeeper.service' },
}

const report = {
  serverId: 's1',
  facts: { hostname: 'web-01', os: 'Ubuntu 24.04.1 LTS', cpuCount: 8 },
  apps: [nginx, zookeeper],
  ports: [
    { port: 22, exposed: true },
    { port: 8000, exposed: false },
    { port: 443, exposed: true },
  ],
  firewall: { state: 'active', engines: ['ufw'], privileged: true, rules: ['22/tcp ALLOW Anywhere'] },
  packageManager: 'apt-get',
  checks: [
    { code: 'app.memory-high', category: 'application', severity: 'warn', params: { name: 'nginx', percent: 35 } },
    { code: 'app.cpu-high', category: 'application', severity: 'warn', params: { name: 'zookeeper', percent: 250 } },
    { code: 'storage.usage', category: 'storage', severity: 'critical', params: { mount: '/data', percent: 96 } },
  ],
}

check('different applications and servers never share a key', () => {
  assert.notEqual(chatKey('s1', 'systemd:nginx.service'), chatKey('s1', 'systemd:zookeeper.service'))
  assert.notEqual(chatKey('s1', nginx.id), chatKey('s2', nginx.id))
  assert.equal(chatKey('s1', nginx.id), 's1::systemd:nginx.service')
})

check('history is trimmed to the newest turns within both limits', () => {
  const messages = Array.from({ length: 40 }, (_, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', text: `m${index}` }))
  const kept = trimChat(messages)
  assert.equal(kept.length, CHAT_LIMITS.maxMessages)
  assert.equal(kept.at(-1).text, 'm39', 'the newest turn survives')
  const long = Array.from({ length: 4 }, () => ({ role: 'user', text: 'x'.repeat(9_000) }))
  const bounded = trimChat(long)
  assert.ok(bounded.length >= 1, 'at least the newest message is kept')
  assert.ok(bounded.reduce((total, message) => total + message.text.length, 0) <= CHAT_LIMITS.maxChars + 9_000)
})

check('one application conversation does not leak into another', () => {
  const store = new ChatStore()
  const nginxKey = chatKey('s1', nginx.id)
  const zookeeperKey = chatKey('s1', zookeeper.id)
  store.append(nginxKey, '怎么升级 nginx？', '备份后 apt-get install --only-upgrade -y nginx。')
  assert.equal(store.history(nginxKey).length, 2)
  assert.deepEqual(store.history(zookeeperKey), [], 'the other application starts empty')
  store.append(zookeeperKey, 'zk 怎么扩容？', '先改 myid，再滚动重启。')
  assert.equal(store.history(zookeeperKey).length, 2)
  assert.equal(store.history(nginxKey).length, 2, 'the first conversation is untouched')
  assert.match(store.history(nginxKey)[0].text, /nginx/)
  assert.match(store.history(zookeeperKey)[1].text, /myid/)
})

check('the store forgets per application and per server', () => {
  const store = new ChatStore()
  store.append(chatKey('s1', nginx.id), 'a', 'b')
  store.append(chatKey('s1', zookeeper.id), 'c', 'd')
  store.append(chatKey('s2', nginx.id), 'e', 'f')
  store.clear(chatKey('s1', nginx.id))
  assert.deepEqual(store.history(chatKey('s1', nginx.id)), [])
  assert.equal(store.history(chatKey('s1', zookeeper.id)).length, 2)
  store.dropServer('s1')
  assert.equal(store.history(chatKey('s1', zookeeper.id)).length, 0)
  assert.equal(store.history(chatKey('s2', nginx.id)).length, 2, 'another server keeps its conversation')
  store.dispose()
  assert.equal(store.size, 0)
})

check('the store is bounded in conversation count', () => {
  const store = new ChatStore()
  for (let index = 0; index < CHAT_LIMITS.maxChats + 5; index += 1) {
    store.append(chatKey('s1', `app-${index}`), 'q', 'a')
  }
  assert.equal(store.size, CHAT_LIMITS.maxChats)
  assert.equal(store.history(chatKey('s1', 'app-0')).length, 0, 'the oldest conversation was evicted')
  assert.equal(store.history(chatKey('s1', `app-${CHAT_LIMITS.maxChats + 4}`)).length, 2, 'the newest conversation stays')
})

check('request messages carry the identity and source each role requires', () => {
  const messages = buildChatMessages(
    [{ role: 'user', text: 'q1', id: 'turn-1' }, { role: 'assistant', text: 'a1', id: 'turn-2' }],
    'q2',
    { provider: 'deepseek-account', model: 'deepseek-flash' },
    'pfx',
  )
  assert.equal(messages.length, 3)
  assert.deepEqual(messages[0], { role: 'user', id: 'turn-1', content: [{ type: 'text', text: 'q1' }], source: { kind: 'user' } })
  assert.deepEqual(messages[1].source, { kind: 'model', provider: 'deepseek-account', model: 'deepseek-flash' })
  assert.equal(messages[1].role, 'assistant')
  assert.equal(messages[1].id, 'turn-2')
  assert.equal(messages[2].id, 'pfx-current-2')
  assert.deepEqual(messages[2].source, { kind: 'user' })
  // A turn stored before ids existed still yields a valid request message.
  const legacy = buildChatMessages([{ role: 'assistant', text: 'a' }], 'q', { provider: 'p', model: 'm' }, 'pfx')
  assert.equal(legacy[0].id, 'pfx-0')
  assert.deepEqual(legacy[0].source, { kind: 'model', provider: 'p', model: 'm' })
  assert.equal(legacy[1].id, 'pfx-current-1')
})

check('stored turns keep durable ids', () => {
  const store = new ChatStore()
  const key = chatKey('s1', nginx.id)
  store.append(key, 'q', 'a')
  const turns = store.history(key)
  assert.equal(turns.length, 2)
  for (const turn of turns) {
    assert.equal(typeof turn.id, 'string')
    assert.ok(turn.id.length > 0)
  }
  assert.notEqual(turns[0].id, turns[1].id)
  const messages = buildChatMessages(turns, 'next', { provider: 'p', model: 'm' }, 'k')
  assert.deepEqual(messages.slice(0, 2).map((message) => message.id), turns.map((turn) => turn.id))
})
check('the prompt carries this application only', () => {
  const { system } = buildAppChatPrompt(nginx, report, 'zh')
  assert.match(system, /Simplified Chinese/)
  assert.match(system, /nginx\.service/)
  assert.match(system, /\/usr\/sbin\/nginx -s reload/)
  assert.match(system, /1\.24\.0-2ubuntu7/)
  assert.match(system, /app\.memory-high/, 'a finding about this application is included')
  assert.ok(!system.includes('zookeeper'), 'another application is never mentioned')
  assert.ok(!system.includes('app.cpu-high'), 'another application finding is never included')
  assert.ok(!system.includes('/data'), 'host findings that name no application stay out')
  assert.match(system, /only discuss this application/i)
  assert.match(system, /dsm-action/, 'the app chat receives the scoped action protocol')
  assert.match(system, /Do NOT propose an `exec` shell command/i)
  assert.match(system, /availableActions: stop, restart, reload, upgrade/)
  const english = buildAppChatPrompt(nginx, report, 'en').system
  assert.match(english, /Write all answers in English/)
})

check('facts are shaped for one application', () => {
  const facts = describeAppFacts(nginx, report)
  assert.equal(facts.application.name, 'nginx')
  assert.equal(facts.application.maintenance.reload, '/usr/sbin/nginx -s reload')
  assert.equal(facts.application.availableActions.includes('upgrade'), true)
  assert.deepEqual(facts.firewall.exposedPorts, [22, 443])
  assert.equal(facts.findings.length, 1)
  assert.equal(facts.findings[0].code, 'app.memory-high')
  assert.equal(facts.packageManager, 'apt-get')
  const other = describeAppFacts(zookeeper, report)
  assert.equal(other.application.name, 'zookeeper')
  assert.equal(other.findings.length, 1)
  assert.equal(other.findings[0].code, 'app.cpu-high')
})

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log(`\nall ${results.length} checks passed`)
}
