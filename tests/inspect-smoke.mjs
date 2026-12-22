/**
 * Smoke test for the inspection engine: a synthetic remote transcript goes in,
 * a dashboard-ready report comes out. No SSH involved.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/inspect-smoke.mjs
 */
import assert from 'node:assert/strict'
import { buildInspectionReport, classifyApp, INSPECT_CATEGORIES, INSPECT_PRIVILEGED_SCRIPT, INSPECT_SCRIPT } from '../lib/inspect.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Every check code the client is expected to localize. */
const KNOWN_CODES = new Set([
  'system.facts', 'system.systemd', 'system.reboot',
  'resource.load', 'resource.cpu', 'resource.memory', 'resource.swap', 'resource.swap-none',
  'storage.usage', 'storage.inode', 'storage.readonly', 'storage.healthy',
  'network.listen', 'network.estab',
  'service.failed', 'service.failed-ok', 'service.zombie',
  'security.ssh-root', 'security.ssh-root-ok', 'security.ssh-password', 'security.firewall', 'security.firewall-ok', 'security.firewall-unknown', 'security.sessions',
  'time.ntp', 'time.ntp-ok', 'time.ntp-unknown',
  'app.memory-high', 'app.cpu-high', 'port.exposed',
])

const TROUBLED = `###hostname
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
SwapTotal:             0 kB
SwapFree:              0 kB
###disk
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/nvme0n1p2   102687672  41234567  56190456      43% /
/dev/nvme0n1p3     1048576    1000000        0      96% /data
###inode
Filesystem       Inodes  IUsed   IFree IUse% Mounted on
/dev/nvme0n1p2 25600000 900000 24700000    4% /
/dev/nvme0n1p4  1000000 920000     80000   92% /var
###rofs
/snap/core/1234
###users
2
###date
2026-12-08T12:55:00Z
###cpustat
cpu  123456 200 34567 987654 4321 0 1234 0 0 0
###cpustat2
cpu  123756 200 34587 988154 4321 0 1234 0 0 0
###systemd
degraded
###failed
nginx.service loaded failed failed A high performance web server
cron.service loaded failed failed Regular background program processing
###zombie
3
###listen
12
###estab
34
###sshd
PermitRootLogin yes
PasswordAuthentication yes
###firewall
###reboot
no
###timesync
               Local time: Mon 2026-12-08 20:55:00 CST
           System clock synchronized: yes
###ports
LISTEN 0      128          0.0.0.0:22            0.0.0.0:*
LISTEN 0      128        127.0.0.1:8000          0.0.0.0:*
LISTEN 0      128          0.0.0.0:443           0.0.0.0:*
###appbase
1700000000
###appmeta
fail2ban.service|fail2ban|1703000800|dpkg:optional|1.0.2-3ubuntu0.1
nginx.service|nginx|1703000000|dpkg:optional|1.24.0-2ubuntu7
api-gateway.service|api-gateway|1703000500|dpkg:optional|2.3.1
elastic.service|elastic|1703000600|dpkg:optional|8.1.0
systemd-logind.service|systemd|1700000100|dpkg:required|255.4-1ubuntu8
pmie.service|pcp|1786968490|dpkg:optional|6.2.0
example-agent.service|pcp|1703000900|dpkg:optional|6.2.0
vendor-agent.service|vendor-agent|1700000050|dpkg:optional|1.0.0
###pkgmgr
apt-get
###services
fail2ban.service loaded active running Fail2ban Service
example-agent.service loaded active running Vendor monitoring agent
vendor-agent.service loaded active running Vendor support agent
pmie.service loaded active running Performance Metrics Inference Engine
systemd-logind.service loaded active running User Login Management
nginx.service loaded active running A high performance web server
api-gateway.service loaded active running API gateway
elastic.service loaded active running Elasticsearch
broken.service loaded failed failed Broken demo unit
###servicecmd
UNIT nginx.service
PATH /lib/systemd/system/nginx.service
ACTIVE Mon 2026-12-08 20:55:00 CST
EXEC /usr/sbin/nginx -g daemon on;
RELOAD /usr/sbin/nginx -s reload
STOP /usr/sbin/nginx -s stop
UNIT api-gateway.service
PATH /etc/systemd/system/api-gateway.service
ACTIVE Mon 2026-12-08 21:30:00 CST
EXEC /opt/api/gateway --port 8080
RELOAD
STOP
UNIT elastic.service
PATH /etc/systemd/system/elastic.service
ACTIVE Mon 2026-12-08 10:00:00 CST
EXEC /opt/elastic/bin/elasticsearch
RELOAD
STOP
UNIT broken.service
PATH /etc/systemd/system/broken.service
ACTIVE
EXEC /opt/broken/run
RELOAD
STOP
UNIT systemd-logind.service
PATH /usr/lib/systemd/system/systemd-logind.service
ACTIVE Mon 2026-12-08 09:00:00 CST
EXEC /usr/lib/systemd/systemd-logind
RELOAD
STOP
UNIT pmie.service
PATH /usr/lib/systemd/system/pmie.service
ACTIVE Mon 2026-12-08 08:00:00 CST
EXEC /usr/libexec/pcp/bin/pmie -T -s 120
RELOAD
STOP
UNIT fail2ban.service
PATH /lib/systemd/system/fail2ban.service
ACTIVE Tue 2026-12-09 06:36:00 CST
EXEC /usr/bin/python3 /usr/bin/fail2ban-server -xf start
RELOAD /usr/bin/fail2ban-client reload
STOP /usr/bin/fail2ban-client stop
###unitmem
nginx.service 104857600
api-gateway.service 524288000
elastic.service 8000000000
###unitcpu1
nginx.service 1000000
api-gateway.service 2000000
elastic.service 500000
###unitcpu2
nginx.service 1500000
api-gateway.service 5000000
elastic.service 550000
###pkgver
nginx.service|nginx|1.24.0-2ubuntu7|optional
api-gateway.service|api-gateway|2.3.1|optional
systemd-logind.service|systemd|255.4-1ubuntu8|required
###dockerps
web|nginx:1.27|Up 3 days (healthy)|0.0.0.0:8080->80/tcp
db|postgres:16|Exited (0) 2 hours ago|
###dockerstats
web|0.40%|52MiB / 1.9GiB
###dockerinspect
/web|/srv/web/docker-compose.yml|/srv/web|docker-entrypoint.sh nginx
/db|/srv/db/docker-compose.yml|/srv/db|postgres
###cron
0 4 * * * /usr/sbin/nginx -s reload
###fwconfig
FILE /etc/ufw/ufw.conf
Status: active
To                         Action      From
--                         ------      ----
22/tcp                     ALLOW       Anywhere###end
`

const HEALTHY = `###hostname
web-02
###uname
Linux 6.8.0-45-generic x86_64
###os
PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"
###uptime
90000.0 400000.0
 20:55:00 up 1 day,  1:00,  1 user,  load average: 0.10, 0.20, 0.30
###loadavg
0.10 0.20 0.30 1/200 4000
###nproc
4
###meminfo
MemTotal:        8000000 kB
MemFree:         4000000 kB
MemAvailable:    5000000 kB
SwapTotal:       2000000 kB
SwapFree:        2000000 kB
###disk
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/sda1        50000000  5000000  42500000      11% /
###inode
Filesystem       Inodes  IUsed   IFree IUse% Mounted on
/dev/sda1       3000000 100000 2900000    4% /
###rofs
###users
1
###date
2026-12-08T12:55:00Z
###cpustat
cpu  1000 0 500 9000 0 0 0 0 0 0
###cpustat2
cpu  1100 0 560 9200 0 0 0 0 0 0
###systemd
running
###failed
###zombie
0
###listen
4
###estab
5
###sshd
PermitRootLogin no
PasswordAuthentication no
###firewall
Status: active
###reboot
no
###timesync
           System clock synchronized: yes
###end
`

const now = Date.now()
const troubled = buildInspectionReport({ serverId: 's1', output: TROUBLED, startedAt: now, finishedAt: now + 1200 })

check('a troubled host summarizes as critical', () => {
  assert.equal(troubled.status, 'critical')
  assert.ok(troubled.counts.critical >= 1)
  assert.ok(troubled.counts.warn >= 2)
  assert.equal(troubled.durationMs, 1200)
  assert.equal(troubled.serverId, 's1')
})

check('facts come from the probe sections', () => {
  assert.equal(troubled.facts.hostname, 'web-01')
  assert.equal(troubled.facts.os, 'Ubuntu 24.04.1 LTS')
  assert.equal(troubled.facts.kernel, 'Linux 6.8.0-45-generic x86_64')
  assert.equal(troubled.facts.cpuCount, 8)
})

check('full disks are reported with mount and sizes', () => {
  const full = troubled.checks.find((entry) => entry.code === 'storage.usage' && entry.params.mount === '/data')
  assert.ok(full, 'the nearly-full mount produced a check')
  assert.equal(full.severity, 'critical')
  assert.equal(full.params.percent, 96)
  assert.ok(String(full.params.total).length > 0)
  const healthy = troubled.checks.find((entry) => entry.code === 'storage.healthy')
  assert.equal(healthy, undefined, 'no healthy-storage line while a disk is full')
})

check('inode pressure is its own check', () => {
  const inode = troubled.checks.find((entry) => entry.code === 'storage.inode')
  assert.ok(inode)
  assert.equal(inode.params.mount, '/var')
  assert.equal(inode.severity, 'warn')
})

check('snap mounts are not reported as read-only problems', () => {
  assert.equal(troubled.checks.some((entry) => entry.code === 'storage.readonly'), false)
})

check('degraded systemd and failed units are separate findings', () => {
  const systemd = troubled.checks.find((entry) => entry.code === 'system.systemd')
  assert.equal(systemd.severity, 'warn')
  const units = troubled.checks.find((entry) => entry.code === 'service.failed')
  assert.equal(units.severity, 'warn')
  assert.equal(units.params.count, 2)
  assert.match(String(units.params.units), /nginx\.service/)
})

check('resources use per-core load and memory thresholds', () => {
  const load = troubled.checks.find((entry) => entry.code === 'resource.load')
  assert.equal(load.severity, 'ok', '0.42 across 8 cores is fine')
  const memory = troubled.checks.find((entry) => entry.code === 'resource.memory')
  assert.equal(memory.severity, 'ok')
  const swap = troubled.checks.find((entry) => entry.code === 'resource.swap-none')
  assert.ok(swap, 'no swap is reported as informational')
})

check('security and network findings are present', () => {
  const root = troubled.checks.find((entry) => entry.code === 'security.ssh-root')
  assert.equal(root.severity, 'warn', 'PermitRootLogin yes is a warning')
  assert.equal(troubled.checks.find((entry) => entry.code === 'security.ssh-password').severity, 'info')
  assert.equal(troubled.checks.find((entry) => entry.code === 'security.firewall-unknown').severity, 'info')
  assert.equal(troubled.checks.find((entry) => entry.code === 'network.listen').params.count, 12)
  assert.equal(troubled.checks.find((entry) => entry.code === 'service.zombie').params.count, 3)
})

check('categories are ordered and summarized', () => {
  assert.deepEqual(troubled.categories.map((entry) => entry.id), INSPECT_CATEGORIES.filter((id) => troubled.categories.some((entry) => entry.id === id)))
  const storage = troubled.categories.find((entry) => entry.id === 'storage')
  assert.equal(storage.status, 'critical')
  assert.ok(storage.problems >= 2)
  const system = troubled.categories.find((entry) => entry.id === 'system')
  assert.equal(system.status, 'warn')
})

check('every emitted code is one the client knows', () => {
  for (const entry of troubled.checks) {
    assert.ok(KNOWN_CODES.has(entry.code), `unknown check code: ${entry.code}`)
  }
})

const healthy = buildInspectionReport({ serverId: 's2', output: HEALTHY, startedAt: now, finishedAt: now + 800 })

check('a healthy host summarizes as ok', () => {
  assert.equal(healthy.status, 'ok')
  assert.equal(healthy.counts.warn, 0)
  assert.equal(healthy.counts.critical, 0)
})

check('healthy hosts still show what was verified', () => {
  const codes = healthy.checks.map((entry) => entry.code)
  for (const expected of ['storage.healthy', 'system.systemd', 'service.failed-ok', 'security.firewall-ok', 'time.ntp-ok', 'resource.swap', 'security.ssh-root-ok']) {
    assert.ok(codes.includes(expected), `healthy report includes ${expected}`)
  }
  assert.equal(healthy.checks.find((entry) => entry.code === 'storage.healthy').params.count, 1)
  assert.equal(healthy.checks.find((entry) => entry.code === 'security.firewall-ok').severity, 'ok')
  assert.equal(healthy.checks.find((entry) => entry.code === 'resource.swap').severity, 'ok')
})

check('reboot-required is a standalone finding', () => {
  const withReboot = buildInspectionReport({
    serverId: 's3',
    output: TROUBLED.replace('###reboot\nno', '###reboot\nyes'),
    startedAt: now,
    finishedAt: now + 100,
  })
  const reboot = withReboot.checks.find((entry) => entry.code === 'system.reboot')
  assert.ok(reboot)
  assert.equal(reboot.severity, 'warn')
})

check('applications are discovered with resources and maintenance', () => {
  assert.equal(troubled.apps.length, 11, 'nine services and two containers')
  assert.deepEqual(troubled.apps.slice(0, 2).map((app) => app.name), ['elastic', 'api-gateway'])
  const nginx = troubled.apps.find((app) => app.name === 'nginx')
  assert.equal(nginx.source, 'systemd')
  assert.equal(nginx.status, 'running')
  assert.equal(nginx.memoryBytes, 104857600)
  assert.equal(nginx.cpuPercent, 50)
  assert.equal(nginx.maintenance.unitPath, '/lib/systemd/system/nginx.service')
  assert.equal(nginx.maintenance.reload, '/usr/sbin/nginx -s reload')
  assert.ok(nginx.maintenance.cron.some((line) => line.includes('nginx -s reload')), 'cron maintenance is attached')
  const web = troubled.apps.find((app) => app.name === 'web')
  assert.equal(web.source, 'docker')
  assert.equal(web.maintenance.composeFile, '/srv/web/docker-compose.yml')
  assert.deepEqual(web.ports, ['0.0.0.0:8080->80/tcp'])
})

check('applications carry state, version, start time, and actions', () => {
  assert.equal(troubled.packageManager, 'apt-get')
  assert.equal(troubled.baseInstalledAt, 1700000000)
  const byName = (name) => troubled.apps.find((app) => app.name === name)
  const nginx = byName('nginx')
  assert.equal(nginx.state, 'running')
  assert.equal(nginx.version, '1.24.0-2ubuntu7')
  assert.equal(nginx.packageName, 'nginx')
  assert.match(nginx.maintenance.since, /2026-12-08/)
  assert.deepEqual(nginx.availableActions, ['stop', 'restart', 'reload', 'upgrade'])

  const broken = byName('broken')
  assert.ok(broken, 'a failed unit is listed so it can be started')
  assert.equal(broken.state, 'failed')
  assert.deepEqual(broken.availableActions, ['start'], 'no package means no upgrade action')

  const web = byName('web')
  assert.equal(web.state, 'running')
  assert.equal(web.version, '1.27')
  assert.equal(web.maintenance.composeDir, '/srv/web')
  assert.deepEqual(web.availableActions, ['stop', 'restart', 'upgrade'])

  const db = byName('db')
  assert.equal(db.state, 'stopped', 'an exited container is listed so it can be started')
  assert.equal(db.maintenance.composeFile, '/srv/db/docker-compose.yml')
  assert.deepEqual(db.availableActions, ['start', 'upgrade'])
})

check('applications are split into system components and user applications', () => {
  const byName = (name) => troubled.apps.find((app) => app.name === name)
  const journald = byName('systemd-logind')
  assert.equal(journald.kind, 'system')
  assert.equal(journald.kindReason, 'core-unit')
  assert.equal(byName('nginx').kind, 'user')
  assert.equal(byName('nginx').kindReason, 'installed-package')
  assert.equal(byName('elastic').kind, 'user')
  assert.equal(byName('elastic').kindReason, 'admin-unit')
  assert.equal(byName('broken').kind, 'user')
  assert.equal(byName('broken').kindReason, 'admin-unit')
  const pmie = byName('pmie')
  assert.ok(pmie, 'the later-installed monitoring daemon is listed')
  assert.equal(pmie.packageName, 'pcp', 'the owner package comes from the unit file, not the unit name')
  assert.equal(pmie.kind, 'component', 'an upgraded image agent is a system component, not a user application')
  assert.equal(pmie.kindReason, 'installed-component')
  assert.equal(byName('example-agent').kind, 'component', 'a later-installed system package is a component whatever its unit is called')
  assert.equal(byName('example-agent').kindReason, 'installed-component')
  assert.equal(byName('vendor-agent').kind, 'system', 'an unrecognised package from the image is system')
  assert.equal(byName('vendor-agent').kindReason, 'base-image')
  const fail2ban = byName('fail2ban')
  assert.ok(fail2ban, 'a security daemon is listed')
  assert.equal(fail2ban.kind, 'component', 'a later-installed security daemon is a system component, not a user application')
  assert.equal(fail2ban.kindReason, 'installed-component')
  assert.equal(byName('web').kind, 'user')
  assert.equal(byName('web').kindReason, 'container')
  assert.deepEqual(troubled.appsSummary, { total: 11, system: 2, component: 3, user: 6 })
})
check('OS base names and vendor agents survive package upgrades', () => {
  const base = 1700000000
  const later = base + 30 * 24 * 60 * 60
  const app = (unit, unitPath, extra = {}) => ({ source: 'systemd', maintenance: { unit, unitPath, exec: `/${unit}` }, ...extra })
  // Upgraded OS packages keep their base role instead of becoming components or user apps.
  for (const [unit, unitPath, packageName] of [
    ['ssh.service', '/usr/lib/systemd/system/ssh.service', 'openssh-server'],
    ['rsyslog.service', '/usr/lib/systemd/system/rsyslog.service', 'rsyslog'],
    ['chrony.service', '/usr/lib/systemd/system/chrony.service', 'chrony'],
    ['polkit.service', '/usr/lib/systemd/system/polkit.service', 'polkitd'],
    ['dbus-broker.service', '/usr/lib/systemd/system/dbus-broker.service', 'dbus-broker'],
    ['snapd.service', '/usr/lib/systemd/system/snapd.service', 'snapd'],
    ['multipathd.service', '/usr/lib/systemd/system/multipathd.service', ''],
    ['udisks2.service', '/usr/lib/systemd/system/udisks2.service', ''],
    ['upower.service', '/usr/lib/systemd/system/upower.service', ''],
    ['systemd-udevd.service', '/usr/lib/systemd/system/systemd-udevd.service', ''],
    ['systemd-timedated.service', '/usr/lib/systemd/system/systemd-timedated.service', ''],
    ['networkd-dispatcher.service', '/usr/lib/systemd/system/networkd-dispatcher.service', 'networkd-dispatcher'],
    ['acpid.service', '/usr/lib/systemd/system/acpid.service', 'acpid'],
    ['user@1000.service', '/usr/lib/systemd/system/user@.service', ''],
    ['getty@tty1.service', '/usr/lib/systemd/system/getty@.service', 'systemd'],
  ]) {
    const verdict = classifyApp(app(unit, unitPath, { packageName, installedAt: later, packagePriority: 'optional' }), base)
    assert.deepEqual(verdict, { kind: 'system', reason: 'core-unit' }, `${unit} stays an OS system service`)
  }
  // Snap units live under /etc but belong to the OS (printing).
  for (const unit of ['snap.cups.cupsd.service', 'snap.cups.cups-browsed.service']) {
    assert.deepEqual(classifyApp(app(unit, `/etc/systemd/system/${unit}`), base), { kind: 'system', reason: 'core-unit' }, `${unit} is a system service`)
  }
  // Tencent Cloud agents are system components even though their units live under /etc or /usr/local.
  const tat = {
    source: 'systemd',
    maintenance: {
      unit: 'tat_agent.service',
      unitPath: '/etc/systemd/system/tat_agent.service',
      exec: '/usr/local/qcloud/tat_agent/tat_agent',
    },
  }
  assert.deepEqual(classifyApp(tat, base), { kind: 'component', reason: 'installed-component' })
  const tatByPath = {
    source: 'systemd',
    maintenance: {
      unit: 'cloud-helper.service',
      unitPath: '/usr/lib/systemd/system/cloud-helper.service',
      exec: '/usr/local/qcloud/helper/daemon',
    },
  }
  assert.deepEqual(classifyApp(tatByPath, base), { kind: 'component', reason: 'installed-component' })
  // A genuinely administrator-written app is still a user application.
  const dashboard = {
    source: 'systemd',
    maintenance: {
      unit: 'demo-dashboard.service',
      unitPath: '/etc/systemd/system/demo-dashboard.service',
      exec: '/opt/demo-dashboard/start',
    },
  }
  assert.deepEqual(classifyApp(dashboard, base), { kind: 'user', reason: 'admin-unit' })
  // Monitoring and security agents stay components when installed after the base image.
  assert.deepEqual(classifyApp(app('pmie.service', '/usr/lib/systemd/system/pmie.service', { packageName: 'pcp', installedAt: later, packagePriority: 'optional' }), base), { kind: 'component', reason: 'installed-component' })
  assert.deepEqual(classifyApp(app('fail2ban.service', '/lib/systemd/system/fail2ban.service', { packageName: 'fail2ban', installedAt: later, packagePriority: 'optional' }), base), { kind: 'component', reason: 'installed-component' })
})
check('running applications sort before stopped ones', () => {
  const states = troubled.apps.map((app) => app.state)
  const firstStopped = states.findIndex((state) => state !== 'running')
  assert.ok(firstStopped > 0, 'at least one running application comes first')
  assert.equal(states.slice(firstStopped).every((state) => state !== 'running'), true, 'stopped applications follow')
})
check('application resource findings are raised', () => {
  const memory = troubled.checks.find((entry) => entry.code === 'app.memory-high')
  assert.ok(memory, 'the memory-heavy application is reported')
  assert.equal(memory.params.name, 'elastic')
  assert.ok(memory.params.percent > 30)
  const cpu = troubled.checks.find((entry) => entry.code === 'app.cpu-high')
  assert.ok(cpu, 'the CPU-heavy application is reported')
  assert.equal(cpu.params.name, 'api-gateway')
  assert.equal(cpu.params.percent, 300)
})

check('listening ports separate public from local', () => {
  const ports = new Map(troubled.ports.map((entry) => [entry.port, entry]))
  assert.equal(ports.get(22).exposed, true)
  assert.equal(ports.get(443).exposed, true)
  assert.equal(ports.get(8000).exposed, false)
  assert.equal(troubled.checks.some((entry) => entry.code === 'port.exposed'), false, 'an active firewall means no exposure warning')
})

check('firewall state and rules are captured', () => {
  assert.equal(troubled.firewall.state, 'active')
  assert.deepEqual(troubled.firewall.engines, ['ufw'])
  assert.equal(troubled.firewall.privileged, true)
  assert.ok(troubled.firewall.rules.some((line) => line.includes('ALLOW')))
  assert.ok(troubled.firewall.files.includes('/etc/ufw/ufw.conf'))
})

check('exposed ports warn when no firewall is active', () => {
  const open = buildInspectionReport({
    serverId: 's5',
    output: TROUBLED.replace('###firewall\n###reboot', '###firewall\nStatus: inactive\n###reboot'),
    startedAt: now,
    finishedAt: now + 10,
  })
  const exposure = open.checks.find((entry) => entry.code === 'port.exposed')
  assert.ok(exposure, 'the exposure finding exists')
  assert.equal(exposure.severity, 'warn')
  assert.equal(exposure.params.count, 2)
})

check('a missing transcript degrades instead of throwing', () => {
  const empty = buildInspectionReport({ serverId: 's4', output: '', startedAt: now, finishedAt: now + 5 })
  assert.ok(empty.checks.length >= 1, 'at least the facts line survives')
  assert.equal(empty.checks[0].code, 'system.facts')
  assert.equal(empty.status, 'ok', 'a transcript with no facts raises no alarms')
  assert.equal(empty.counts.warn, 0)
  assert.equal(empty.counts.critical, 0)
})

check('the privileged probe covers firewall and ports and its sections override the user view', () => {
  for (const section of ['###firewall', '###fwconfig', '###ports', '###listen', '###end']) {
    assert.ok(INSPECT_PRIVILEGED_SCRIPT.includes(section), `the privileged script emits ${section}`)
  }
  assert.ok(INSPECT_SCRIPT.includes('###fwconfig') && INSPECT_SCRIPT.includes('###ports'), 'the main script still runs the unprivileged probes')
  // Appending the privileged output after the user output lets splitSections
  // replace the firewall/port sections with the root view.
  const combined = [
    '###firewall',
    '###fwconfig',
    'FILE /etc/ufw/ufw.conf',
    'Status: active',
    'To                         Action      From',
    '--                         ------      ----',
    '8000/tcp                   ALLOW       Anywhere',
    '###ports',
    'LISTEN 0      128        127.0.0.1:8000          0.0.0.0:*',
    '###end',
    '###firewall',
    '###fwconfig',
    'FILE /etc/ufw/ufw.conf',
    'Status: active',
    'To                         Action      From',
    '--                         ------      ----',
    '22/tcp                     ALLOW       Anywhere',
    '443/tcp                    ALLOW       Anywhere',
    '###ports',
    'LISTEN 0      128          0.0.0.0:22            0.0.0.0:*',
    'LISTEN 0      128          0.0.0.0:443           0.0.0.0:*',
    '###listen',
    '2',
    '###end',
  ].join('\n')
  const report = buildInspectionReport({ serverId: 's1', output: combined, startedAt: 1, finishedAt: 2 })
  assert.equal(report.firewall.state, 'active')
  assert.equal(report.firewall.privileged, true)
  assert.ok(report.firewall.rules.some((line) => line.includes('22/tcp')))
  assert.equal(report.ports.some((entry) => entry.port === 443), true)
  assert.equal(report.ports.some((entry) => entry.port === 8000), false, 'the root port view replaces the user view')
})

console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log(`\nall ${results.length} checks passed`)
}
