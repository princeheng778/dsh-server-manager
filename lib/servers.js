/**
 * Server entries held in the plugin's own configuration.
 *
 * An entry is intentionally small and secret-free: credentials live in the
 * credential store, addressed per server id, so a configuration file can be
 * copied or shown without leaking anything.
 */

/** Accepted authentication modes. */
export const AUTH_MODES = ['key', 'agent', 'password']

const MAX_NAME = 64
const MAX_HOST = 255
const MAX_KEY_PATH = 1024

function text(value, limit) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, limit)
}

/** Stable, URL-safe identifier for one server entry. */
export function newServerId(existing = []) {
  const taken = new Set(existing.map((server) => server.id))
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = `srv-${Math.random().toString(36).slice(2, 8)}${Math.random().toString(36).slice(2, 6)}`
    if (!taken.has(id)) return id
  }
  return `srv-${Date.now().toString(36)}`
}

/**
 * Validate and normalize one submitted server entry.
 * @throws {Error} with a `code` when a required field is unusable.
 */
export function normalizeServer(input, options = {}) {
  if (input === null || typeof input !== 'object') {
    throw new ServerEntryError('bad-request', 'A server entry must be an object')
  }
  const raw = input
  const name = text(raw.name, MAX_NAME)
  if (name.length === 0) throw new ServerEntryError('bad-server', 'A server needs a display name')
  const host = text(raw.host, MAX_HOST)
  if (host.length === 0) throw new ServerEntryError('bad-server', 'A server needs a host name or address')
  if (/\s/.test(host)) throw new ServerEntryError('bad-server', 'A host name cannot contain whitespace')

  const portValue = raw.port === undefined || raw.port === null || raw.port === '' ? 22 : Number(raw.port)
  if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
    throw new ServerEntryError('bad-server', 'The port must be an integer between 1 and 65535')
  }

  const user = text(raw.user, 128)
  if (user.length === 0) throw new ServerEntryError('bad-server', 'A server needs a login user')
  if (!/^[\w.@+-]+$/.test(user)) throw new ServerEntryError('bad-server', 'The login user contains unsupported characters')

  const auth = AUTH_MODES.includes(raw.auth) ? raw.auth : 'key'
  const keyPath = text(raw.keyPath, MAX_KEY_PATH)
  if (auth === 'key' && keyPath.length === 0) {
    throw new ServerEntryError('bad-server', 'Key authentication needs a private key path')
  }

  const id = text(raw.id, 64) || options.id || newServerId(options.existing)
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new ServerEntryError('bad-server', 'The server id is not usable')

  const server = { id, name, host, port: portValue, user, auth }
  if (keyPath.length > 0) server.keyPath = keyPath
  const note = text(raw.note, 200)
  if (note.length > 0) server.note = note
  return server
}

/** Read the stored server list, dropping entries that no longer validate. */
export function readServers(config) {
  const list = Array.isArray(config?.servers) ? config.servers : []
  const servers = []
  list.forEach((entry, index) => {
    if (servers.length >= 50) return
    try {
      // A stored entry without an id keeps one derived from its position, so a
      // hand-written configuration never yields a new identity on every boot.
      servers.push(normalizeServer(entry, { id: `srv-${index}`, existing: servers }))
    } catch {
      /* an unusable stored entry is skipped instead of failing the whole row */
    }
  })
  return servers
}

/** The error a rejected entry carries, with a stable code. */
export class ServerEntryError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ServerEntryError'
    this.code = code
  }
}
