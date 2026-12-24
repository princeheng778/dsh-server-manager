import test from 'node:test'
import assert from 'node:assert/strict'
import { cpuPercent, createSystemSampler, normalizeIntervalMs, perCorePercents } from '../lib/sampler.js'

test('normalizeIntervalMs clamps and defaults', () => {
  assert.equal(normalizeIntervalMs(undefined), 2000)
  assert.equal(normalizeIntervalMs('1500'), 1500)
  assert.equal(normalizeIntervalMs(100), 500)
  assert.equal(normalizeIntervalMs(999999), 10000)
  assert.equal(normalizeIntervalMs(Number.NaN), 2000)
  assert.equal(normalizeIntervalMs('nonsense'), 2000)
  assert.equal(normalizeIntervalMs(2000.4), 2000)
})

test('cpuPercent uses the busy share of the tick delta', () => {
  assert.equal(cpuPercent({ idle: 800, total: 1000 }, { idle: 850, total: 1200 }), 75)
  assert.equal(cpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 300 }), 100)
  assert.equal(cpuPercent({ idle: 100, total: 200 }, { idle: 200, total: 300 }), 0)
  assert.equal(cpuPercent({ idle: 1, total: 1 }, { idle: 1, total: 1 }), null)
  assert.equal(cpuPercent(null, { idle: 1, total: 1 }), null)
  assert.equal(cpuPercent({ idle: 10, total: 20 }, { idle: 5, total: 30 }), 100)
})

test('createSystemSampler primes once, computes the first CPU delta and caches disk reads', () => {
  let clock = 0
  let cpuCalls = 0
  const cpuSequence = [
    { idle: 800, total: 1000 },
    { idle: 850, total: 1200 },
    { idle: 950, total: 1400 },
  ]
  let diskCalls = 0
  const sampler = createSystemSampler({
    intervalMs: 2000,
    now: () => clock,
    cpus: [{ model: '  Test   CPU  ' }],
    readCpu: () => cpuSequence[Math.min(cpuCalls++, cpuSequence.length - 1)],
    readMemory: () => ({ usedBytes: 5, totalBytes: 10, percent: 50 }),
    readDisk: () => { diskCalls += 1; return { mount: 'C:', usedBytes: 40, totalBytes: 100, percent: 40 } },
    readUptime: () => 61.6,
    diskTtlMs: 30000,
  })

  const base = sampler.baseline()
  assert.equal(base.cpu.percent, null)
  assert.equal(base.cpu.cores, 1)
  assert.equal(base.cpu.model, 'Test CPU')
  assert.equal(base.uptimeSeconds, 62)
  assert.equal(base.intervalMs, 2000)
  assert.equal(diskCalls, 1)
  assert.equal(cpuCalls, 1)

  clock = 1000
  const first = sampler.tick()
  assert.equal(first.cpu.percent, 75)
  assert.equal(diskCalls, 1)
  assert.equal(sampler.latest, first)

  clock = 20000
  sampler.tick()
  assert.equal(diskCalls, 1)

  clock = 31000
  sampler.tick()
  assert.equal(diskCalls, 2)

  sampler.reset()
  assert.equal(sampler.latest, null)
})


test('perCorePercents computes each logical processor and leaves unknown deltas null', () => {
  const previous = [{ idle: 50, total: 150 }, { idle: 50, total: 150 }, { idle: 20, total: 40 }]
  const current = [{ idle: 100, total: 300 }, { idle: 80, total: 200 }, { idle: 20, total: 40 }]
  assert.deepEqual(perCorePercents(previous, current), [66.7, 40, null])
  assert.equal(perCorePercents(null, current), null)
})

test('sampler merges per-core loads and optional Windows telemetry into the snapshot', () => {
  const cpuStates = [
    { idle: 100, total: 300, cores: [{ idle: 50, total: 150 }, { idle: 50, total: 150 }] },
    { idle: 180, total: 500, cores: [{ idle: 100, total: 300 }, { idle: 80, total: 200 }] },
  ]
  let cpuIndex = 0
  let disposed = 0
  const sensors = {
    sample: () => ({
      cpuTemperatureC: 55.4, cpuPowerW: 22.5, gpuTemperatureC: 43.2,
      gpuEngineLoadPercent: 18.2, gpuMemoryUsedBytes: 2800000000, gpuMemorySharedBytes: 680000000, gpuMemoryTotalBytes: 8589934592, gpuPowerW: 7.1,
      systemPowerW: 41.3, memoryClockMHz: 2780, memoryRatedMTs: 5600,
      memoryType: 'DDR5', memoryModules: 2, fanRpm: null, socTemperatureC: 61.2,
    }),
    dispose: () => { disposed += 1 },
  }
  const sampler = createSystemSampler({
    intervalMs: 2000,
    cpus: [{ model: '  Test   CPU  ' }, { model: '  Test   CPU  ' }],
    readCpu: () => cpuStates[cpuIndex++],
    readMemory: () => ({ usedBytes: 5, totalBytes: 10, percent: 50 }),
    readDisk: () => ({ mount: 'C:', usedBytes: 40, totalBytes: 100, percent: 40 }),
    readUptime: () => 61.6,
    sensors,
  })
  const base = sampler.baseline()
  assert.equal(base.cpu.percent, null)
  assert.equal(base.cpu.perCore, null)
  assert.equal(base.cpu.temperatureC, 55.4)
  assert.equal(base.gpu.temperatureC, 43.2)
  assert.equal(base.memory.ratedMTs, 5600)
  assert.equal(base.memory.type, 'DDR5')
  assert.equal(base.systemPowerW, 41.3)
  assert.equal(base.fanRpm, null)

  const next = sampler.tick()
  assert.equal(next.cpu.percent, 60)
  assert.deepEqual(next.cpu.perCore, [66.7, 40])
  assert.equal(next.cpu.temperatureC, 55.4)
  assert.equal(next.cpu.powerW, 22.5)
  assert.equal(next.gpu.engineLoadPercent, 18.2)
  assert.equal(next.gpu.memoryUsedBytes, 2800000000)
  assert.equal(next.gpu.memorySharedBytes, 680000000)
  assert.equal(next.gpu.memoryTotalBytes, 8589934592)
  assert.equal(next.gpu.memoryClockMHz, 2780)
  assert.equal(next.gpu.powerW, 7.1)
  assert.equal(next.socTemperatureC, 61.2)

  sampler.dispose()
  assert.equal(disposed, 1)
  assert.equal(sampler.latest, null)
})
