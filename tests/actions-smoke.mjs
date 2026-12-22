/**
 * Smoke test for the application action commands: the exact shell lines the
 * panel may run, and the refusal paths. No SSH, no server.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/actions-smoke.mjs
 */
import assert from 'node:assert/strict'
import { buildAppAction, buildAppLookup, shellQuote } from '../lib/actions.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const service = (overrides = {}) => ({
  id: 'systemd:nginx.service',
  name: 'nginx',
  source: 'systemd',
  state: 'running',
  maintenance: {
    unit: 'nginx.service',
    unitPath: '/lib/systemd/system/nginx.service',
    exec: '/usr/sbin/nginx -g daemon on;',
    reload: '/usr/sbin/nginx -s reload',
    stop: '/usr/sbin/nginx -s stop',
    since: 'Mon 2026-12-08 20:55:00 CST',
  },
  packageName: 'nginx',
  version: '1.24.0-2ubuntu7',
  ...overrides,
})

const container = (overrides = {}) => ({
  id: 'docker:web',
  name: 'web',
  source: 'docker',
  state: 'running',
  maintenance: {
    composeFile: '/srv/web/docker-compose.yml',
    composeDir: '/srv/web',
    command: 'docker-entrypoint.sh nginx',
    status: 'Up 3 days (healthy)',
  },
  ...overrides,
})

check('systemd lifecycle actions run through passwordless sudo', () => {
  assert.equal(buildAppAction(service({ state: 'stopped' }), 'start', 'apt-get').command, "sudo -n systemctl start 'nginx.service'")
  assert.equal(buildAppAction(service(), 'stop', 'apt-get').command, "sudo -n systemctl stop 'nginx.service'")
  assert.equal(buildAppAction(service(), 'restart', 'apt-get').command, "sudo -n systemctl restart 'nginx.service'")
  assert.equal(buildAppAction(service(), 'reload', 'apt-get').command, "sudo -n systemctl reload 'nginx.service'")
})

check('reload is refused when the unit has no ExecReload', () => {
  const app = service({ maintenance: { ...service().maintenance, reload: '' } })
  assert.throws(() => buildAppAction(app, 'reload', 'apt-get'), (error) => error.code === 'unsupported-action')
})

check('a failed unit can only be started', () => {
  const app = service({ state: 'failed' })
  assert.equal(buildAppAction(app, 'start', 'apt-get').command, "sudo -n systemctl start 'nginx.service'")
  assert.throws(() => buildAppAction(app, 'stop', 'apt-get'), (error) => error.code === 'unsupported-action')
})

check('package upgrades use the detected package manager', () => {
  assert.equal(
    buildAppAction(service(), 'upgrade', 'apt-get').command,
    "sudo -n apt-get install --only-upgrade -y 'nginx'",
  )
  assert.equal(buildAppAction(service(), 'upgrade', 'dnf').command, "sudo -n dnf -y upgrade 'nginx'")
  assert.equal(buildAppAction(service(), 'upgrade', 'yum').command, "sudo -n yum -y update 'nginx'")
  assert.equal(buildAppAction(service(), 'upgrade', 'apk').command, "sudo -n apk add --upgrade 'nginx'")
  assert.equal(buildAppAction(service(), 'upgrade', 'zypper').command, "sudo -n zypper --non-interactive update 'nginx'")
  assert.ok(buildAppAction(service(), 'upgrade', 'apt-get').timeoutMs >= 300_000, 'upgrades get a long timeout')
})

check('upgrade is refused without a package or a manager', () => {
  const noPackage = service({ packageName: null })
  assert.throws(() => buildAppAction(noPackage, 'upgrade', 'apt-get'), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppAction(service(), 'upgrade', null), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppAction(service(), 'upgrade', 'portage'), (error) => error.code === 'unsupported-action')
})

check('container lifecycle prefers the docker group and falls back to sudo', () => {
  assert.equal(buildAppAction(container({ state: 'stopped' }), 'start', null).command, "docker start 'web' || sudo -n docker start 'web'")
  assert.equal(buildAppAction(container(), 'stop', null).command, "docker stop 'web' || sudo -n docker stop 'web'")
  assert.equal(buildAppAction(container(), 'restart', null).command, "docker restart 'web' || sudo -n docker restart 'web'")
})

check('container upgrade pulls and recreates the compose project', () => {
  const { command, timeoutMs } = buildAppAction(container(), 'upgrade', null)
  assert.match(command, /^cd '\/srv\/web' && \(docker compose pull && docker compose up -d\)/)
  assert.match(command, /sudo -n docker compose pull/)
  assert.ok(timeoutMs >= 600_000, 'a compose upgrade may pull images')
})

check('container upgrade falls back to the compose file directory', () => {
  const app = container({ maintenance: { ...container().maintenance, composeDir: '' } })
  assert.match(buildAppAction(app, 'upgrade', null).command, /^cd '\/srv\/web' &&/)
})

check('a container without compose cannot be upgraded', () => {
  const app = container({ maintenance: { composeDir: '', composeFile: '' } })
  assert.throws(() => buildAppAction(app, 'upgrade', null), (error) => error.code === 'unsupported-action')
})

check('unknown applications and actions are refused', () => {
  assert.throws(() => buildAppAction(null, 'start', 'apt-get'), (error) => error.code === 'unknown-app')
  assert.throws(() => buildAppAction(service(), 'reboot', 'apt-get'), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppAction(service(), '', 'apt-get'), (error) => error.code === 'unsupported-action')
  assert.throws(
    () => buildAppAction({ id: 'x', name: 'x', source: 'weird', state: 'running', maintenance: {} }, 'start', null),
    (error) => error.code === 'unsupported-action',
  )
})

check('values are single-quoted for the remote shell', () => {
  assert.equal(shellQuote('nginx.service'), "'nginx.service'")
  assert.equal(shellQuote("it's"), `'it'\\''s'`)
  assert.equal(shellQuote('/srv/my app'), "'/srv/my app'")
  const app = service({ maintenance: { ...service().maintenance, unit: "we'ird.service" } })
  assert.equal(buildAppAction(app, 'stop', 'apt-get').command, `sudo -n systemctl stop 'we'\\''ird.service'`)
})

const lookupContainer = (overrides = {}) => ({
  id: 'docker:es',
  name: 'es',
  source: 'docker',
  state: 'running',
  maintenance: { composeFile: '/srv/es/docker-compose.yml', composeDir: '/srv/es' },
  ...overrides,
})

check('application lookups build read-only commands from the application facts', () => {
  const env = buildAppLookup(lookupContainer(), { app: 'es', target: 'env', filter: 'ELASTIC|PASS' })
  assert.match(env.command, /docker inspect 'es' --format '\{\{range \.Config\.Env\}\}/)
  assert.match(env.command, /grep -Ei 'ELASTIC\|PASS'/)
  assert.match(env.command, /sudo -n docker inspect 'es'/, 'a failed direct docker inspect falls back to sudo')
  const plain = buildAppLookup(lookupContainer(), { app: 'es', target: 'env' })
  assert.ok(!plain.command.includes('grep'), 'no filter means no grep')
  const compose = buildAppLookup(lookupContainer(), { app: 'es', target: 'compose' })
  assert.match(compose.command, /cat '\/srv\/es\/docker-compose\.yml'/)
  assert.match(compose.command, /cat '\/srv\/es\/\.env'/)
  const mounts = buildAppLookup(lookupContainer(), { app: 'es', target: 'mounts' })
  assert.match(mounts.command, /\{\{json \.Mounts\}\}/)
  const file = buildAppLookup(lookupContainer(), { app: 'es', target: 'file', path: '/srv/es/config/elasticsearch.yml', filter: 'password' })
  assert.match(file.command, /cat '\/srv\/es\/config\/elasticsearch\.yml'/)
  assert.match(file.command, /grep -Ei 'password'/)
  const svc = service({ name: 'nginx', maintenance: { ...service().maintenance, unit: 'nginx.service', unitPath: '/lib/systemd/system/nginx.service' } })
  const unitEnv = buildAppLookup(svc, { app: 'nginx', target: 'env' })
  assert.match(unitEnv.command, /systemctl show 'nginx\.service' -p Environment -p EnvironmentFiles/)
  assert.match(unitEnv.command, /cat '\/lib\/systemd\/system\/nginx\.service'/)
  const unit = buildAppLookup(svc, { app: 'nginx', target: 'unit' })
  assert.match(unit.command, /systemctl show 'nginx\.service'/)
})

check('application lookups refuse out-of-scope files and unsafe filters', () => {
  assert.throws(() => buildAppLookup(lookupContainer(), { app: 'es', target: 'file', path: '/etc/shadow' }), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppLookup(lookupContainer(), { app: 'es', target: 'file', path: '/srv/es/../other/x' }), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppLookup(lookupContainer(), { app: 'es', target: 'env', filter: "PASS'; rm -rf /" }), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppLookup(lookupContainer(), { app: 'es', target: 'compose', filter: 'a\nb' }), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppLookup(service(), { app: 'nginx', target: 'mounts' }), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppLookup(lookupContainer(), { app: 'es', target: 'unit' }), (error) => error.code === 'unsupported-action')
  assert.throws(() => buildAppLookup(lookupContainer(), { app: 'es', target: 'nope' }), (error) => error.code === 'unsupported-action')
})

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log(`\nall ${results.length} checks passed`)
}
