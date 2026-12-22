/**
 * Commands behind the dashboard's application actions.
 *
 * Each builder returns exactly one shell command line (run by the remote login
 * shell) plus its timeout. The panel never composes commands itself: keeping
 * the rules here makes them auditable and unit-testable.
 */
import { availableActions } from './inspect.js'

/** A failure the browser can localize. */
export class ActionError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ActionError'
    this.code = code
  }
}

/** Upgrade commands per package manager; the package name is quoted already. */
const PACKAGE_UPGRADES = {
  'apt-get': (name) => `sudo -n apt-get install --only-upgrade -y ${name}`,
  dnf: (name) => `sudo -n dnf -y upgrade ${name}`,
  yum: (name) => `sudo -n yum -y update ${name}`,
  apk: (name) => `sudo -n apk add --upgrade ${name}`,
  zypper: (name) => `sudo -n zypper --non-interactive update ${name}`,
}

/** Timeouts per action: package and image upgrades are the slow ones. */
const TIMEOUTS = {
  start: 60_000,
  stop: 60_000,
  restart: 60_000,
  reload: 30_000,
  'upgrade-package': 300_000,
  'upgrade-container': 600_000,
}

/** Quote one value as a POSIX shell single-quoted word. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

/**
 * Build the remote command for one application action.
 * @param {object} app - one application from an inspection report.
 * @param {string} action - `start`, `stop`, `restart`, `reload`, or `upgrade`.
 * @param {string|null} packageManager - `apt-get`, `dnf`, `yum`, `apk`, or `zypper`.
 * @returns {{ command: string, timeoutMs: number }}
 * @throws {ActionError} with code `unknown-app` or `unsupported-action`.
 */
export function buildAppAction(app, action, packageManager) {
  if (app === null || typeof app !== 'object' || typeof app.name !== 'string') {
    throw new ActionError('unknown-app', 'That application is not in the last inspection')
  }
  if (typeof action !== 'string' || action.length === 0) {
    throw new ActionError('unsupported-action', 'Unknown action')
  }
  const allowed = availableActions(app, packageManager)
  if (!allowed.includes(action)) {
    throw new ActionError('unsupported-action', `This application does not support "${action}"`)
  }
  const maintenance = app.maintenance ?? {}

  if (app.source === 'systemd') {
    const unit = shellQuote(maintenance.unit)
    if (action === 'upgrade') {
      const build = PACKAGE_UPGRADES[packageManager]
      if (build === undefined) {
        throw new ActionError('unsupported-action', `No package upgrade is known for ${String(packageManager)}`)
      }
      return { command: build(shellQuote(app.packageName)), timeoutMs: TIMEOUTS['upgrade-package'] }
    }
    return { command: `sudo -n systemctl ${action} ${unit}`, timeoutMs: TIMEOUTS[action] ?? 60_000 }
  }

  if (app.source === 'docker') {
    const name = shellQuote(app.name)
    if (action === 'upgrade') {
      const directory = typeof maintenance.composeDir === 'string' && maintenance.composeDir.length > 0
        ? maintenance.composeDir
        : (typeof maintenance.composeFile === 'string' && maintenance.composeFile.includes('/')
          ? maintenance.composeFile.slice(0, maintenance.composeFile.lastIndexOf('/'))
          : '')
      if (directory.length === 0) {
        throw new ActionError('unsupported-action', 'The compose directory is unknown for this container')
      }
      const dir = shellQuote(directory)
      // Prefer the unprivileged docker group; fall back to passwordless sudo.
      return {
        command: `cd ${dir} && (docker compose pull && docker compose up -d) || (sudo -n docker compose pull && sudo -n docker compose up -d)`,
        timeoutMs: TIMEOUTS['upgrade-container'],
      }
    }
    if (action !== 'start' && action !== 'stop' && action !== 'restart') {
      throw new ActionError('unsupported-action', `This container does not support "${action}"`)
    }
    return {
      command: `docker ${action} ${name} || sudo -n docker ${action} ${name}`,
      timeoutMs: TIMEOUTS[action],
    }
  }

  throw new ActionError('unsupported-action', 'Unknown application source')
}

/** Lookup targets the panel knows how to build a read-only command for. */
export const APP_LOOKUP_TARGETS = ['env', 'compose', 'unit', 'mounts', 'file']

/** Safe shape of an optional grep filter: no quotes, newlines, or separators. */
export const APP_LOOKUP_FILTER = /^[A-Za-z0-9_.|*?^$+\\[\]()=:,\/ -]{1,120}$/

/** Whether `path` stays inside `directory` (lexical POSIX check, no `..`). */
function withinDirectory(path, directory) {
  if (typeof path !== 'string' || typeof directory !== 'string') return false
  if (!path.startsWith('/') || !directory.startsWith('/')) return false
  const clean = path.replace(/\/+/g, '/')
  if (clean.split('/').includes('..')) return false
  const base = directory.replace(/\/+$/g, '')
  return clean === base || clean.startsWith(`${base}/`)
}

/**
 * Build the read-only remote command for one `app_lookup` proposal. The model
 * only names the application, a target, an optional grep filter, and (for
 * `file`) a path; the panel composes the exact command from the application's
 * inspection facts, so an application-scoped lookup can only read this
 * application's own container environment, systemd unit, compose file/dir, or
 * files under its compose directory.
 * @param {object} app - one application from an inspection report.
 * @param {{ app: string, target: string, path?: string, filter?: string }} lookup
 * @returns {{ command: string, timeoutMs: number }}
 * @throws {ActionError} with code `unknown-app` or `unsupported-action`.
 */
export function buildAppLookup(app, lookup) {
  if (app === null || typeof app !== 'object' || typeof app.name !== 'string') {
    throw new ActionError('unknown-app', 'That application is not in the last inspection')
  }
  const target = typeof lookup?.target === 'string' ? lookup.target : ''
  const filter = typeof lookup?.filter === 'string' && lookup.filter.length > 0 ? lookup.filter : null
  if (filter !== null && !APP_LOOKUP_FILTER.test(filter)) {
    throw new ActionError('unsupported-action', 'The lookup filter may only contain letters, digits, spaces, and _ . | * ? ^ $ + \\ [ ] ( ) = : , / -')
  }
  const maintenance = app.maintenance ?? {}
  const composeFile = typeof maintenance.composeFile === 'string' && maintenance.composeFile.length > 0 ? maintenance.composeFile : ''
  const composeDir = typeof maintenance.composeDir === 'string' && maintenance.composeDir.length > 0 ? maintenance.composeDir : ''
  const unit = typeof maintenance.unit === 'string' && maintenance.unit.length > 0 ? maintenance.unit : app.name
  const unitPath = typeof maintenance.unitPath === 'string' && maintenance.unitPath.length > 0 ? maintenance.unitPath : ''
  const name = shellQuote(app.name)
  const grep = (body) => (filter === null ? body : `{ ${body}; } | grep -Ei ${shellQuote(filter)} || echo '(no matching entries)'`)
  const cat = (path) => `(cat ${shellQuote(path)} 2>/dev/null || sudo -n cat ${shellQuote(path)} 2>&1)`
  const dockerInspect = (format) => `docker inspect ${name} --format ${shellQuote(format)} 2>/dev/null || sudo -n docker inspect ${name} --format ${shellQuote(format)} 2>&1`

  if (target === 'env') {
    if (app.source === 'docker') {
      return { command: grep(dockerInspect('{{range .Config.Env}}{{println .}}{{end}}')), timeoutMs: 30_000 }
    }
    if (app.source === 'systemd') {
      const unitFile = unitPath.length > 0 ? `; echo '--- unit file ---'; ${cat(unitPath)}` : ''
      const body = `echo '--- systemd environment ---'; systemctl show ${shellQuote(unit)} -p Environment -p EnvironmentFiles --no-pager 2>&1${unitFile}`
      return { command: grep(body), timeoutMs: 30_000 }
    }
    throw new ActionError('unsupported-action', 'Unknown application source')
  }
  if (target === 'compose') {
    if (app.source !== 'docker' || (composeFile.length === 0 && composeDir.length === 0)) {
      throw new ActionError('unsupported-action', 'The compose configuration is unknown for this application')
    }
    const parts = []
    if (composeFile.length > 0) parts.push(`echo '--- compose file ---'; ${cat(composeFile)}`)
    if (composeDir.length > 0) parts.push(`echo '--- .env ---'; ${cat(`${composeDir.replace(/\/+$/g, '')}/.env`)}`)
    return { command: grep(parts.join('; ')), timeoutMs: 30_000 }
  }
  if (target === 'unit') {
    if (app.source !== 'systemd') throw new ActionError('unsupported-action', 'Only a systemd service has a unit file')
    const unitFile = unitPath.length > 0 ? `echo '--- unit file ---'; ${cat(unitPath)}; ` : ''
    const body = `${unitFile}echo '--- systemd environment ---'; systemctl show ${shellQuote(unit)} -p Environment -p EnvironmentFiles --no-pager 2>&1`
    return { command: grep(body), timeoutMs: 30_000 }
  }
  if (target === 'mounts') {
    if (app.source !== 'docker') throw new ActionError('unsupported-action', 'Only a container has mounts')
    return { command: grep(dockerInspect('{{json .Mounts}}')), timeoutMs: 30_000 }
  }
  if (target === 'file') {
    const path = typeof lookup?.path === 'string' ? lookup.path.trim() : ''
    if (path.length === 0 || !path.startsWith('/') || path.split('/').includes('..')) {
      throw new ActionError('unsupported-action', 'An absolute file path without ".." is required for a file lookup')
    }
    const clean = path.replace(/\/+/g, '/')
    const allowed = (composeDir.length > 0 && withinDirectory(clean, composeDir))
      || (composeFile.length > 0 && clean === composeFile.replace(/\/+/g, '/'))
      || (unitPath.length > 0 && clean === unitPath.replace(/\/+/g, '/'))
    if (!allowed) {
      throw new ActionError('unsupported-action', "This application's chat can only read files under its compose directory, compose file, or unit file")
    }
    return { command: grep(cat(clean)), timeoutMs: 30_000 }
  }
  throw new ActionError('unsupported-action', 'target must be env, compose, unit, mounts, or file')
}

/**
 * Whether an `app_lookup` proposal is buildable for this application.
 * @param {object} app
 * @param {object} lookup
 * @returns {boolean}
 */
export function canAppLookup(app, lookup) {
  try {
    buildAppLookup(app, lookup)
    return true
  } catch {
    return false
  }
}
