/**
 * Host half of the hardware HUD bundle.
 *
 * It registers one exact, authenticated GET route below /api that returns a
 * Server-Sent Events stream of plain-JSON samples. Only the owner of this DSH
 * profile can reach an exact route. The browser half opens the stream while
 * the page is visible and closes it while hidden, so the shared sampler (see
 * lib/hub.js) has no timer at all when nobody is watching.
 */
import { createMonitorHub } from './lib/hub.js'
import { createSystemSampler } from './lib/sampler.js'
import { createWindowsSensors } from './lib/win-sensors.js'

export const name = 'dsh-hw-hud'

/** Exact authenticated route below /api served by the Host connection. */
const STREAM_PATH = '/api/dsh-hw-hud/stream'

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store, no-transform',
  'x-accel-buffering': 'no',
}

/**
 * Mount the Host half.
 * @param ctx - plugin Context.
 * @param config - the row config; intervalMs (500..10000) is read in hub.js.
 */
export function apply(ctx, config) {
  const hub = createMonitorHub({
    intervalMs: config?.intervalMs,
    logger: ctx?.logger,
    samplerFactory: ({ intervalMs }) => createSystemSampler({
      intervalMs,
      sensors: createWindowsSensors(),
    }),
  })
  ctx.effect(() => () => { hub.dispose() }, 'dsh-hw-hud: sampler cleanup')

  async function stream(request) {
    if (request.method !== 'GET') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET' } })
    }
    let stopStream = null
    const body = new ReadableStream({
      start(controller) {
        let closed = false
        let unsubscribe = null
        const finish = () => {
          if (closed) return
          closed = true
          request.signal.removeEventListener('abort', abort)
          if (unsubscribe !== null) {
            try { unsubscribe() } catch { /* ignore */ }
            unsubscribe = null
          }
          try { controller.close() } catch { /* the reader may already be gone */ }
        }
        const abort = () => finish()
        stopStream = finish
        if (request.signal.aborted) { finish(); return }
        request.signal.addEventListener('abort', abort, { once: true })
        try {
          unsubscribe = hub.subscribe({
            send(frame) {
              if (closed) return
              // A stalled reader misses a sample instead of growing a queue.
              if (controller.desiredSize !== null && controller.desiredSize <= 0) return
              try { controller.enqueue(frame) } catch { finish() }
            },
            close() { finish() },
          })
        } catch (error) {
          try { ctx.logger?.warn?.('dsh-hw-hud: cannot subscribe the metrics stream', error) } catch { /* ignore */ }
          finish()
        }
      },
      cancel() { stopStream?.() },
    }, new CountQueuingStrategy({ highWaterMark: 1 }))
    return new Response(body, { status: 200, headers: SSE_HEADERS })
  }

  ctx.inject(['connection'], (scoped) => {
    const connection = typeof scoped.get === 'function' ? scoped.get('connection') : scoped.connection
    const register = connection?.fetch?.register
    if (typeof register !== 'function') {
      ctx.logger?.warn?.('dsh-hw-hud: connection.fetch is unavailable; the HUD stays hidden')
      return
    }
    scoped.effect(() => register.call(connection.fetch, {
      path: STREAM_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => stream(request),
    }), 'dsh-hw-hud: metrics stream')
  })
}
