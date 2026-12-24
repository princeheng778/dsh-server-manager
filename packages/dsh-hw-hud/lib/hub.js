/**
 * One shared sampler and one shared timer for every connected page.
 *
 * No timer exists while nobody is subscribed. The first subscriber takes the
 * CPU baseline immediately, a short follow-up tick supplies the first real
 * percentage, and later samples ride a single interval. When the last reader
 * disconnects (the page was hidden or closed), the timer and baseline are
 * released. A client's send() drops a frame for a stalled reader rather than
 * growing an unbounded queue.
 */
import { createSystemSampler, normalizeIntervalMs } from './sampler.js'

/** Short wait used to turn the first CPU baseline into a real reading. */
const PRIME_MS = 250

export function createMonitorHub(options = {}) {
  const intervalMs = normalizeIntervalMs(options.intervalMs)
  const samplerFactory = typeof options.samplerFactory === 'function' ? options.samplerFactory : createSystemSampler
  const logger = options.logger ?? null
  const timers = options.timers ?? {}
  const setT = timers.setTimeout ?? setTimeout
  const clearT = timers.clearTimeout ?? clearTimeout
  const setI = timers.setInterval ?? setInterval
  const clearI = timers.clearInterval ?? clearInterval
  const encoder = new TextEncoder()

  const clients = new Set()
  let sampler = null
  let baseTimer = null
  let intervalTimer = null
  let disposed = false

  function warn(message, error) {
    try { logger?.warn?.(message, error) } catch { /* logging must never break sampling */ }
  }

  function encode(snapshot) {
    return encoder.encode('data: ' + JSON.stringify(snapshot) + '\n\n')
  }

  function clearTimers() {
    if (baseTimer !== null) { clearT(baseTimer); baseTimer = null }
    if (intervalTimer !== null) { clearI(intervalTimer); intervalTimer = null }
  }

  function release() {
    clearTimers()
    if (sampler !== null) {
      try {
        if (typeof sampler.dispose === 'function') sampler.dispose()
        else sampler.reset?.()
      } catch { /* ignore */ }
    }
    sampler = null
  }

  function tick() {
    if (disposed || sampler === null) return
    try {
      const frame = encode(sampler.tick())
      for (const client of [...clients]) client.send(frame)
    } catch (error) {
      warn('dsh-hw-hud: sampling failed', error)
    }
  }

  function schedule() {
    if (disposed || clients.size === 0 || baseTimer !== null || intervalTimer !== null) return
    if (sampler === null) sampler = samplerFactory({ intervalMs })
    baseTimer = setT(() => {
      baseTimer = null
      if (disposed || clients.size === 0) return
      tick()
      if (disposed || clients.size === 0) return
      intervalTimer = setI(tick, intervalMs)
      intervalTimer.unref?.()
    }, Math.min(PRIME_MS, Math.floor(intervalMs / 2)))
    baseTimer.unref?.()
  }

  /** Register one reader. The returned function unregisters it (idempotent). */
  function subscribe(client) {
    if (disposed) {
      try { client.close?.() } catch { /* ignore */ }
      return () => {}
    }
    clients.add(client)
    if (sampler === null) {
      try {
        sampler = samplerFactory({ intervalMs })
        client.send(encode(sampler.baseline()))
      } catch (error) {
        clients.delete(client)
        try { client.close?.() } catch { /* ignore */ }
        warn('dsh-hw-hud: cannot read system counters', error)
        release()
        return () => {}
      }
    } else if (sampler.latest !== null && sampler.latest !== undefined) {
      client.send(encode(sampler.latest))
    }
    schedule()

    let active = true
    return () => {
      if (!active) return
      active = false
      clients.delete(client)
      if (clients.size === 0) release()
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearTimers()
    for (const client of [...clients]) {
      try { client.close?.() } catch { /* ignore */ }
    }
    clients.clear()
    release()
  }

  return {
    subscribe,
    dispose,
    get intervalMs() { return intervalMs },
    get size() { return clients.size },
    get sampling() { return baseTimer !== null || intervalTimer !== null },
  }
}
