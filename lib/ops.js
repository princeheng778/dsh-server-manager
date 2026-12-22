import { shellQuote } from './actions.js'

/**
 * Server-operations helpers shared by the agent tools, the tool plugin, and
 * their smoke tests. Everything here is pure: it shapes server records and
 * reports, resolves names to ids, and truncates command output. It never opens
 * a connection or touches the filesystem.
 */

/** Server-operations limits. Kept in one place so tools, docs, and tests agree. */
export const OPS_LIMITS = {
  /** Retained stdout bytes per command or action; the rest is reported as truncated. */
  stdoutBytes: 8192,
  /** Retained stderr bytes per command or action. */
  stderrBytes: 8192,
  /** Seconds a server_exec call may run without an explicit timeout. */
  defaultTimeoutSeconds: 60,
  /** Upper bound for server_exec's timeoutSeconds argument. */
  maxTimeoutSeconds: 600,
  /** Longest command string accepted by server_exec. */
  maxCommandChars: 8000,
  /** Inspection freshness window, matching the panel's automatic refresh. */
  inspectMaxAgeMs: 3 * 24 * 60 * 60 * 1000,
  /** Lifetime of one user-confirmed token handed from the main agent to the subagent. */
  confirmationTtlMs: 5 * 60 * 1000,
}

/** Stable error codes returned through the tool layer. */
export const OPS_ERROR_CODES = {
  serverNotFound: 'SERVER_NOT_FOUND',
  serverAmbiguous: 'SERVER_AMBIGUOUS',
  appNotFound: 'APP_NOT_FOUND',
  appAmbiguous: 'APP_AMBIGUOUS',
  actionUnsupported: 'ACTION_UNSUPPORTED',
  sshFailed: 'SSH_FAILED',
  timeout: 'TIMEOUT',
  serverBusy: 'SERVER_BUSY',
  badRequest: 'BAD_REQUEST',
  approvalRejected: 'APPROVAL_REJECTED',
  approvalCancelled: 'APPROVAL_CANCELLED',
  approvalUnavailable: 'APPROVAL_UNAVAILABLE',
  confirmationRequired: 'CONFIRMATION_REQUIRED',
  confirmationInvalid: 'CONFIRMATION_INVALID',
  confirmationExpired: 'CONFIRMATION_EXPIRED',
  confirmationMismatch: 'CONFIRMATION_MISMATCH',
  confirmationRootOnly: 'CONFIRMATION_ROOT_ONLY',
}

/** An operation refusal carrying a stable code the tool layer reports verbatim. */
export class OpsError extends Error {
  /**
   * @param {string} code - one of OPS_ERROR_CODES or a transport code such as ssh-auth.
   * @param {string} message - model-facing explanation.
   * @param {string} [detail] - optional extra facts (stderr, candidates).
   */
  constructor(code, message, detail) {
    super(message)
    this.name = 'OpsError'
    this.code = code
    if (typeof detail === 'string' && detail.length > 0) this.detail = detail
  }
}

/** Actions that change a server; they run under the per-server lock and ask the user. */
export const MUTATING_ACTIONS = ['start', 'stop', 'restart', 'reload', 'upgrade']

/** Actions that need a user decision before running; start is routine. */
export const DESTRUCTIVE_ACTIONS = ['stop', 'restart', 'reload', 'upgrade']

/**
 * @param {unknown} action
 * @returns {boolean} whether the action changes server state.
 */
export function isMutatingAction(action) {
  return typeof action === 'string' && MUTATING_ACTIONS.includes(action)
}

/**
 * @param {unknown} action
 * @returns {boolean} whether the action should ask the user before running.
 */
export function isDestructiveAction(action) {
  return typeof action === 'string' && DESTRUCTIVE_ACTIONS.includes(action)
}

/**
 * Truncate text to a UTF-8 byte budget without splitting a code point.
 * @param {unknown} value - raw output.
 * @param {number} limitBytes - retained byte budget.
 * @returns {{ text: string, truncated: boolean, bytes: number }}
 */
export function truncateText(value, limitBytes) {
  const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
  const total = Buffer.byteLength(text, 'utf8')
  if (total <= limitBytes) return { text, truncated: false, bytes: total }
  let used = 0
  let cut = 0
  for (const character of text) {
    const size = Buffer.byteLength(character, 'utf8')
    if (used + size > limitBytes) break
    used += size
    cut += character.length
  }
  const kept = text.slice(0, cut)
  return {
    text: `${kept}\n[truncated: kept ${used} of ${total} bytes]`,
    truncated: true,
    bytes: total,
  }
}

/**
 * Shape the saved servers for the model without exposing credentials.
 * @param {object[]} servers - saved entries from the plugin config.
 * @param {Map<string, object>} status - live probe cache.
 * @returns {object[]}
 */
export function listServerSummaries(servers, status) {
  return servers.map((server) => {
    const live = status instanceof Map ? status.get(server.id) : undefined
    return {
      id: server.id,
      name: server.name,
      host: server.host,
      port: server.port,
      user: server.user,
      auth: server.auth,
      connected: typeof live?.status === 'string' ? live.status : 'unknown',
      lastCheckedAt: typeof live?.checkedAt === 'number' ? live.checkedAt : null,
    }
  })
}

/**
 * Resolve a server reference: exact id first, then a unique name.
 * @param {object[]} servers
 * @param {unknown} ref
 * @returns {object} the saved server entry
 */
export function resolveServerRef(servers, ref) {
  const text = typeof ref === 'string' ? ref.trim() : ''
  const available = servers.map((server) => `${server.name} (${server.id})`).join(', ')
  if (text.length === 0) {
    throw new OpsError(OPS_ERROR_CODES.serverNotFound, `A server id or name is required. Saved servers: ${available || 'none'}`)
  }
  const byId = servers.find((server) => server.id === text)
  if (byId !== undefined) return byId
  const lower = text.toLowerCase()
  const byName = servers.filter((server) => typeof server.name === 'string' && server.name.trim().toLowerCase() === lower)
  if (byName.length === 1) return byName[0]
  if (byName.length > 1) {
    throw new OpsError(
      OPS_ERROR_CODES.serverAmbiguous,
      `"${text}" matches several saved servers: ${byName.map((server) => `${server.name} (${server.id})`).join(', ')}. Pass one of those ids.`,
    )
  }
  throw new OpsError(OPS_ERROR_CODES.serverNotFound, `No saved server matches "${text}". Saved servers: ${available || 'none'}`)
}

/**
 * Resolve an application reference inside one inspection report: id first,
 * then a unique name (case-insensitive).
 * @param {object} report - inspection report.
 * @param {unknown} ref
 * @returns {object} the application entry
 */
export function findAppRef(report, ref) {
  const apps = Array.isArray(report?.apps) ? report.apps : []
  const names = apps.map((app) => app.name).filter((name) => typeof name === 'string').join(', ')
  const text = typeof ref === 'string' ? ref.trim() : ''
  if (text.length === 0) {
    throw new OpsError(OPS_ERROR_CODES.appNotFound, `An application id or name is required. Applications: ${names || 'none'}`)
  }
  const byId = apps.find((app) => app.id === text)
  if (byId !== undefined) return byId
  const lower = text.toLowerCase()
  const matches = apps.filter((app) => typeof app.name === 'string' && app.name.trim().toLowerCase() === lower)
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    throw new OpsError(
      OPS_ERROR_CODES.appAmbiguous,
      `"${text}" matches several applications: ${matches.map((app) => `${app.name} (${app.id})`).join(', ')}. Pass an application id.`,
    )
  }
  throw new OpsError(OPS_ERROR_CODES.appNotFound, `No application named "${text}" is in the last inspection. Applications: ${names || 'none'}`)
}

/**
 * Shape one inspection report for the model: problems first, then the
 * applications with everything needed to choose an action.
 * @param {object} report
 * @returns {object}
 */
export function summarizeReport(report) {
  const checks = Array.isArray(report?.checks) ? report.checks : []
  const findings = checks
    .filter((check) => check.severity === 'warn' || check.severity === 'critical')
    .map((check) => ({
      code: check.code,
      severity: check.severity,
      params: check.params ?? {},
      ...(typeof check.detail === 'string' && check.detail.length > 0 ? { detail: check.detail } : {}),
    }))
  const apps = Array.isArray(report?.apps) ? report.apps : []
  return {
    serverId: report.serverId,
    finishedAt: report.finishedAt,
    durationMs: report.durationMs,
    status: report.status,
    counts: report.counts,
    findings,
    apps: apps.map((app) => ({
      id: app.id,
      name: app.name,
      source: app.source,
      kind: app.kind,
      kindReason: app.kindReason,
      version: app.version ?? null,
      state: app.state,
      status: app.status,
      packageName: app.packageName ?? null,
      ports: Array.isArray(app.ports) ? app.ports : [],
      availableActions: Array.isArray(app.availableActions) ? app.availableActions : [],
    })),
    ports: Array.isArray(report?.ports) ? report.ports : [],
    firewall: report?.firewall ?? {},
  }
}

/**
 * Shape the outcome of one remote command or application action.
 * @param {{ stdout?: unknown, stderr?: unknown, code?: unknown, timedOut?: unknown }} result
 * @param {number} durationMs
 * @returns {object}
 */
export function shapeCommandResult(result, durationMs) {
  const out = truncateText(result.stdout, OPS_LIMITS.stdoutBytes)
  const err = truncateText(result.stderr, OPS_LIMITS.stderrBytes)
  return {
    exitCode: typeof result.code === 'number' ? result.code : null,
    durationMs,
    timedOut: result.timedOut === true,
    stdout: out.text,
    stderr: err.text,
    stdoutBytes: out.bytes,
    stderrBytes: err.bytes,
    truncated: out.truncated || err.truncated,
  }
}

/**
 * Clamp a caller-supplied timeout to the supported range.
 * @param {unknown} value
 * @returns {number} seconds
 */
export function clampTimeout(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return OPS_LIMITS.defaultTimeoutSeconds
  return Math.min(OPS_LIMITS.maxTimeoutSeconds, Math.max(1, Math.round(value)))
}

/**
 * Build the localized confirmation prompt for one planned server change.
 * The main agent's server_confirm tool shows this through the approval seam.
 * @param {{ server?: unknown, app?: unknown, action?: unknown, command?: unknown, purpose?: unknown }} args
 * @returns {{ reason: string, en: string, zh: string }}
 */
export function confirmationPromptText(args) {
  const server = typeof args?.server === 'string' ? args.server.trim() : ''
  const command = typeof args?.command === 'string' ? args.command.trim() : ''
  const upload = typeof args?.upload === 'string' ? args.upload.trim() : ''
  const purpose = typeof args?.purpose === 'string' && args.purpose.trim().length > 0 ? args.purpose.trim() : 'no stated purpose'
  if (upload.length > 0) {
    return {
      reason: `upload a file to ${upload} on ${server} (purpose: ${purpose})`,
      en: `Allow uploading a file to ${upload} on ${server}? Purpose: ${purpose}.`,
      zh: `允许上传文件到 ${server} 的 ${upload} 吗？目的：${purpose}。`,
    }
  }
  if (command.length > 0) {
    return {
      reason: `run a command on ${server}: ${command} (purpose: ${purpose})`,
      en: `Allow running a command on ${server}? Purpose: ${purpose}. Command: ${command}`,
      zh: `允许在 ${server} 上执行命令吗？目的：${purpose}。命令：${command}`,
    }
  }
  const app = typeof args?.app === 'string' ? args.app.trim() : ''
  const action = typeof args?.action === 'string' ? args.action.trim().toLowerCase() : ''
  const label = action === 'upgrade' ? '升级' : action === 'stop' ? '停止' : action === 'restart' ? '重启' : action === 'reload' ? '重新加载' : action
  return {
    reason: `${action} ${app} on ${server}${purpose === 'no stated purpose' ? '' : ` (purpose: ${purpose})`}`,
    en: `Allow ${action} of ${app} on ${server}?${purpose === 'no stated purpose' ? '' : ` Purpose: ${purpose}.`}`,
    zh: `允许在 ${server} 上${label} ${app} 吗？${purpose === 'no stated purpose' ? '' : `目的：${purpose}。`}`,
  }
}

/**
 * Map an action error from the action builder to a stable ops refusal.
 * @param {unknown} error
 * @returns {OpsError}
 */
export function mapActionError(error) {
  const message = error instanceof Error && error.message.length > 0 ? error.message : String(error)
  if (error?.code === 'unknown-app') return new OpsError(OPS_ERROR_CODES.appNotFound, 'That application is not in the last inspection')
  return new OpsError(OPS_ERROR_CODES.actionUnsupported, message)
}

/** Upload limits for file deployment through server_upload. */
export const UPLOAD_LIMITS = {
  maxBytes: 1024 * 1024,
  maxPathChars: 1024,
}

/**
 * Validate one remote upload target path and mode.
 * @param {unknown} rawPath
 * @param {unknown} rawMode
 * @returns {{ path: string, mode: string }}
 */
export function normalizeUploadTarget(rawPath, rawMode) {
  const path = typeof rawPath === 'string' ? rawPath.trim() : ''
  if (path.length === 0) throw new OpsError(OPS_ERROR_CODES.badRequest, 'An upload needs an absolute remote path')
  if (path.length > UPLOAD_LIMITS.maxPathChars) {
    throw new OpsError(OPS_ERROR_CODES.badRequest, `The upload path is longer than ${UPLOAD_LIMITS.maxPathChars} characters`)
  }
  if (!path.startsWith('/') || path.endsWith('/')) {
    throw new OpsError(OPS_ERROR_CODES.badRequest, 'The upload path must be an absolute file path')
  }
  if (/[\u0000-\u001f\u007f]/.test(path)) {
    throw new OpsError(OPS_ERROR_CODES.badRequest, 'The upload path contains control characters')
  }
  if (path.split('/').includes('..')) {
    throw new OpsError(OPS_ERROR_CODES.badRequest, 'The upload path may not contain ".."')
  }
  if (/^\/(proc|sys|dev)(\/|$)/.test(path)) {
    throw new OpsError(OPS_ERROR_CODES.badRequest, 'Files under /proc, /sys, or /dev cannot be uploaded')
  }
  const raw = rawMode === undefined || rawMode === null ? '644' : String(rawMode).trim()
  const mode = raw.length === 0 ? '644' : raw
  if (!/^[0-7]{3,4}$/.test(mode)) {
    throw new OpsError(OPS_ERROR_CODES.badRequest, 'mode must be an octal permission such as 644 or 755')
  }
  return { path, mode }
}

/**
 * Build the remote shell line that writes one uploaded file atomically: the
 * base64 content arrives on stdin, lands in a temp file in the same directory,
 * gets its mode, replaces the target with mv -f, and its sha256 is printed for
 * verification.
 * @param {string} path - validated absolute path.
 * @param {string} mode - validated octal mode.
 * @returns {string}
 */
export function buildUploadCommand(path, mode) {
  const temp = `${path}.dsh-upload.tmp`
  const target = shellQuote(path)
  const quotedTemp = shellQuote(temp)
  const dir = path.slice(0, path.lastIndexOf('/')) || '/'
  return `mkdir -p ${shellQuote(dir)} && base64 -d > ${quotedTemp} && chmod ${mode} ${quotedTemp} && mv -f ${quotedTemp} ${target} && (sha256sum ${target} 2>/dev/null || true)`
}

/** Wrap one base64 string at 76 columns so every remote base64 decoder accepts it. */
export function wrapBase64(value) {
  const text = String(value ?? '')
  const lines = []
  for (let index = 0; index < text.length; index += 76) lines.push(text.slice(index, index + 76))
  return `${lines.join('\n')}\n`
}
