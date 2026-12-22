/**
 * Append-only audit trail for changes made to saved servers.
 *
 * Every server-changing operation (an application lifecycle action or a shell
 * command) is appended as one JSON line, whichever window or agent performed
 * it: the panel's own buttons, the server operations chat, the application
 * chat, or the `server_ops` subagent. Refused decisions are recorded too, so
 * the trail shows who tried what even when nothing ran. Read-only inspections
 * are not changes and stay out of the trail.
 *
 * The file is JSON Lines and is never rewritten except for bounding its size
 * (the newest `AUDIT_MAX_ENTRIES` records are kept). A corrupt line is skipped
 * on read instead of hiding the rest of the trail.
 */
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

/** Records kept after compaction; the file may briefly hold twice this many. */
export const AUDIT_MAX_ENTRIES = 1000
/** Longest stdout/stderr text stored per record. */
export const AUDIT_MAX_TEXT_CHARS = 4000
/** Where a change came from. */
export const AUDIT_SOURCES = ['panel-action', 'server-chat', 'app-chat', 'subagent']
/** How a change is grouped in the trail: application, firewall, or system. */
export const AUDIT_CATEGORIES = ['application', 'firewall', 'system']

const FIREWALL_APP = /(^|[\s:/._-])(ufw|firewalld|nftables|iptables|ip6tables|firewall|firewall-cmd|firewall-offline-cmd)(?=[\s:/._-]|$)/i
const FIREWALL_TOOL = /(^|[\s;&|(`/])(ufw|firewall-cmd|firewall-offline-cmd|nft|iptables|ip6tables|iptables-save|iptables-restore|ip6tables-save|ip6tables-restore)(?=[\s;&|)`]|$)/i
const FIREWALL_PATH = /\/etc\/(ufw\b|firewalld\b|nftables\.conf|sysconfig\/iptables|iptables\/)/i
const FIREWALL_UNIT = /\bsystemctl\s+(?:-{1,2}[\w-]+\s+)*(?:start|stop|restart|reload|enable|disable|mask|unmask|try-restart|reload-or-restart)\s+(?:firewalld|ufw|nftables|iptables)(?:\.service)?\b/i

/**
 * Group one audit record: an application action or application lookup belongs
 * to `application` (firewall applications such as ufw/firewalld to `firewall`),
 * a firewall command or firewall configuration path belongs to `firewall`, and
 * every other command belongs to `system`.
 * @param {unknown} record
 * @returns {'application' | 'firewall' | 'system'}
 */
export function classifyAuditCategory(record) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return 'system'
  const kind = typeof record.kind === 'string' ? record.kind : ''
  const appName = typeof record.appName === 'string' ? record.appName : ''
  const appId = typeof record.appId === 'string' ? record.appId : ''
  const command = typeof record.command === 'string' ? record.command : ''
  if (appName.length > 0 || appId.length > 0) {
    if (FIREWALL_APP.test(`${appName} ${appId}`)) return 'firewall'
    return 'application'
  }
  if (kind === 'app_action' || kind === 'app_lookup') return 'application'
  if (FIREWALL_TOOL.test(command) || FIREWALL_PATH.test(command) || FIREWALL_UNIT.test(command)) return 'firewall'
  return 'system'
}

/** Whether a value is one of the three audit categories. */
export function isAuditCategory(value) {
  return value === 'application' || value === 'firewall' || value === 'system'
}

/** Escape a literal token for use inside a regular expression. */
function escapeToken(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Whether text names a token as a separate word/path segment (not inside a longer identifier). */
function containsToken(text, token) {
  if (typeof token !== 'string' || token.length < 3) return false
  const pattern = new RegExp(`(^|[^A-Za-z0-9_.-])${escapeToken(token)}($|[^A-Za-z0-9_.-])`, 'i')
  return pattern.test(text)
}

/**
 * Infer which application a legacy command/upload touched from one inspection
 * report: the application name, its compose directory/file, or its unit
 * name/path must appear in the command or remote path. An ambiguous match
 * (two applications with the same longest token) attributes nothing.
 */
function inferAuditApp(entry, apps) {
  const parts = []
  if (typeof entry.command === 'string' && entry.command.length > 0) parts.push(entry.command)
  if (typeof entry.path === 'string' && entry.path.length > 0) parts.push(entry.path)
  const text = parts.join('\n')
  if (text.length === 0) return null
  const scores = new Map()
  for (const app of apps) {
    const tokens = []
    if (typeof app.name === 'string' && app.name.length >= 3) tokens.push(app.name)
    const maintenance = app.maintenance !== null && typeof app.maintenance === 'object' ? app.maintenance : {}
    for (const key of ['composeDir', 'composeFile', 'unitPath', 'unit']) {
      const value = maintenance[key]
      if (typeof value === 'string' && value.length >= 3) tokens.push(value)
    }
    let best = 0
    for (const token of tokens) {
      if (containsToken(text, token) && token.length > best) best = token.length
    }
    if (best > 0) scores.set(app, best)
  }
  if (scores.size === 0) return null
  const sorted = [...scores.entries()].sort((left, right) => right[1] - left[1])
  const max = sorted[0][1]
  const best = sorted.filter(([, score]) => score === max).map(([app]) => app)
  return best.length === 1 ? best[0] : null
}

/**
 * Adapt one stored audit record for the current model: fill missing app
 * attribution from the inspection report (id/name both ways), infer the
 * application for legacy commands/uploads that touched an app's own paths,
 * and recompute the category (application / firewall / system). Unchanged
 * records are returned with the same fields and values.
 * @param {unknown} entry - stored audit record.
 * @param {object[]} apps - applications from that server's last inspection.
 * @returns {object}
 */
export function adaptAuditEntry(entry, apps) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry
  const next = { ...entry }
  const list = Array.isArray(apps) ? apps.filter((app) => app !== null && typeof app === 'object') : []
  const byId = new Map()
  const byName = new Map()
  for (const app of list) {
    if (typeof app.id === 'string' && app.id.length > 0) byId.set(app.id.toLowerCase(), app)
    if (typeof app.name === 'string' && app.name.length > 0) byName.set(app.name.toLowerCase(), app)
  }
  let app = null
  if (typeof next.appId === 'string' && next.appId.length > 0) app = byId.get(next.appId.toLowerCase()) ?? null
  if (app === null && typeof next.appName === 'string' && next.appName.length > 0) app = byName.get(next.appName.toLowerCase()) ?? null
  const hasAppId = typeof next.appId === 'string' && next.appId.length > 0
  const hasAppName = typeof next.appName === 'string' && next.appName.length > 0
  if (app === null && !hasAppId && !hasAppName) app = inferAuditApp(next, list)
  if (app !== null) {
    if (typeof app.id === 'string' && app.id.length > 0) next.appId = app.id
    if (typeof app.name === 'string' && app.name.length > 0) next.appName = app.name
  } else if (hasAppId && !hasAppName) {
    const id = next.appId
    const colon = id.indexOf(':')
    const derived = (colon >= 0 ? id.slice(colon + 1) : id).replace(/\.service$/, '')
    if (derived.length > 0) next.appName = derived
  }
  const attributed = (typeof next.appId === 'string' && next.appId.length > 0) || (typeof next.appName === 'string' && next.appName.length > 0)
  if (attributed || !isAuditCategory(next.category)) next.category = classifyAuditCategory(next)
  return next
}

/**
 * Clip one output string for the trail without splitting a surrogate pair.
 * @param {unknown} value
 * @param {number} [limit]
 * @returns {string}
 */
export function clipAuditText(value, limit = AUDIT_MAX_TEXT_CHARS) {
  if (typeof value !== 'string') return ''
  if (value.length <= limit) return value
  let end = limit
  const code = value.charCodeAt(end - 1)
  if (code >= 0xd800 && code <= 0xdbff) end -= 1
  return `${value.slice(0, end)}…(${value.length} chars total)`
}

/** Minimal append-only JSONL store for the audit trail. */
export class AuditLog {
  /** @param {string} file - path of the JSON Lines file. */
  constructor(file) {
    this.file = file
  }

  /** @returns {string[]} the raw non-empty lines, or [] when unreadable. */
  lines() {
    try {
      return readFileSync(this.file, 'utf8').split('\n').filter((line) => line.trim().length > 0)
    } catch {
      return []
    }
  }

  /**
   * Append one record; the returned entry carries its id and ISO time.
   * @param {object} record
   * @returns {object}
   */
  append(record) {
    const entry = {
      ...record,
      id: typeof record?.id === 'string' && record.id.length > 0 ? record.id : randomUUID(),
      time: typeof record?.time === 'string' && record.time.length > 0 ? record.time : new Date().toISOString(),
    }
    if (!isAuditCategory(entry.category)) entry.category = classifyAuditCategory(entry)
    mkdirSync(dirname(this.file), { recursive: true })
    appendFileSync(this.file, `${JSON.stringify(entry)}\n`, 'utf8')
    // Bound the file: compact only after it grows past twice the kept size.
    try {
      const lines = this.lines()
      if (lines.length > AUDIT_MAX_ENTRIES * 2) {
        const temp = `${this.file}.tmp`
        writeFileSync(temp, `${lines.slice(-AUDIT_MAX_ENTRIES).join('\n')}\n`, 'utf8')
        renameSync(temp, this.file)
      }
    } catch {
      /* pruning must never break the operation that was already recorded */
    }
    return entry
  }

  /**
   * Newest-first records, optionally filtered.
   * @param {{ serverId?: string, appId?: string, limit?: number }} [filter]
   * @returns {object[]}
   */
  list(filter = {}) {
    const serverId = typeof filter?.serverId === 'string' && filter.serverId.length > 0 ? filter.serverId : null
    const appId = typeof filter?.appId === 'string' && filter.appId.length > 0 ? filter.appId : null
    const requested = Number.isFinite(Number(filter?.limit)) ? Math.trunc(Number(filter.limit)) : 50
    const limit = Math.min(Math.max(requested, 1), 200)
    const lines = this.lines()
    const entries = []
    for (let index = lines.length - 1; index >= 0 && entries.length < limit; index -= 1) {
      let value
      try {
        value = JSON.parse(lines[index])
      } catch {
        continue
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
      if (serverId !== null && value.serverId !== serverId) continue
      if (appId !== null && value.appId !== appId) continue
      // Records written before categories existed are grouped on read.
      if (!isAuditCategory(value.category)) value.category = classifyAuditCategory(value)
      entries.push(value)
    }
    return entries
  }

  /**
   * Rewrite stored records through a mapper, keeping order and dropping
   * corrupt lines. The file is written atomically only when a record changed.
   * @param {(entry: object) => object} mapper
   * @returns {number} how many records changed.
   */
  migrate(mapper) {
    const lines = this.lines()
    const out = []
    let changed = 0
    for (const line of lines) {
      let value
      try {
        value = JSON.parse(line)
      } catch {
        continue
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
      const mapped = mapper(value)
      const next = mapped !== null && typeof mapped === 'object' && !Array.isArray(mapped) ? mapped : value
      if (JSON.stringify(next) !== JSON.stringify(value)) changed += 1
      out.push(JSON.stringify(next))
    }
    if (changed === 0) return 0
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const temp = `${this.file}.tmp`
      const kept = out.length > AUDIT_MAX_ENTRIES ? out.slice(-AUDIT_MAX_ENTRIES) : out
      writeFileSync(temp, `${kept.join('\n')}\n`, 'utf8')
      renameSync(temp, this.file)
    } catch {
      return 0
    }
    return changed
  }
}
