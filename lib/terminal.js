/**
 * Interactive terminal sessions for the server manager.
 *
 * One session owns one remote shell process. The output stream is kept as an
 * ordered character buffer so a dropped output request can be replayed from the
 * last character the browser saw, which is what makes a page refresh or a tab
 * switch reattach to the same live shell instead of starting a new one.
 *
 * The hub knows nothing about SSH: `open()` receives a spawn function that
 * starts a process and reports its output, so the whole registry can be tested
 * with a fake process.
 */

/** Error with a stable code the browser can branch on. */
export class TerminalError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'TerminalError'
    this.code = code
  }
}

export const TERMINAL_LIMITS = {
  maxSessions: 4,
  /** Characters of scrollback kept for replay. */
  maxBufferChars: 512 * 1024,
  /** Largest single keystroke payload. */
  maxInputChars: 16 * 1024,
  /** A session with no traffic for this long is closed. */
  idleMs: 30 * 60 * 1000,
}

function dimension(value, fallback, minimum, maximum) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.round(number)))
}

export class TerminalHub {
  #sessions = new Map()
  #nextId = 1
  #disposed = false

  /**
   * @param {{ spawn: (request: {serverId: string, cols: number, rows: number, onData: (text: string) => void, onExit: (exit: {code: number}) => void}) => Promise<object>, limits?: Partial<typeof TERMINAL_LIMITS> }} options
   */
  constructor(options) {
    this.spawn = options.spawn
    this.limits = { ...TERMINAL_LIMITS, ...(options.limits ?? {}) }
  }

  /**
   * Start one session.
   * @returns {Promise<{id: string, cols: number, rows: number}>}
   */
  async open(request) {
    if (this.#disposed) throw new TerminalError('terminal-closed', 'The terminal service is shutting down')
    if (this.#sessions.size >= this.limits.maxSessions) {
      throw new TerminalError('terminal-limit', `At most ${this.limits.maxSessions} terminals can be open at once`)
    }
    const session = {
      id: `t${this.#nextId++}`,
      serverId: typeof request.serverId === 'string' ? request.serverId : '',
      cols: dimension(request.cols, 100, 20, 500),
      rows: dimension(request.rows, 30, 6, 200),
      handle: null,
      chunks: [],
      /** Character offset of the first retained chunk. */
      start: 0,
      /** Characters received in total. */
      total: 0,
      subscribers: new Set(),
      exit: null,
      touchedAt: Date.now(),
    }
    this.#sessions.set(session.id, session)
    try {
      session.handle = await this.spawn({
        serverId: session.serverId,
        cols: session.cols,
        rows: session.rows,
        onData: (text) => this.#append(session, text),
        onExit: (exit) => this.#finish(session, exit),
      })
    } catch (error) {
      this.#sessions.delete(session.id)
      throw error
    }
    return { id: session.id, cols: session.cols, rows: session.rows, transport: session.handle?.transport }
  }

  /** Describe the open sessions. */
  list() {
    return [...this.#sessions.values()].map((session) => ({
      id: session.id,
      serverId: session.serverId,
      cols: session.cols,
      rows: session.rows,
      alive: session.exit === null,
      chars: session.total,
    }))
  }

  /**
   * Attach one reader to a session, replaying everything after `cursor`.
   * @returns {() => void} detach
   */
  subscribe(sessionId, cursor, send) {
    const session = this.#sessions.get(sessionId)
    if (session === undefined) throw new TerminalError('terminal-unknown', 'That terminal is no longer open')
    const from = Number.isFinite(Number(cursor)) ? Math.max(0, Math.trunc(Number(cursor))) : 0
    let live = from
    if (from < session.start) {
      // The replay window has scrolled past this reader; its screen state can no
      // longer be rebuilt from the buffer, so it must reset.
      send({ type: 'reset' })
      live = 0
    }
    for (const chunk of session.chunks) {
      const end = chunk.start + chunk.text.length
      if (end <= live) continue
      const offset = live > chunk.start ? live - chunk.start : 0
      send({ type: 'data', text: chunk.text.slice(offset) })
      live = end
    }
    const subscriber = { send }
    session.subscribers.add(subscriber)
    session.touchedAt = Date.now()
    return () => {
      session.subscribers.delete(subscriber)
    }
  }

  /** Forward one keystroke payload to the shell. */
  write(sessionId, data) {
    const session = this.#sessions.get(sessionId)
    if (session === undefined) throw new TerminalError('terminal-unknown', 'That terminal is no longer open')
    if (session.exit !== null) throw new TerminalError('terminal-exited', 'That shell has exited')
    const text = typeof data === 'string' ? data : ''
    if (text.length === 0) return { accepted: 0 }
    if (text.length > this.limits.maxInputChars) {
      throw new TerminalError('terminal-input', `A single input may not exceed ${this.limits.maxInputChars} characters`)
    }
    session.handle?.write?.(text)
    session.touchedAt = Date.now()
    return { accepted: text.length }
  }

  /** Terminate one session and its process. */
  close(sessionId) {
    const session = this.#sessions.get(sessionId)
    if (session === undefined) return { closed: false }
    this.#finish(session, { code: -1, closed: true })
    session.handle?.dispose?.()
    return { closed: true }
  }

  /** Close a session whose owner went away, without failing when it is gone. */
  closeQuietly(sessionId) {
    try {
      return this.close(sessionId)
    } catch {
      return { closed: false }
    }
  }

  /** Close sessions that saw no traffic for `idleMs`. */
  sweepIdle(now = Date.now()) {
    let closed = 0
    for (const session of [...this.#sessions.values()]) {
      if (now - session.touchedAt < this.limits.idleMs) continue
      this.close(session.id)
      closed += 1
    }
    return closed
  }

  /** Terminate every session, for plugin unload. */
  dispose() {
    this.#disposed = true
    for (const session of [...this.#sessions.values()]) {
      try {
        session.handle?.dispose?.()
      } catch {
        /* the process is already gone */
      }
      this.#finish(session, { code: -1, closed: true })
    }
    this.#sessions.clear()
  }

  #append(session, text) {
    if (typeof text !== 'string' || text.length === 0 || session.exit !== null) return
    const start = session.total
    session.chunks.push({ start, text })
    session.total += text.length
    session.touchedAt = Date.now()
    for (const subscriber of session.subscribers) {
      try {
        subscriber.send({ type: 'data', text })
      } catch {
        session.subscribers.delete(subscriber)
      }
    }
    // Drop the oldest chunks once the replay window is full.
    while (session.total - session.start > this.limits.maxBufferChars && session.chunks.length > 1) {
      const dropped = session.chunks.shift()
      session.start = dropped.start + dropped.text.length
    }
  }

  #finish(session, exit) {
    if (session.exit !== null) return
    session.exit = { code: typeof exit?.code === 'number' ? exit.code : -1 }
    session.touchedAt = Date.now()
    this.#sessions.delete(session.id)
    for (const subscriber of session.subscribers) {
      try {
        subscriber.send({ type: 'exit', code: session.exit.code })
      } catch {
        /* the reader went away first */
      }
    }
    session.subscribers.clear()
  }
}
