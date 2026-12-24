import test from 'node:test'
import assert from 'node:assert/strict'
import { createMonitorHub } from '../lib/hub.js'

test('hub shares one baseline, primes a CPU tick and releases when the last reader leaves', async () => {
  let made = 0
  let ticked = 0
  let resets = 0
  const hub = createMonitorHub({
    intervalMs: 500,
    samplerFactory: () => {
      made += 1
      let n = 0
      return {
        latest: null,
        baseline() { this.latest = { n: 0 }; return this.latest },
        tick() { n += 1; ticked += 1; this.latest = { n }; return this.latest },
        reset() { resets += 1 },
      }
    },
  })

  const framesA = []
  const a = hub.subscribe({ send: (frame) => framesA.push(frame), close() {} })
  assert.equal(made, 1)
  assert.equal(hub.size, 1)
  assert.equal(framesA.length, 1)
  assert.equal(hub.sampling, true)

  await new Promise((resolve) => setTimeout(resolve, 380))
  assert.ok(ticked >= 1, 'a prime tick should have fired')
  assert.ok(framesA.length >= 2, 'both the baseline and the primed sample should arrive')

  const framesB = []
  const b = hub.subscribe({ send: (frame) => framesB.push(frame), close() {} })
  assert.equal(made, 1, 'second reader shares the sampler')
  assert.ok(framesB.length >= 1, 'second reader receives the latest snapshot immediately')

  a()
  assert.equal(hub.size, 1)
  assert.equal(resets, 0)
  b()
  assert.equal(hub.size, 0)
  assert.equal(resets, 1, 'the sampler is released when the last reader leaves')
  assert.equal(hub.sampling, false)

  hub.dispose()
})
