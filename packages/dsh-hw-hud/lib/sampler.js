/**
 * Low-overhead host sampling for the hardware HUD.
 *
 * Basic counters come straight from Node: os.cpus() tick totals (overall and
 * per logical processor), total/available memory, os.uptime() and one
 * statfsSync on the system drive per 30 seconds. Optional Windows-specific
 * telemetry (CPU/GPU temperature, power, GPU activity, memory clock) is
 * supplied by lib/win-sensors.js and merged when present.
 *
 * All sources are injected by tests; without a sensors argument this module
 * only reads the Node built-ins.
 */
import os from 'node:os'
import { statfsSync } from 'node:fs'

/** Default time between samples (milliseconds). */
export const DEFAULT_INTERVAL_MS = 2000
/** Smallest accepted interval (milliseconds). */
export const MIN_INTERVAL_MS = 500
/** Largest accepted interval (milliseconds). */
export const MAX_INTERVAL_MS = 10000
/** Disk capacity changes slowly; re-read it at most this often. */
export const DISK_TTL_MS = 30000

/** Coerce any config value to a bounded whole-millisecond interval. */
export function normalizeIntervalMs(value) {
  let parsed = NaN
  if (typeof value === 'number') parsed = value
  else if (typeof value === 'string' && value.trim() !== '') parsed = Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_INTERVAL_MS
  return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.round(parsed)))
}

function count(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Cumulative CPU tick counters, both summed and per logical processor. */
export function readCpuCounters(cpus = os.cpus()) {
  let idle = 0
  let total = 0
  const cores = []
  for (const cpu of cpus) {
    const times = cpu?.times
    if (times === undefined || times === null) continue
    const idleTicks = count(times.idle)
    const totalTicks = count(times.user) + count(times.nice) + count(times.sys) + idleTicks + count(times.irq)
    cores.push({ idle: idleTicks, total: totalTicks })
    idle += idleTicks
    total += totalTicks
  }
  return { idle, total, cores }
}

/** Backwards-compatible summed form. */
export function readCpuTotals(cpus = os.cpus()) {
  const counters = readCpuCounters(cpus)
  return { idle: counters.idle, total: counters.total }
}

/**
 * Busy CPU share between two tick totals, as a 0..100 percent with one
 * decimal. Null when there is no usable delta (first sample, counter reset).
 */
export function cpuPercent(previous, current) {
  if (previous === null || previous === undefined || current === null || current === undefined) return null
  const totalDelta = current.total - previous.total
  if (!(totalDelta > 0)) return null
  let idleDelta = current.idle - previous.idle
  if (idleDelta < 0) idleDelta = 0
  else if (idleDelta > totalDelta) idleDelta = totalDelta
  const percent = (1 - idleDelta / totalDelta) * 100
  return Math.round(Math.min(100, Math.max(0, percent)) * 10) / 10
}

/** Per-logical-processor busy shares; entries without a delta are null. */
export function perCorePercents(previous, current) {
  if (!Array.isArray(previous) || !Array.isArray(current)) return null
  const count = Math.max(previous.length, current.length)
  const result = new Array(count).fill(null)
  for (let index = 0; index < count; index += 1) {
    const p = previous[index]
    const c = current[index]
    if (p === undefined || c === undefined) continue
    result[index] = cpuPercent(p, c)
  }
  return result
}

function ratio(used, total) {
  if (!(total > 0)) return 0
  return Math.round(Math.min(100, Math.max(0, (used / total) * 100)) * 10) / 10
}

/** Physical memory in use (total minus available), in bytes. */
export function readMemory() {
  const totalBytes = os.totalmem()
  const freeBytes = os.freemem()
  const usedBytes = Math.max(0, totalBytes - freeBytes)
  return { usedBytes, totalBytes, percent: ratio(usedBytes, totalBytes) }
}

/** Usage of the system drive; null when this platform has no usable statfs. */
export function readDisk() {
  try {
    const windows = process.platform === 'win32'
    const drive = windows ? (process.env.SystemDrive || 'C:').replace(/[\\/]+$/, '') : ''
    const stats = statfsSync(windows ? drive + '\\' : '/')
    const blockSize = Number(stats.bsize)
    const totalBytes = Number(stats.blocks) * blockSize
    const availableBytes = Number(stats.bavail ?? stats.bfree) * blockSize
    if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null
    const usedBytes = Math.max(0, totalBytes - availableBytes)
    return {
      mount: windows ? drive : '/',
      usedBytes,
      totalBytes,
      percent: ratio(usedBytes, totalBytes),
    }
  } catch {
    return null
  }
}

function cleanNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10) / 10 : null
}

/**
 * One stateful sampler: baseline() records the CPU counters and returns the
 * first snapshot (CPU still undefined), then tick() returns the next snapshot.
 * All sources may be injected for deterministic tests.
 */
export function createSystemSampler(options = {}) {
  const intervalMs = normalizeIntervalMs(options.intervalMs)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const readCpu = typeof options.readCpu === 'function' ? options.readCpu : readCpuCounters
  const readMem = typeof options.readMemory === 'function' ? options.readMemory : readMemory
  const readDiskStats = typeof options.readDisk === 'function' ? options.readDisk : readDisk
  const readUptime = typeof options.readUptime === 'function' ? options.readUptime : () => os.uptime()
  const diskTtlMs = typeof options.diskTtlMs === 'number' ? options.diskTtlMs : DISK_TTL_MS
  const sensors = options.sensors ?? null
  const cpus = Array.isArray(options.cpus) ? options.cpus : os.cpus()
  const cores = cpus.length
  const rawModel = cpus.length > 0 && typeof cpus[0]?.model === 'string'
    ? cpus[0].model.replace(/\s+/g, ' ').trim()
    : ''

  let previous = null
  let previousCores = null
  let latest = null
  let disk = null
  let diskAt = -Infinity

  function diskSnapshot() {
    const at = now()
    if (diskAt === -Infinity || at - diskAt >= diskTtlMs) {
      disk = readDiskStats()
      diskAt = at
    }
    return disk
  }

  function readAdvanced() {
    if (sensors === null || typeof sensors.sample !== 'function') return null
    try { return sensors.sample() ?? null } catch { return null }
  }

  function makeSnapshot(percent, perCore, advanced) {
    const a = advanced ?? {}
    const memory = readMem()
    return {
      at: now(),
      intervalMs,
      cpu: {
        percent,
        cores,
        model: rawModel.length > 0 ? rawModel : null,
        perCore: perCore ?? null,
        temperatureC: cleanNumber(a.cpuTemperatureC),
        powerW: cleanNumber(a.cpuPowerW),
        clockMHz: cleanNumber(a.cpuClockMHz),
      },
      memory: {
        ...memory,
        ratedMTs: cleanNumber(a.memoryRatedMTs),
        type: typeof a.memoryType === 'string' ? a.memoryType : null,
        modules: cleanNumber(a.memoryModules),
      },
      gpu: {
        temperatureC: cleanNumber(a.gpuTemperatureC),
        engineLoadPercent: cleanNumber(a.gpuEngineLoadPercent),
        memoryUsedBytes: cleanNumber(a.gpuMemoryUsedBytes),
        memorySharedBytes: cleanNumber(a.gpuMemorySharedBytes),
        memoryTotalBytes: cleanNumber(a.gpuMemoryTotalBytes),
        memoryClockMHz: cleanNumber(a.memoryClockMHz),
        powerW: cleanNumber(a.gpuPowerW),
        clockMHz: cleanNumber(a.gpuClockMHz),
      },
      systemPowerW: cleanNumber(a.systemPowerW),
      fanRpm: cleanNumber(a.fanRpm),
      socTemperatureC: cleanNumber(a.socTemperatureC),
      disk: diskSnapshot(),
      uptimeSeconds: Math.max(0, Math.round(readUptime())),
    }
  }

  function baseline() {
    const cpuState = readCpu()
    previous = { idle: cpuState.idle, total: cpuState.total }
    previousCores = Array.isArray(cpuState.cores) ? cpuState.cores : null
    latest = makeSnapshot(null, null, readAdvanced())
    return latest
  }

  function tick() {
    if (previous === null) return baseline()
    const cpuState = readCpu()
    const percent = cpuPercent(previous, cpuState) ?? (latest === null ? null : latest.cpu.percent)
    const perCore = previousCores !== null && Array.isArray(cpuState.cores)
      ? perCorePercents(previousCores, cpuState.cores)
      : null
    previous = { idle: cpuState.idle, total: cpuState.total }
    previousCores = Array.isArray(cpuState.cores) ? cpuState.cores : null
    latest = makeSnapshot(percent, perCore, readAdvanced())
    return latest
  }

  function reset() {
    previous = null
    previousCores = null
    latest = null
    disk = null
    diskAt = -Infinity
  }

  function dispose() {
    reset()
    try { sensors?.dispose?.() } catch { /* ignore */ }
  }

  return {
    intervalMs,
    get latest() { return latest },
    baseline,
    tick,
    reset,
    dispose,
  }
}
