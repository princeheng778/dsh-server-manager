/**
 * Server inspection: one remote script collects the facts, and this module turns
 * them into checks with a severity, grouped for the dashboard.
 *
 * The Host decides *what* is wrong and how bad it is; it never writes
 * user-facing prose. Every check carries a stable `code` and structured
 * `params`, and the browser half localizes both.
 */
import { parseSystemReport } from './ssh.js'

/** Categories, in dashboard order. */
export const INSPECT_CATEGORIES = ['system', 'resource', 'application', 'storage', 'network', 'service', 'security', 'time']

/** Severity ranking; higher wins when a category or the run is summarized. */
const RANK = { ok: 0, info: 1, warn: 2, critical: 3 }

/**
 * One bounded, read-only collection pass.
 *
 * The first sections deliberately reuse the health probe's names, so one
 * successful inspection also refreshes the overview metrics. The later
 * sections describe the applications themselves: running units with their
 * cgroup resources and service commands, containers with their compose files,
 * scheduled maintenance, listening ports, and firewall rules.
 */
/**
 * Firewall and listening-port probes. They run once as the login user and again
 * as root when a sudo password is configured, so rules and port state are complete.
 */
const LISTEN_PROBE = `echo "###listen"; (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | tail -n +2 | wc -l`
const FIREWALL_PROBE = `echo "###firewall"; (command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | head -n 2); (command -v firewall-cmd >/dev/null 2>&1 && echo "firewalld=$(firewall-cmd --state 2>/dev/null)")`
const FWCONFIG_PROBE = `echo "###fwconfig"; for f in /etc/ufw/ufw.conf /etc/firewalld/firewalld.conf /etc/nftables.conf /etc/iptables/rules.v4 /etc/sysconfig/iptables; do [ -r "$f" ] && echo "FILE $f"; done; (command -v ufw >/dev/null 2>&1 && ufw status 2>&1 | head -n 30); (command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --list-all 2>&1 | head -n 30); (command -v nft >/dev/null 2>&1 && nft list ruleset 2>&1 | head -n 40); (command -v iptables >/dev/null 2>&1 && iptables -S 2>&1 | head -n 40)`
const PORTS_PROBE = `echo "###ports"; (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | tail -n +2 | head -n 60`
/** The privileged subset of the inspection: firewall and port state as root. */
export const INSPECT_PRIVILEGED_SCRIPT = `${FIREWALL_PROBE}\n${FWCONFIG_PROBE}\n${PORTS_PROBE}\n${LISTEN_PROBE}\necho "###end"`

export const INSPECT_SCRIPT = `echo "###hostname"; hostname 2>/dev/null || uname -n 2>/dev/null
echo "###uname"; uname -srm 2>/dev/null
echo "###os"; grep -E '^PRETTY_NAME=' /etc/os-release 2>/dev/null | head -n 1
echo "###uptime"; cat /proc/uptime 2>/dev/null; uptime 2>/dev/null
echo "###loadavg"; cat /proc/loadavg 2>/dev/null
echo "###nproc"; nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null
echo "###meminfo"; head -n 25 /proc/meminfo 2>/dev/null
echo "###disk"; df -kP 2>/dev/null | head -n 40
echo "###inode"; df -iP 2>/dev/null | head -n 40
echo "###rofs"; awk '$4 ~ /(^|,)ro(,|$)/ { print $2 }' /proc/mounts 2>/dev/null | head -n 12
echo "###users"; who 2>/dev/null | wc -l
echo "###date"; date -u "+%Y-%m-%dT%H:%M:%SZ" 2>/dev/null
echo "###cpustat"; grep -E '^cpu ' /proc/stat 2>/dev/null
sleep 0.3
echo "###cpustat2"; grep -E '^cpu ' /proc/stat 2>/dev/null
echo "###systemd"; systemctl is-system-running 2>/dev/null
echo "###failed"; systemctl --failed --no-legend --no-pager 2>/dev/null | head -n 20
echo "###zombie"; ps -eo stat= 2>/dev/null | grep -c "^Z"
${LISTEN_PROBE}
echo "###estab"; (ss -tan 2>/dev/null || netstat -tan 2>/dev/null) | grep -c "ESTAB"
echo "###sshd"; grep -Ei "^[[:space:]]*(PermitRootLogin|PasswordAuthentication)[[:space:]]" /etc/ssh/sshd_config 2>/dev/null | head -n 4
${FIREWALL_PROBE}
echo "###reboot"; [ -e /var/run/reboot-required ] && echo yes || echo no
echo "###timesync"; timedatectl 2>/dev/null | head -n 10
${FWCONFIG_PROBE}
${PORTS_PROBE}
echo "###pkgmgr"; for c in apt-get dnf yum apk zypper; do command -v "$c" >/dev/null 2>&1 && { echo "$c"; break; }; done
echo "###services"; systemctl list-units --type=service --state=running,failed --no-legend --no-pager --plain 2>/dev/null | head -n 40
echo "###servicecmd"; for u in $(systemctl list-units --type=service --state=running,failed --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}' | head -n 30); do echo "UNIT $u"; echo "PATH $(systemctl show -p FragmentPath --value "$u" 2>/dev/null)"; echo "ACTIVE $(systemctl show -p ActiveEnterTimestamp --value "$u" 2>/dev/null)"; echo "EXEC $(systemctl show -p ExecStart --value "$u" 2>/dev/null | tr '\n' ' ')"; echo "RELOAD $(systemctl show -p ExecReload --value "$u" 2>/dev/null | tr '\n' ' ')"; echo "STOP $(systemctl show -p ExecStop --value "$u" 2>/dev/null | tr '\n' ' ')"; done
echo "###unitmem"; for u in $(systemctl list-units --type=service --state=running --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}' | head -n 30); do m=$(cat "/sys/fs/cgroup/system.slice/$u/memory.current" 2>/dev/null || cat "/sys/fs/cgroup/memory/system.slice/$u/memory.usage_in_bytes" 2>/dev/null); [ -n "$m" ] && echo "$u $m"; done
echo "###unitcpu1"; for u in $(systemctl list-units --type=service --state=running --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}' | head -n 30); do c=$(awk '/^usage_usec/{print $2}' "/sys/fs/cgroup/system.slice/$u/cpu.stat" 2>/dev/null | head -n 1); if [ -z "$c" ]; then ns=$(cat "/sys/fs/cgroup/cpuacct/system.slice/$u/cpuacct.usage" 2>/dev/null); [ -n "$ns" ] && c=$((ns / 1000)); fi; [ -n "$c" ] && echo "$u $c"; done
sleep 1
echo "###unitcpu2"; for u in $(systemctl list-units --type=service --state=running --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}' | head -n 30); do c=$(awk '/^usage_usec/{print $2}' "/sys/fs/cgroup/system.slice/$u/cpu.stat" 2>/dev/null | head -n 1); if [ -z "$c" ]; then ns=$(cat "/sys/fs/cgroup/cpuacct/system.slice/$u/cpuacct.usage" 2>/dev/null); [ -n "$ns" ] && c=$((ns / 1000)); fi; [ -n "$c" ] && echo "$u $c"; done
echo "###appbase"; b=$(rpm -qa --qf '%{INSTALLTIME}\\n' 2>/dev/null | sort -n | head -n 1); [ -z "$b" ] && b=$(find /var/lib/dpkg/info -name '*.list' -printf '%T@\\n' 2>/dev/null | sort -n | head -n 1 | cut -d. -f1); [ -n "$b" ] && echo "$b"
echo "###appmeta"; for u in $(systemctl list-units --type=service --state=running,failed --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}' | head -n 20); do path=$(systemctl show -p FragmentPath --value "$u" 2>/dev/null); [ -z "$path" ] && continue; pkg=$(rpm -qf --qf '%{NAME}' "$path" 2>/dev/null); [ -z "$pkg" ] && pkg=$(dpkg -S "$path" 2>/dev/null | head -n 1 | cut -d: -f1); [ -z "$pkg" ] && continue; if rpm -q "$pkg" >/dev/null 2>&1; then meta=$(rpm -q --qf '%{INSTALLTIME}|rpm:%{GROUP}|%{VERSION}' "$pkg" 2>/dev/null); else meta="$(stat -c '%Y' "/var/lib/dpkg/info/$pkg.list" 2>/dev/null)|dpkg:$(dpkg-query -W -f='\${Priority}|\${Version}' "$pkg" 2>/dev/null)"; fi; [ -n "$meta" ] && echo "$u|$pkg|$meta"; done
echo "###pkgver"; for u in $(systemctl list-units --type=service --state=running,failed --no-legend --no-pager --plain 2>/dev/null | awk '{print $1}' | head -n 20); do base=$(echo "$u" | sed 's/\.service$//'); for c in "$base" "$(echo "$base" | sed 's/-service$//')"; do v=$(dpkg-query -W -f='\${Version}|\${Priority}' "$c" 2>/dev/null); [ -z "$v" ] && v=$(rpm -q --qf '%{VERSION}|rpm:%{GROUP}' "$c" 2>/dev/null); if [ -n "$v" ]; then echo "$u|$c|$v"; break; fi; done; done
echo "###dockerps"; command -v docker >/dev/null 2>&1 && docker ps -a --format '{{.Names}}|{{.Image}}|{{.Status}}|{{.Ports}}' 2>/dev/null | head -n 30
echo "###dockerstats"; command -v docker >/dev/null 2>&1 && docker stats --no-stream --no-trunc --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' 2>/dev/null | head -n 30
echo "###dockerinspect"; command -v docker >/dev/null 2>&1 && docker inspect --format '{{.Name}}|{{index .Config.Labels "com.docker.compose.project.config_files"}}|{{index .Config.Labels "com.docker.compose.project.working_dir"}}|{{.Path}} {{join .Args " "}}' $(docker ps -aq 2>/dev/null | head -n 20) 2>/dev/null | head -n 20
echo "###cron"; (cat /etc/crontab /etc/cron.d/* 2>/dev/null; crontab -l 2>/dev/null) | grep -v -e '^#' -e '^$' | head -n 60
echo "###end"`

/** Split `###section` blocks into trimmed line lists. */
export function splitSections(text) {
  const sections = new Map()
  let current = null
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const heading = /^###([\w.-]+)/.exec(rawLine.trim())
    if (heading) {
      current = heading[1]
      sections.set(current, [])
      continue
    }
    if (current !== null) sections.get(current).push(rawLine)
  }
  return sections
}

function linesOf(sections, key) {
  return (sections.get(key) ?? []).map((line) => line.trim()).filter((line) => line.length > 0)
}

function textOf(sections, key) {
  return linesOf(sections, key).join(' ').trim()
}

function intOf(sections, key) {
  const value = Number(linesOf(sections, key)[0])
  return Number.isFinite(value) ? value : null
}

function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** Swap usage from `/proc/meminfo`; null when no swap is configured. */
function parseSwap(sections) {
  const values = {}
  for (const line of linesOf(sections, 'meminfo')) {
    const match = /^(SwapTotal|SwapFree):\s+(\d+)\s*kB/i.exec(line)
    if (match) values[match[1].toLowerCase()] = Number(match[2]) * 1024
  }
  const total = values.swaptotal
  if (total === undefined || total <= 0) return null
  const free = values.swapfree ?? 0
  const used = Math.max(0, total - free)
  return { total, used, percent: Math.round((used / total) * 1000) / 10 }
}

/** Inode usage per mount, from `df -iP`. */
function parseInodes(sections) {
  const rows = []
  for (const line of linesOf(sections, 'inode')) {
    if (!line.startsWith('/')) continue
    const fields = line.split(/\s+/)
    if (fields.length < 6) continue
    const percent = Number(fields[4].replace('%', ''))
    if (!Number.isFinite(percent)) continue
    rows.push({ mount: fields.slice(5).join(' '), inodes: Number(fields[1]), usedPercent: percent })
    if (rows.length >= 20) break
  }
  return rows
}

/** Mounts flagged read-only, ignoring pseudo filesystems and snap images. */
function parseReadOnlyMounts(sections) {
  const interesting = /^\/(boot|etc|home|opt|root|srv|usr|var)?(\/|$)/
  return linesOf(sections, 'rofs').filter((mount) => {
    if (!interesting.test(mount)) return false
    if (mount.startsWith('/snap') || mount.startsWith('/proc') || mount.startsWith('/sys') || mount.startsWith('/dev')) return false
    return true
  })
}

function parseFirewall(sections) {
  const text = textOf(sections, 'firewall').toLowerCase()
  if (text === '') return { state: 'unknown' }
  if (text.includes('status: active') || text.includes('firewalld=running')) return { state: 'active', detail: textOf(sections, 'firewall') }
  if (text.includes('status: inactive') || text.includes('firewalld=not running')) return { state: 'inactive', detail: textOf(sections, 'firewall') }
  return { state: 'unknown', detail: textOf(sections, 'firewall') }
}

function parseTimeSync(sections) {
  const text = textOf(sections, 'timesync').toLowerCase()
  if (text === '') return { state: 'unknown' }
  if (/system clock synchronized:\s*yes/.test(text) || /ntp synchronized:\s*yes/.test(text)) return { state: 'ok' }
  if (/system clock synchronized:\s*no/.test(text) || /ntp synchronized:\s*no/.test(text)) return { state: 'off' }
  return { state: 'unknown' }
}

/** Listening sockets from `ss -ltn` or `netstat -ltn`, deduplicated by port. */
function parsePorts(sections) {
  const ports = new Map()
  for (const line of linesOf(sections, 'ports')) {
    const fields = line.split(/\s+/)
    const local = fields.find((field) => /^(\*|\[?[0-9a-fA-F:.]+\]?):\d+$/.test(field))
    if (local === undefined) continue
    const index = local.lastIndexOf(':')
    const host = local.slice(0, index)
    const port = Number(local.slice(index + 1))
    if (!Number.isInteger(port) || ports.has(port)) continue
    const loopback = host === '127.0.0.1' || host === '::1' || host === '[::1]' || host.startsWith('127.')
    ports.set(port, { port, exposed: !loopback, bind: host })
  }
  return [...ports.values()].sort((a, b) => a.port - b.port)
}

/** Unit name, description, and whether it is running or failed. */
function parseServices(sections) {
  const services = []
  for (const line of linesOf(sections, 'services')) {
    const fields = line.split(/\s+/)
    const unit = fields[0]
    if (typeof unit !== 'string' || !unit.endsWith('.service')) continue
    const sub = fields[3] ?? ''
    const description = fields.slice(4).join(' ').trim()
    services.push({
      unit,
      description,
      status: sub === 'failed' ? 'failed' : sub === 'running' ? 'running' : 'stopped',
    })
  }
  return services
}

/** Epoch seconds when this machine's base image packages were installed. */
function parseAppBase(sections) {
  const raw = linesOf(sections, 'appbase')[0]
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

/** The owning package of each unit, found by its unit file rather than guessed. */
function parseAppMeta(sections) {
  const meta = new Map()
  for (const line of linesOf(sections, 'appmeta')) {
    const [unit, packageName, installTime, token, version] = line.split('|')
    if (typeof unit !== 'string' || unit.length === 0) continue
    if (typeof packageName !== 'string' || packageName.length === 0) continue
    const installedAt = Number(installTime)
    meta.set(unit, {
      packageName,
      installedAt: Number.isFinite(installedAt) && installedAt > 0 ? installedAt : null,
      priority: normalizePriority(token),
      version: typeof version === 'string' && version.length > 0 ? version : null,
    })
  }
  return meta
}

/** Normalize one package manager priority or group into `required`-style words. */
export function normalizePriority(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null
  const text = raw.trim()
  if (text.startsWith('rpm:')) {
    // RPM exposes a group such as "System Environment/Base" rather than a priority.
    return text.slice(4).trim().toLowerCase().startsWith('system') ? 'standard' : 'optional'
  }
  if (text.startsWith('dpkg:')) return text.slice(5).trim().toLowerCase() || null
  return text.toLowerCase()
}

/** Package name, installed version, and priority per unit. */
function parsePackageVersions(sections) {
  const versions = new Map()
  for (const line of linesOf(sections, 'pkgver')) {
    const [unit, packageName, version, rawPriority] = line.split('|')
    if (typeof unit !== 'string' || unit.length === 0) continue
    if (typeof packageName !== 'string' || packageName.length === 0) continue
    versions.set(unit, {
      packageName,
      version: typeof version === 'string' && version.length > 0 ? version : null,
      priority: normalizePriority(rawPriority),
    })
  }
  return versions
}

/**
 * Infrastructure-role daemons: monitoring, security, cloud and configuration
 * agents. They are system components (not user applications) even when their
 * unit file lives under /etc or /usr/local — cloud images ship cloud agents and
 * snap units there. If such a package arrived with the base image or carries a
 * base-system priority, it counts as a system service.
 */
const AGENT_UNIT_PATTERNS = [
  /^pcp/, /^pmie/, /^pmcd/, /^pmlogger/, /^pmproxy/, /^pmwebd/, /^node_exporter/, /^telegraf/, /^collectd/, /^zabbix/,
  /^filebeat/, /^fluent/, /^datadog-agent/, /^newrelic/, /^splunk/, /^osqueryd/,
  /^fail2ban/, /^crowdsec/, /^snort/, /^suricata/, /^rkhunter/, /^chkrootkit/, /^clamav/, /^freshclam/, /^wazuh/, /^ossec/, /^aide/,
  /^cloud-init/, /^amazon-ssm-agent/, /^google-/, /^waagent/, /^walinuxagent/, /^azure-/, /^aliyun-/, /^qemu-guest-agent/,
  /^open-vm-tools/, /^vmtoolsd/, /^xe-guest-utilities/, /^salt-minion/, /^puppet/, /^chef-client/, /^ansible/, /^sssd/,
  /^nscd/, /^winbind/, /^oddjob/, /^tat[_-]?agent/i, /^yunjing/i, /^barad/i, /^qcloud/i, /^tencent/i, /^stargate/i,
]

/**
 * Unit names that are the operating system itself: init, logging, login,
 * networking, scheduling, hardware, printing, package and update plumbing.
 * These stay system services regardless of when their package was installed:
 * a newer install timestamp usually means an OS package was upgraded after
 * the base image was built, not that the owner deployed an application.
 */
const SYSTEM_UNIT_PATTERNS = [
  /^rpcbind/, /^iscsid/, /^iscsi/, /^dmeventd/, /^lvm/, /^dm-event/, /^mdmonitor/, /^mdadm/, /^smartd/, /^sysstat/, /^tuned/, /^kdump/,
  /^plymouth/, /^apparmor/, /^selinux/, /^postfix/, /^sendmail/, /^exim/, /^dovecot/, /^cups/, /^avahi/, /^bluetooth/, /^upower/,
  /^udisks/, /^packagekit/, /^fwupd/, /^snapd/, /^unattended-upgrades/, /^apt-daily/, /^console-setup/, /^keyboard-setup/,
  /^setvtrgb/, /^procps/, /^fstrim/, /^e2scrub/, /^systemd-/, /^dbus/, /^cron/, /^atd$/, /^anacron$/, /^rsyslog/, /^syslog/,
  /^journald/, /^ssh/, /^chrony/, /^ntp/, /^timesyncd/, /^getty/, /^serial-getty/, /^login/, /^polkit/, /^accounts-daemon/,
  /^modemmanager/, /^networkmanager/, /^networkd/, /^resolved/, /^wpa_supplicant/, /^firewalld/, /^ufw/, /^nftables/,
  /^iptables/, /^auditd/, /^irqbalance/, /^multipathd/, /^lvm2/, /^smartmontools/, /^thermald/, /^power-profiles-daemon/,
  /^nfs-/, /^rpc/, /^kmod/, /^udev/, /^acpid/, /^user@/, /^snap\.(cups|core|snapd|snap-store|desktop-security-center|firmware-updater)/i,
]
const SYSTEM_PACKAGE_PATTERNS = [
  /^pcp$/, /^pcp-/, /^sysstat$/, /^tuned$/, /^sssd/, /^nscd$/, /^winbind$/, /^oddjob/, /^rpcbind$/,
  /^iscsi-initiator-utils$/, /^device-mapper-multipath$/, /^lvm2$/, /^mdadm$/, /^smartmontools$/,
  /^audit$/, /^irqbalance$/, /^kdump-/, /^plymouth/, /^apparmor$/, /^selinux-/, /^firewalld$/,
  /^nftables$/, /^iptables$/, /^ufw$/, /^postfix$/, /^sendmail$/, /^exim/, /^dovecot/, /^nfs-utils$/,
  /^cups/, /^avahi/, /^bluez/, /^modemmanager/, /^upower$/, /^udisks2$/, /^packagekit$/, /^fwupd$/,
  /^fail2ban/, /^crowdsec/, /^snort/, /^suricata/, /^rkhunter/, /^chkrootkit/, /^clamav/, /^freshclam/, /^wazuh/, /^ossec/, /^aide/,
  /^snapd$/, /^unattended-upgrades$/, /^apt$/, /^dpkg$/, /^openssh-server$/, /^openssh$/, /^cloud-init$/,
  /^amazon-ssm-agent$/, /^google-/, /^waagent$/, /^walinuxagent$/, /^azure-/, /^aliyun-/, /^qemu-guest-agent$/,
  /^open-vm-tools$/, /^xe-guest-utilities$/, /^salt-minion$/, /^puppet/, /^chef/, /^ansible$/,
  /^prometheus-node-exporter$/, /^node-exporter$/, /^telegraf$/, /^collectd$/, /^zabbix/, /^filebeat$/,
  /^fluent/, /^datadog-agent$/, /^newrelic-infra$/, /^splunkforwarder$/, /^osquery$/, /^rsyslog$/,
  /^systemd$/, /^dbus$/, /^cron$/, /^anacron$/, /^at$/, /^kmod$/, /^e2fsprogs$/, /^procps$/,
  /^console-setup$/, /^keyboard-configuration$/, /^multipath-tools$/, /^initramfs-tools$/, /^linux-image/,
  /^grub/, /^network-manager$/, /^networkmanager$/, /^systemd-resolved$/, /^systemd-timesyncd$/,
  /^chrony$/, /^ntp$/, /^ntpsec$/, /^openntpd$/, /^logrotate$/, /^wpasupplicant$/, /^policykit/, /^accountsservice$/,
  /^colord$/, /^rtkit$/, /^brltty$/, /^acpid$/, /^tat[_-]?agent$/, /^yunjing/, /^barad/, /^qcloud/, /^tencent/
]

/** Priorities that mark a package as part of the base operating system. */
const SYSTEM_PRIORITIES = new Set(['required', 'important', 'standard'])

/** Unit files an administrator wrote, rather than a distribution package. */
const ADMIN_UNIT_PATH = /^\/(etc|run|usr\/local)\/|^\/opt\//

/** A package installed with the base image shares its install epoch within days. */
const BASE_IMAGE_WINDOW_SECONDS = 3 * 24 * 60 * 60
/** Classification schema version stored in every report. */
export const CLASSIFICATION_VERSION = 3

/**
 * Tell a system component apart from a user-installed application.
 *
 * A container is always user-deployed, and a unit an administrator wrote is a
 * user application. Otherwise the operating system's own name registry, the
 * package's install time against the base image, and its priority decide: a
 * package that arrived with the image (PCP's `pmie`, cloud agents, monitoring
 * daemons) is a system component even when its unit name is unfamiliar, while
 * an ordinary package installed later is a user application.
 * @param {object} app - one application record.
 * @param {number|null} baseInstalledAt - install epoch of this machine's base image.
 * @returns {{ kind: 'system'|'user', reason: string }}
 */
export function classifyApp(app, baseInstalledAt) {
  if (app.source === 'docker') return { kind: 'user', reason: 'container' }
  const unit = typeof app.maintenance?.unit === 'string' ? app.maintenance.unit : ''
  const unitPath = typeof app.maintenance?.unitPath === 'string' ? app.maintenance.unitPath : ''
  const execPath = typeof app.maintenance?.exec === 'string' ? app.maintenance.exec : ''
  const packageName = typeof app.packageName === 'string' ? app.packageName : ''
  const coreUnit = unit.length > 0 && SYSTEM_UNIT_PATTERNS.some((pattern) => pattern.test(unit))
  const agentUnit = unit.length > 0 && AGENT_UNIT_PATTERNS.some((pattern) => pattern.test(unit))
  const vendorAgentPath = /\/usr\/local\/(qcloud|yunjing|barad|tat_agent|tat-agent|agenttools|sa)\//i.test(execPath)
  const installedAt = typeof app.installedAt === 'number' ? app.installedAt : null
  const fromImage = installedAt !== null && typeof baseInstalledAt === 'number' && baseInstalledAt > 0
    && installedAt - baseInstalledAt <= BASE_IMAGE_WINDOW_SECONDS
  const basePriority = typeof app.packagePriority === 'string' && SYSTEM_PRIORITIES.has(app.packagePriority)
  // Known OS base names win over the admin-unit path: cloud images ship snap
  // and vendor units under /etc/systemd/system, but they are still OS plumbing.
  if (coreUnit) return { kind: 'system', reason: 'core-unit' }
  if (agentUnit || vendorAgentPath) {
    return fromImage || basePriority
      ? { kind: 'system', reason: 'core-unit' }
      : { kind: 'component', reason: 'installed-component' }
  }
  if (ADMIN_UNIT_PATH.test(unitPath)) return { kind: 'user', reason: 'admin-unit' }
  if (packageName.length > 0 && SYSTEM_PACKAGE_PATTERNS.some((pattern) => pattern.test(packageName))) {
    return fromImage || basePriority
      ? { kind: 'system', reason: 'system-package' }
      : { kind: 'component', reason: 'installed-component' }
  }
  if (fromImage) return { kind: 'system', reason: 'base-image' }
  if (basePriority) return { kind: 'system', reason: 'package-priority' }
  if (packageName.length > 0) return { kind: 'user', reason: 'installed-package' }
  return { kind: 'user', reason: 'custom' }
}
/** One unit's file path and its service commands, i.e. its maintenance surface. */
function parseUnitDetails(sections) {
  const details = new Map()
  let current = null
  for (const line of linesOf(sections, 'servicecmd')) {
    const match = /^(UNIT|PATH|ACTIVE|EXEC|RELOAD|STOP) (.*)$/.exec(line)
    if (!match) continue
    if (match[1] === 'UNIT') {
      current = { path: '', exec: '', reload: '', stop: '', since: '' }
      details.set(match[2].trim(), current)
      continue
    }
    if (current === null) continue
    if (match[1] === 'PATH') current.path = match[2].trim()
    else if (match[1] === 'ACTIVE') current.since = match[2].trim()
    else if (match[1] === 'EXEC') current.exec = match[2].trim().replace(/^\{ path=/, '').replace(/ ; .*$/, '')
    else if (match[1] === 'RELOAD') current.reload = match[2].trim().replace(/^\{ path=/, '').replace(/ ; .*$/, '')
    else current.stop = match[2].trim().replace(/^\{ path=/, '').replace(/ ; .*$/, '')
  }
  return details
}

function parseUnitMemory(sections) {
  const memory = new Map()
  for (const line of linesOf(sections, 'unitmem')) {
    const [unit, bytes] = line.split(/\s+/)
    const value = Number(bytes)
    if (typeof unit === 'string' && Number.isFinite(value) && value > 0) memory.set(unit, value)
  }
  return memory
}

/** CPU percent per unit from two cumulative cgroup samples one second apart. */
function parseUnitCpu(sections) {
  const before = new Map()
  for (const line of linesOf(sections, 'unitcpu1')) {
    const [unit, usec] = line.split(/\s+/)
    const value = Number(usec)
    if (typeof unit === 'string' && Number.isFinite(value)) before.set(unit, value)
  }
  const percent = new Map()
  for (const line of linesOf(sections, 'unitcpu2')) {
    const [unit, usec] = line.split(/\s+/)
    const value = Number(usec)
    if (typeof unit !== 'string' || !Number.isFinite(value)) continue
    const was = before.get(unit)
    if (was === undefined) continue
    const delta = value - was
    if (delta < 0) continue
    // usage_usec over one wall-clock second is microseconds of CPU time.
    percent.set(unit, Math.round((delta / 10000) * 10) / 10)
  }
  return percent
}

/** Parse a docker memory string such as `123.4MiB` or `1.9GiB`. */
function parseDockerBytes(text) {
  const match = /([\d.]+)\s*([KMGT]?i?B)/i.exec(String(text ?? ''))
  if (match === null) return null
  const value = Number(match[1])
  if (!Number.isFinite(value)) return null
  const unit = match[2].toLowerCase()
  const scale = unit.startsWith('k') ? 1024
    : unit.startsWith('m') ? 1024 ** 2
      : unit.startsWith('g') ? 1024 ** 3
        : unit.startsWith('t') ? 1024 ** 4
          : 1
  return Math.round(value * scale)
}

/** An image tag after the last colon, ignoring a registry port. */
function imageVersion(image) {
  const text = String(image ?? '')
  const colon = text.lastIndexOf(':')
  const slash = text.lastIndexOf('/')
  if (colon < 0 || colon < slash) return null
  const tag = text.slice(colon + 1)
  if (tag.length === 0 || tag.includes('@')) return null
  return tag
}

/** Containers (running or not) with their live stats, compose file, and command. */
function parseContainers(sections) {
  const stats = new Map()
  for (const line of linesOf(sections, 'dockerstats')) {
    const [name, cpu, memory] = line.split('|')
    if (typeof name !== 'string' || name.length === 0) continue
    stats.set(name, {
      cpuPercent: Number(String(cpu ?? '').replace('%', '')),
      memoryBytes: parseDockerBytes(memory),
    })
  }
  const inspect = new Map()
  for (const line of linesOf(sections, 'dockerinspect')) {
    const [name, configFile, workingDir, command] = line.split('|')
    if (typeof name !== 'string' || name.length === 0) continue
    const file = String(configFile ?? '').split(',')[0].trim()
    inspect.set(name.replace(/^\//, ''), {
      configFile: file,
      composeDir: String(workingDir ?? '').trim() || (file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''),
      command: String(command ?? '').trim(),
    })
  }
  const containers = []
  for (const line of linesOf(sections, 'dockerps')) {
    const [name, image, status, ports] = line.split('|')
    if (typeof name !== 'string' || name.length === 0) continue
    const stat = stats.get(name)
    const extra = inspect.get(name)
    const text = String(status ?? '').trim()
    containers.push({
      name,
      image: image ?? '',
      status: text,
      state: /^up\b/i.test(text) ? 'running' : 'stopped',
      version: imageVersion(image),
      ports: String(ports ?? '').split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0),
      cpuPercent: Number.isFinite(stat?.cpuPercent) ? stat.cpuPercent : null,
      memoryBytes: typeof stat?.memoryBytes === 'number' ? stat.memoryBytes : null,
      configFile: extra?.configFile ?? '',
      composeDir: extra?.composeDir ?? '',
      command: extra?.command ?? '',
    })
  }
  return containers
}

/** Firewall engines, rules, and whether this user could read them. */
function firewallStateFromText(text) {
  const lower = String(text ?? '').toLowerCase()
  if (lower.includes('status: active') || lower.includes('firewalld=running') || /public \(active\)/.test(lower)) return 'active'
  if (lower.includes('status: inactive') || lower.includes('firewalld=not running')) return 'inactive'
  return 'unknown'
}

function parseFirewallDetail(sections) {
  const lines = linesOf(sections, 'fwconfig')
  const text = lines.join('\n')
  const engines = []
  if (/^status: active/mi.test(text)) engines.push('ufw')
  if (/target:\s*\w+/i.test(text) || /public \(active\)/i.test(text)) engines.push('firewalld')
  if (/^table /m.test(text)) engines.push('nft')
  if (/^-A |^-P /m.test(text)) engines.push('iptables')
  const privileged = !/permission denied|must be root|operation not permitted|you must be root/i.test(text)
  const rules = lines
    .filter((line) => !/^file /i.test(line))
    .filter((line) => !/permission denied|must be root|operation not permitted/i.test(line))
    .slice(0, 24)
  return {
    state: firewallStateFromText(text),
    engines,
    privileged,
    rules,
    files: lines.filter((line) => /^file /i.test(line)).map((line) => line.slice(5).trim()),
  }
}

/**
 * Actions the panel may offer for one application.
 *
 * Start/stop/restart/reload map to a known unit or container; upgrade is offered
 * only when its command is unambiguous (a package name, or a compose file), so
 * the panel never guesses at a destructive command.
 * @returns {string[]} subset of `start`, `stop`, `restart`, `reload`, `upgrade`
 */
export function availableActions(app, packageManager) {
  const actions = []
  const maintenance = app.maintenance ?? {}
  if (app.source === 'systemd') {
    if (typeof maintenance.unit === 'string' && maintenance.unit.length > 0) {
      if (app.state === 'running') {
        actions.push('stop', 'restart')
        if (typeof maintenance.reload === 'string' && maintenance.reload.length > 0) actions.push('reload')
      } else {
        actions.push('start')
      }
      if (typeof app.packageName === 'string' && app.packageName.length > 0 && typeof packageManager === 'string' && packageManager.length > 0) {
        actions.push('upgrade')
      }
    }
    return actions
  }
  if (app.source === 'docker') {
    if (app.state === 'running') actions.push('stop', 'restart')
    else actions.push('start')
    if (typeof maintenance.composeFile === 'string' && maintenance.composeFile.length > 0) actions.push('upgrade')
  }
  return actions
}

/**
 * Build the dashboard report for one inspection run.
 * @param {{ serverId: string, output: string, startedAt: number, finishedAt: number }} input
 * @returns {{ serverId: string, startedAt: number, finishedAt: number, durationMs: number, status: string, counts: object, categories: object[], checks: object[], facts: object }}
 */
export function buildInspectionReport(input) {
  const { serverId, output, startedAt, finishedAt } = input
  const sections = splitSections(output)
  const facts = parseSystemReport(output)
  const checks = []
  const push = (code, category, severity, params, detail) => {
    const check = { code, category, severity, params: params ?? {} }
    if (typeof detail === 'string' && detail.trim().length > 0) check.detail = detail.trim().slice(0, 400)
    checks.push(check)
  }

  // ---------------------------------------------------------------- system
  const osLine = textOf(sections, 'os')
  const pretty = /^PRETTY_NAME="?(.*?)"?$/.exec(osLine)
  push('system.facts', 'system', 'info', {
    os: pretty ? pretty[1] : (osLine || '—'),
    kernel: typeof facts.kernel === 'string' && facts.kernel.length > 0 ? facts.kernel : '—',
  })

  const systemdState = textOf(sections, 'systemd').toLowerCase()
  if (systemdState === 'running') push('system.systemd', 'system', 'ok', { state: systemdState })
  else if (systemdState === 'degraded') push('system.systemd', 'system', 'warn', { state: systemdState }, systemdState)
  else if (systemdState.length > 0) push('system.systemd', 'system', 'info', { state: systemdState })

  if (textOf(sections, 'reboot').toLowerCase() === 'yes') {
    push('system.reboot', 'system', 'warn', {}, '')
  }

  // -------------------------------------------------------------- resource
  const cpuCount = typeof facts.cpuCount === 'number' ? facts.cpuCount : null
  const load1 = Array.isArray(facts.loadAverage) ? facts.loadAverage[0] : undefined
  if (typeof load1 === 'number' && cpuCount !== null && cpuCount > 0) {
    const perCore = load1 / cpuCount
    push('resource.load', 'resource', perCore > 2 ? 'critical' : perCore > 1 ? 'warn' : 'ok', {
      load: load1.toFixed(2),
      cores: cpuCount,
      perCore: perCore.toFixed(2),
    })
  }
  if (typeof facts.cpuUsagePercent === 'number') {
    const percent = facts.cpuUsagePercent
    push('resource.cpu', 'resource', percent > 98 ? 'critical' : percent > 90 ? 'warn' : 'ok', { percent })
  }
  if (facts.memory !== undefined && facts.memory !== null) {
    const memory = facts.memory
    push('resource.memory', 'resource', memory.usedPercent > 95 ? 'critical' : memory.usedPercent > 85 ? 'warn' : 'ok', {
      percent: memory.usedPercent,
      used: formatBytes(memory.usedBytes),
      total: formatBytes(memory.totalBytes),
    })
  }
  const swap = parseSwap(sections)
  if (swap === null) push('resource.swap-none', 'resource', 'info', {})
  else push('resource.swap', 'resource', swap.percent > 50 ? 'warn' : 'ok', {
    percent: swap.percent,
    used: formatBytes(swap.used),
    total: formatBytes(swap.total),
  })

  // --------------------------------------------------------------- storage
  const disks = Array.isArray(facts.disks) ? facts.disks : []
  const fullDisks = disks.filter((disk) => typeof disk.usedPercent === 'number' && disk.usedPercent >= 90)
  for (const disk of fullDisks) {
    push('storage.usage', 'storage', disk.usedPercent >= 95 ? 'critical' : 'warn', {
      mount: disk.mount,
      percent: disk.usedPercent,
      used: formatBytes((disk.usedKb ?? 0) * 1024),
      total: formatBytes((disk.sizeKb ?? 0) * 1024),
    })
  }
  const fullInodes = parseInodes(sections).filter((row) => row.usedPercent >= 90)
  for (const row of fullInodes) {
    push('storage.inode', 'storage', row.usedPercent >= 95 ? 'critical' : 'warn', { mount: row.mount, percent: row.usedPercent })
  }
  if (fullDisks.length === 0 && fullInodes.length === 0 && disks.length > 0) {
    push('storage.healthy', 'storage', 'ok', { count: disks.length })
  }
  for (const mount of parseReadOnlyMounts(sections)) {
    push('storage.readonly', 'storage', 'warn', { mount }, mount)
  }

  // --------------------------------------------------------------- network
  const listening = intOf(sections, 'listen')
  if (listening !== null) push('network.listen', 'network', 'info', { count: listening })
  const established = intOf(sections, 'estab')
  if (established !== null) push('network.estab', 'network', 'info', { count: established })

  // --------------------------------------------------------------- service
  const failedUnits = linesOf(sections, 'failed')
  if (failedUnits.length === 0) {
    if (sections.has('failed')) push('service.failed-ok', 'service', 'ok', { count: 0 })
  } else {
    const names = failedUnits.slice(0, 3).map((line) => line.split(/\s+/)[0]).join(', ')
    push('service.failed', 'service', failedUnits.length >= 3 ? 'critical' : 'warn', { count: failedUnits.length, units: names }, failedUnits.slice(0, 6).join('\n'))
  }
  const zombies = intOf(sections, 'zombie')
  if (zombies !== null) {
    push('service.zombie', 'service', zombies >= 20 ? 'critical' : zombies > 0 ? 'warn' : 'ok', { count: zombies })
  }

  // -------------------------------------------------------------- security
  const sshd = linesOf(sections, 'sshd').join(' ')
  if (sshd.length > 0) {
    const rootLogin = /permitrootlogin\s+(\S+)/i.exec(sshd)
    if (rootLogin === null) push('security.ssh-root-ok', 'security', 'ok', { value: 'default' })
    else if (rootLogin[1].toLowerCase() === 'yes') push('security.ssh-root', 'security', 'warn', { value: rootLogin[1] }, sshd)
    else push('security.ssh-root-ok', 'security', 'ok', { value: rootLogin[1] })
    const passwordAuth = /passwordauthentication\s+(\S+)/i.exec(sshd)
    if (passwordAuth !== null && passwordAuth[1].toLowerCase() === 'yes') {
      push('security.ssh-password', 'security', 'info', { value: passwordAuth[1] })
    }
  }
  const firewall = parseFirewall(sections)
  if (firewall.state === 'active') push('security.firewall-ok', 'security', 'ok', {}, firewall.detail)
  else if (firewall.state === 'inactive') push('security.firewall', 'security', 'warn', {}, firewall.detail)
  else push('security.firewall-unknown', 'security', 'info', {}, firewall.detail)

  const sessions = intOf(sections, 'users')
  if (sessions !== null) push('security.sessions', 'security', 'info', { count: sessions })

  // ------------------------------------------------------------------ time
  const timeSync = parseTimeSync(sections)
  if (timeSync.state === 'ok') push('time.ntp-ok', 'time', 'ok', {})
  else if (timeSync.state === 'off') push('time.ntp', 'time', 'warn', {})
  else push('time.ntp-unknown', 'time', 'info', {})

  // ------------------------------------------------------------- applications
  const ports = parsePorts(sections)
  const firewallDetail = parseFirewallDetail(sections)
  const briefFirewall = parseFirewall(sections)
  // The detailed section may still know the state when the short probe did not.
  firewallDetail.state = briefFirewall.state !== 'unknown' ? briefFirewall.state : firewallDetail.state
  const cronLines = linesOf(sections, 'cron')
  const unitCommands = parseUnitDetails(sections)
  const unitMemory = parseUnitMemory(sections)
  const unitCpu = parseUnitCpu(sections)
  const packageVersions = parsePackageVersions(sections)
  const appMeta = parseAppMeta(sections)
  const baseInstalledAt = parseAppBase(sections)
  const packageManager = textOf(sections, 'pkgmgr') || null
  const hostMemoryBytes = facts.memory !== undefined && facts.memory !== null ? facts.memory.totalBytes : 0
  const appOf = (id, name, source, state, description, memoryBytes, cpuPercent, maintenance, extra) => {
    const percent = hostMemoryBytes > 0 && typeof memoryBytes === 'number'
      ? Math.round((memoryBytes / hostMemoryBytes) * 1000) / 10
      : null
    const app = {
      id,
      name,
      source,
      state,
      status: state,
      description,
      version: extra?.version ?? null,
      packageName: extra?.packageName ?? null,
      memoryBytes: typeof memoryBytes === 'number' && memoryBytes > 0 ? memoryBytes : null,
      memoryPercent: percent,
      cpuPercent: typeof cpuPercent === 'number' && Number.isFinite(cpuPercent) ? cpuPercent : null,
      maintenance,
    }
    if (extra?.ports !== undefined) app.ports = extra.ports
    if (typeof extra?.packagePriority === 'string') app.packagePriority = extra.packagePriority
    if (typeof extra?.installedAt === 'number') app.installedAt = extra.installedAt
    const classification = classifyApp(app, baseInstalledAt)
    app.kind = classification.kind
    app.kindReason = classification.reason
    app.availableActions = availableActions(app, packageManager)
    return app
  }

  const apps = []
  for (const service of parseServices(sections)) {
    const base = service.unit.replace(/\.service$/, '')
    const details = unitCommands.get(service.unit) ?? { path: '', exec: '', reload: '', stop: '', since: '' }
    const pkg = packageVersions.get(service.unit)
    const meta = appMeta.get(service.unit)
    apps.push(appOf(
      `systemd:${service.unit}`,
      base,
      'systemd',
      service.status,
      service.description,
      unitMemory.get(service.unit) ?? null,
      unitCpu.get(service.unit) ?? null,
      {
        unit: service.unit,
        unitPath: details.path,
        exec: details.exec,
        reload: details.reload,
        stop: details.stop,
        since: details.since,
        cron: cronLines.filter((line) => line.includes(base)).slice(0, 3),
      },
      {
        version: meta?.version ?? pkg?.version ?? null,
        packageName: meta?.packageName ?? pkg?.packageName ?? null,
        packagePriority: meta?.priority ?? pkg?.priority ?? null,
        installedAt: meta?.installedAt ?? null,
      },
    ))
  }
  for (const container of parseContainers(sections)) {
    apps.push(appOf(
      `docker:${container.name}`,
      container.name,
      'docker',
      container.state,
      container.image,
      container.memoryBytes,
      container.cpuPercent,
      {
        composeFile: container.configFile,
        composeDir: container.composeDir,
        command: container.command,
        status: container.status,
        cron: cronLines.filter((line) => line.includes(container.name)).slice(0, 3),
      },
      { version: container.version, ports: container.ports.length > 0 ? container.ports.slice(0, 6) : undefined },
    ))
  }
  apps.sort((left, right) => {
    const runningLeft = left.state === 'running' ? 0 : 1
    const runningRight = right.state === 'running' ? 0 : 1
    if (runningLeft !== runningRight) return runningLeft - runningRight
    const a = left.memoryBytes ?? -1
    const b = right.memoryBytes ?? -1
    if (a !== b) return b - a
    return left.name.localeCompare(right.name)
  })
  const visibleApps = apps.slice(0, 40)
  const appsSummary = {
    total: visibleApps.length,
    system: visibleApps.filter((app) => app.kind === 'system').length,
    component: visibleApps.filter((app) => app.kind === 'component').length,
    user: visibleApps.filter((app) => app.kind === 'user').length,
  }

  for (const app of visibleApps) {
    if (typeof app.memoryPercent === 'number' && app.memoryPercent >= 30) {
      push('app.memory-high', 'application', app.memoryPercent >= 60 ? 'critical' : 'warn', {
        name: app.name,
        percent: app.memoryPercent,
        used: formatBytes(app.memoryBytes ?? 0),
      })
    }
    if (typeof app.cpuPercent === 'number' && app.cpuPercent >= 200) {
      push('app.cpu-high', 'application', app.cpuPercent >= 400 ? 'critical' : 'warn', {
        name: app.name,
        percent: app.cpuPercent,
      })
    }
  }
  const exposed = ports.filter((entry) => entry.exposed)
  if (exposed.length > 0 && firewallDetail.state === 'inactive') {
    push('port.exposed', 'network', 'warn', {
      count: exposed.length,
      ports: exposed.slice(0, 8).map((entry) => String(entry.port)).join(', '),
    })
  }

  // ------------------------------------------------------------- summarize
  const counts = { ok: 0, info: 0, warn: 0, critical: 0 }
  for (const check of checks) counts[check.severity] += 1
  const categories = []
  for (const id of INSPECT_CATEGORIES) {
    const own = checks.filter((check) => check.category === id)
    if (own.length === 0) continue
    const tally = { ok: 0, info: 0, warn: 0, critical: 0 }
    let status = 'ok'
    for (const check of own) {
      tally[check.severity] += 1
      if (RANK[check.severity] > RANK[status]) status = check.severity
    }
    categories.push({
      id,
      status: status === 'info' ? 'ok' : status,
      total: own.length,
      problems: tally.warn + tally.critical,
      passed: tally.ok + tally.info,
      counts: tally,
    })
  }
  const status = counts.critical > 0 ? 'critical' : counts.warn > 0 ? 'warn' : 'ok'

  return {
    serverId,
    /** Bumped when the classification rules change, so old reports refresh. */
    classificationVersion: CLASSIFICATION_VERSION,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, finishedAt - startedAt),
    status,
    counts,
    categories,
    checks,
    apps: visibleApps,
    appsSummary,
    baseInstalledAt,
    packageManager,
    ports,
    firewall: firewallDetail,
    facts: {
      hostname: facts.hostname ?? '',
      os: pretty ? pretty[1] : '',
      kernel: facts.kernel ?? '',
      cpuCount,
      uptimeSeconds: typeof facts.uptimeSeconds === 'number' ? facts.uptimeSeconds : null,
      loadAverage: Array.isArray(facts.loadAverage) ? facts.loadAverage : null,
    },
  }
}

