/**
 * Smoke test for the AI inspection pass: prompt construction and the streamed
 * model call, driven by a fake `llm` service. No network, no real model.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/ai-smoke.mjs
 */
import assert from 'node:assert/strict'
import { analyzeReport, buildAnalysisPrompt, buildAppChatPrompt, buildServerOpsChatPrompt, describeFacts, extractActionProposal, streamingDisplayText } from '../lib/ai.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
async function checkAsync(name, fn) {
  try {
    await fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const report = {
  serverId: 's1',
  status: 'warn',
  counts: { ok: 8, info: 4, warn: 2, critical: 0 },
  facts: { hostname: 'web-01', os: 'Ubuntu 24.04.1 LTS', kernel: 'Linux 6.8.0', cpuCount: 8, uptimeSeconds: 184560 },
  checks: [
    { code: 'app.memory-high', category: 'application', severity: 'warn', params: { name: 'elastic', percent: 52, used: '8.0 GiB' } },
    { code: 'storage.usage', category: 'storage', severity: 'critical', params: { mount: '/data', percent: 96 } },
    { code: 'network.listen', category: 'network', severity: 'info', params: { count: 12 } },
  ],
  categories: [
    { id: 'application', status: 'warn', problems: 1 },
    { id: 'storage', status: 'critical', problems: 1 },
  ],
  apps: [
    {
      id: 'systemd:nginx.service',
      name: 'nginx',
      source: 'systemd',
      status: 'running',
      cpuPercent: 1.5,
      memoryPercent: 3.2,
      memoryBytes: 104857600,
      maintenance: { unit: 'nginx.service', exec: '/usr/sbin/nginx -g daemon on;', reload: '/usr/sbin/nginx -s reload', cron: ['0 4 * * * /usr/sbin/nginx -s reload'] },
    },
    {
      id: 'docker:web',
      name: 'web',
      source: 'docker',
      status: 'Up 3 days',
      cpuPercent: 0.4,
      memoryPercent: 1.6,
      memoryBytes: 52428800,
      maintenance: { composeFile: '/srv/web/docker-compose.yml', command: 'docker-entrypoint.sh nginx' },
      ports: ['0.0.0.0:8080->80/tcp'],
    },
  ],
  ports: [
    { port: 22, exposed: true },
    { port: 8000, exposed: false },
    { port: 443, exposed: true },
  ],
  firewall: {
    state: 'active',
    engines: ['ufw'],
    privileged: true,
    rules: ['Status: active', '22/tcp ALLOW Anywhere'],
  },
}

check('facts keep applications, maintenance, exposure, and findings', () => {
  const facts = describeFacts(report)
  assert.equal(facts.host.hostname, 'web-01')
  assert.equal(facts.apps.length, 2)
  assert.equal(facts.apps[0].maintenance.reload, '/usr/sbin/nginx -s reload')
  assert.equal(facts.apps[1].ports[0], '0.0.0.0:8080->80/tcp')
  assert.deepEqual(facts.exposedPorts, [22, 443], 'only public ports are exposed')
  assert.deepEqual(facts.findings.map((finding) => finding.code), ['app.memory-high', 'storage.usage'], 'only problems are listed')
  assert.equal(facts.firewall.state, 'active')
})

check('facts are bounded', () => {
  const many = {
    ...report,
    apps: Array.from({ length: 60 }, (_, index) => ({ name: `app-${index}`, source: 'systemd', status: 'running' })),
    checks: Array.from({ length: 90 }, (_, index) => ({ code: `check-${index}`, severity: index === 0 ? 'info' : 'warn', params: {} })),
    ports: Array.from({ length: 60 }, (_, index) => ({ port: 1000 + index, exposed: true })),
  }
  const facts = describeFacts(many)
  assert.equal(facts.apps.length, 24)
  assert.equal(facts.findings.length, 30)
  assert.equal(facts.exposedPorts.length, 24)
})

check('the prompt names the facts and the requested language', () => {
  const zh = buildAnalysisPrompt(report, 'zh-CN')
  assert.match(zh.system, /Simplified Chinese/)
  assert.match(zh.prompt, /nginx/)
  assert.match(zh.prompt, /elastic/)
  assert.match(zh.prompt, /app\.memory-high/)
  assert.match(zh.prompt, /\/srv\/web\/docker-compose\.yml/)
  const en = buildAnalysisPrompt(report, 'en')
  assert.match(en.system, /Write the whole answer in English/)
  assert.match(en.system, /Never invent applications/)
})

check('oversized prompts are truncated instead of throwing', () => {
  const big = {
    ...report,
    apps: Array.from({ length: 24 }, (_, index) => ({
      name: `application-${index}-${'x'.repeat(400)}`,
      source: 'systemd',
      status: 'running',
      maintenance: { exec: 'y'.repeat(400) },
    })),
  }
  const { prompt } = buildAnalysisPrompt(big, 'en')
  assert.match(prompt, /truncated|application-0/)
  assert.ok(prompt.length < 14000, `prompt stays bounded (${prompt.length})`)
})

const fakeLlm = (chunks, capture) => ({
  stream(options) {
    if (capture !== undefined) capture.push(options)
    return (async function* generate() {
      for (const chunk of chunks) yield chunk
    })()
  },
})

await checkAsync('the analysis streams text and reports the model', async () => {
  const captured = []
  const llm = fakeLlm([
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text: '总体结论：' },
    { type: 'text-delta', index: 0, text: '磁盘需要处理。' },
    { type: 'finish', reason: { kind: 'stop' } },
  ], captured)
  const events = []
  for await (const event of analyzeReport({ llm, selection: { provider: 'deepseek-account', model: 'deepseek-flash' }, report, locale: 'zh' })) {
    events.push(event)
  }
  assert.deepEqual(events.filter((event) => event.type === 'delta').map((event) => event.text), ['总体结论：', '磁盘需要处理。'])
  assert.equal(events.at(-1).type, 'done')
  assert.equal(events.at(-1).model, 'deepseek-account/deepseek-flash')
  assert.equal(captured.length, 1)
  assert.equal(captured[0].provider, 'deepseek-account')
  assert.equal(captured[0].model, 'deepseek-flash')
  assert.match(captured[0].system, /Simplified Chinese/)
  assert.equal(captured[0].messages[0].role, 'user')
  assert.equal(captured[0].messages[0].content[0].type, 'text')
})

await checkAsync('a missing model is reported before any call', async () => {
  await assert.rejects(
    (async () => {
      for await (const _ of analyzeReport({ llm: fakeLlm([]), report, locale: 'en' })) { /* drain */ }
    })(),
    (error) => error.code === 'ai-model-missing',
  )
  await assert.rejects(
    (async () => {
      for await (const _ of analyzeReport({ llm: null, selection: { provider: 'p', model: 'm' }, report, locale: 'en' })) { /* drain */ }
    })(),
    (error) => error.code === 'ai-unavailable',
  )
})

await checkAsync('a failed or empty model answer is reported', async () => {
  await assert.rejects(
    (async () => {
      const llm = fakeLlm([{ type: 'finish', reason: { kind: 'error', failure: { message: 'rate limited', code: 'RATE_LIMIT' } } }])
      for await (const _ of analyzeReport({ llm, selection: { provider: 'p', model: 'm' }, report, locale: 'en' })) { /* drain */ }
    })(),
    (error) => error.code === 'ai-failed' && /rate limited/.test(error.message),
  )
  await assert.rejects(
    (async () => {
      const llm = fakeLlm([{ type: 'finish', reason: { kind: 'stop' } }])
      for await (const _ of analyzeReport({ llm, selection: { provider: 'p', model: 'm' }, report, locale: 'en' })) { /* drain */ }
    })(),
    (error) => error.code === 'ai-empty',
  )
})

await checkAsync('a runaway answer is capped', async () => {
  const chunk = { type: 'text-delta', index: 0, text: 'z'.repeat(500) }
  const llm = fakeLlm([...Array.from({ length: 40 }, () => chunk), { type: 'finish', reason: { kind: 'stop' } }])
  let size = 0
  let done = false
  for await (const event of analyzeReport({ llm, selection: { provider: 'p', model: 'm' }, report, locale: 'en' })) {
    if (event.type === 'delta') size += event.text.length
    if (event.type === 'done') done = true
  }
  assert.ok(size <= 8000, `analysis stays bounded (${size})`)
  assert.equal(done, true)
})

check('the operations chat prompt carries server facts and the action protocol', () => {
  const { system } = buildServerOpsChatPrompt(report, 'zh')
  assert.match(system, /dsm-action/)
  assert.match(system, /"kind":"app_action"/)
  assert.match(system, /"kind":"exec"/)
  assert.match(system, /"kind":"inspect"/)
  assert.match(system, /Simplified Chinese/)
  assert.ok(system.includes('web-01'), 'host facts are included')
  assert.ok(system.includes('systemd:nginx.service'), 'application ids are included')
  assert.match(system, /Owner-authorized lookups/)
  assert.match(system, /do not refuse because it is a secret/i)
  assert.match(system, /docker inspect/)
  assert.ok(system.includes('/srv/web/docker-compose.yml'), 'application maintenance facts such as the compose file are included')
  assert.ok(system.includes('/usr/sbin/nginx -s reload'), 'application maintenance commands are included')
  const english = buildServerOpsChatPrompt(report, 'en').system
  assert.match(english, /Write the whole reply in English/)
})

check('a valid dsm-action block becomes a proposal and leaves the display text', () => {
  const raw = '可以重启 nginx 让配置生效。\n\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart","reason":"配置已修改"}\n```\n'
  const parsed = extractActionProposal(raw)
  assert.deepEqual(parsed.proposal, { kind: 'app_action', app: 'nginx', action: 'restart', reason: '配置已修改' })
  assert.equal(parsed.invalid, false)
  assert.equal(parsed.text, '可以重启 nginx 让配置生效。')
  assert.ok(!parsed.text.includes('dsm-action'))
})

check('exec and inspect proposals validate, and malformed blocks stay visible', () => {
  const exec = extractActionProposal('执行更新。\n```dsm-action\n{"kind":"exec","command":"sudo -n apt-get update","timeoutSeconds":120}\n```')
  assert.deepEqual(exec.proposal, { kind: 'exec', command: 'sudo -n apt-get update', reason: '', timeoutSeconds: 120 })
  const inspect = extractActionProposal('```dsm-action\n{"kind":"inspect","reason":"重新采集"}\n```')
  assert.deepEqual(inspect.proposal, { kind: 'inspect', reason: '重新采集' })
  assert.equal(inspect.text, '')
  const badJson = extractActionProposal('建议如下。\n```dsm-action\n{not json}\n```')
  assert.equal(badJson.proposal, null)
  assert.equal(badJson.invalid, true)
  assert.ok(badJson.text.includes('dsm-action'), 'an unusable block stays visible for the owner')
  const badAction = extractActionProposal('```dsm-action\n{"kind":"app_action","app":"nginx","action":"explode"}\n```')
  assert.equal(badAction.proposal, null)
  assert.equal(badAction.invalid, true)
  const unknownKind = extractActionProposal('```dsm-action\n{"kind":"format-disk","device":"/dev/sda"}\n```')
  assert.equal(unknownKind.proposal, null)
  assert.equal(unknownKind.invalid, true)
  const none = extractActionProposal('只是回答问题。')
  assert.deepEqual(none, { text: '只是回答问题。', proposal: null, invalid: false })
})

check('streaming display text hides an unclosed action block', () => {
  assert.equal(streamingDisplayText('开始说明。\n```dsm-action\n{"kind":"app_'), '开始说明。')
  assert.equal(streamingDisplayText('开始说明。\n```dsm-action\n{"kind":"inspect"}\n```'), '开始说明。')
  assert.equal(streamingDisplayText('普通回答'), '普通回答')
})

check('an application-scoped reply accepts only that application and rejects exec and other apps', () => {
  const appFacts = { ...report.apps[0], availableActions: ['stop', 'restart', 'reload', 'upgrade'] }
  const own = extractActionProposal('重启 nginx。\n```dsm-action\n{"kind":"app_action","app":"nginx","action":"restart"}\n```', { app: appFacts })
  assert.deepEqual(own.proposal, { kind: 'app_action', app: 'nginx', action: 'restart', reason: '' })
  assert.equal(own.text, '重启 nginx。')
  const inspect = extractActionProposal('```dsm-action\n{"kind":"inspect","reason":"刷新"}\n```', { app: appFacts })
  assert.equal(inspect.proposal.kind, 'inspect')
  const exec = extractActionProposal('```dsm-action\n{"kind":"exec","command":"ls"}\n```', { app: appFacts })
  assert.equal(exec.proposal, null)
  assert.equal(exec.invalid, true)
  assert.ok(exec.text.includes('dsm-action'))
  const other = extractActionProposal('```dsm-action\n{"kind":"app_action","app":"web","action":"restart"}\n```', { app: appFacts })
  assert.equal(other.proposal, null)
  assert.equal(other.invalid, true)
  const notAllowed = extractActionProposal('```dsm-action\n{"kind":"app_action","app":"nginx","action":"start"}\n```', { app: appFacts })
  assert.equal(notAllowed.proposal, null)
  assert.equal(notAllowed.invalid, true)
  assert.equal(streamingDisplayText('说明。\n```dsm-action\n{"kind":"exec"', { app: appFacts }), '说明。')
  assert.ok(streamingDisplayText('说明。\n```dsm-action\n{"kind":"exec","command":"ls"}\n```', { app: appFacts }).includes('dsm-action'), 'a complete out-of-scope block stays visible')
})

check('application lookups are parsed, scoped to one application, and stay visible when unusable', () => {
  const es = {
    id: 'docker:es',
    name: 'es',
    source: 'docker',
    state: 'running',
    availableActions: ['stop', 'restart', 'upgrade'],
    maintenance: { composeFile: '/srv/es/docker-compose.yml', composeDir: '/srv/es' },
  }
  const raw = '读取环境变量确认密码。\n```dsm-action\n{"kind":"app_lookup","app":"es","target":"env","filter":"ELASTIC|PASS","reason":"查找密码"}\n```'
  const parsed = extractActionProposal(raw, { app: es })
  assert.deepEqual(parsed.proposal, { kind: 'app_lookup', app: 'es', target: 'env', filter: 'ELASTIC|PASS', reason: '查找密码' })
  assert.equal(parsed.text, '读取环境变量确认密码。')
  assert.equal(parsed.invalid, false)
  const compose = extractActionProposal('```dsm-action\n{"kind":"app_lookup","app":"es","target":"compose"}\n```', { app: es })
  assert.equal(compose.proposal.target, 'compose')
  const unscoped = extractActionProposal('```dsm-action\n{"kind":"app_lookup","app":"es","target":"file","path":"/srv/es/conf/es.yml"}\n```')
  assert.equal(unscoped.proposal.kind, 'app_lookup')
  const otherApp = extractActionProposal('```dsm-action\n{"kind":"app_lookup","app":"web","target":"env"}\n```', { app: es })
  assert.equal(otherApp.proposal, null)
  assert.equal(otherApp.invalid, true)
  assert.ok(otherApp.text.includes('dsm-action'))
  const outside = extractActionProposal('```dsm-action\n{"kind":"app_lookup","app":"es","target":"file","path":"/etc/passwd"}\n```', { app: es })
  assert.equal(outside.proposal, null)
  assert.equal(outside.invalid, true)
  const unsafe = extractActionProposal(`\`\`\`dsm-action\n${JSON.stringify({ kind: 'app_lookup', app: 'es', target: 'env', filter: "a'; rm -rf /" })}\n\`\`\``, { app: es })
  assert.equal(unsafe.proposal, null)
  assert.equal(unsafe.invalid, true)
  const badTarget = extractActionProposal('```dsm-action\n{"kind":"app_lookup","app":"es","target":"all"}\n```', { app: es })
  assert.equal(badTarget.proposal, null)
  assert.equal(badTarget.invalid, true)
  assert.ok(streamingDisplayText('说明。\n```dsm-action\n{"kind":"app_lookup","app":"es"', { app: es }).endsWith('说明。'))
  const scopedPrompt = buildAppChatPrompt(es, report, 'zh').system
  assert.match(scopedPrompt, /app_lookup/, 'the app chat prompt offers the scoped lookup')
  assert.ok(!scopedPrompt.includes('zookeeper'))
})

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log(`\nall ${results.length} checks passed`)
}
