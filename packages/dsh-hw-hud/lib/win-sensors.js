/**
 * Windows-side sensor readers for the hardware HUD.
 *
 * Everything here uses interfaces that already exist on the machine:
 *   - AMD Display Library (atiadlxx.dll) PMLog telemetry: CPU/GPU temperature,
 *     GPU activity, GPU/APU power and live memory clock.
 *   - PDH performance counters: RAPL CPU package power, per-engine GPU
 *     utilisation, GPU adapter LUID, and an ACPI thermal-zone fallback.
 *   - SMBIOS type 17: rated memory speed and module count.
 *
 * koffi is the FFI module DSH itself ships in the shared profile node_modules.
 * Nothing is installed, no service is started, and all calls are synchronous
 * on the Host event loop. A failed reader simply yields null fields; the HUD
 * keeps working with the basic os.cpus()/os.totalmem() readings.
 */
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'

let koffiState
let gpuMemoryTotalState

function loadKoffi() {
  if (koffiState !== undefined) return koffiState
  koffiState = null
  try {
    const own = createRequire(import.meta.url)
    koffiState = own('koffi')
    return koffiState
  } catch { /* fall through to the runtime locations below */ }
  const candidates = []
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  candidates.push(path.join(home, 'profiles', 'node_modules', 'package.json'))
  candidates.push(path.join(home, 'profiles', 'desktop', 'node_modules', 'package.json'))
  if (process.env.DSH_PROFILE_DIR) candidates.push(path.join(process.env.DSH_PROFILE_DIR, 'package.json'))
  if (process.env.DSH_INSTALL_DIR) candidates.push(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'app.asar', 'dsh', 'package.json'))
  for (const base of candidates) {
    try {
      koffiState = createRequire(base)('koffi')
      if (koffiState) return koffiState
    } catch { /* try the next location */ }
  }
  return koffiState
}

/** Total dedicated GPU memory from the display-adapter registry (QWORD; AdapterRAM's 32-bit cap is too small). */
function readGpuDedicatedTotalBytes() {
  if (gpuMemoryTotalState !== undefined) return gpuMemoryTotalState
  gpuMemoryTotalState = null
  try {
    const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
    const out = execFileSync(path.join(root, 'System32', 'reg.exe'), [
      'query',
      'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}',
      '/s', '/v', 'HardwareInformation.qwMemorySize',
    ], { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const values = []
    for (const line of out.split(/\r?\n/)) {
      const match = line.match(/REG_QWORD\s+(0x[0-9a-fA-F]+)/)
      if (match) {
        const bytes = Number.parseInt(match[1], 16)
        if (Number.isSafeInteger(bytes) && bytes > 0) values.push(bytes)
      }
    }
    if (values.length > 0) gpuMemoryTotalState = Math.max(...values)
  } catch { /* registry reader is optional */ }
  return gpuMemoryTotalState
}

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}
function round1(value) {
  return Math.round(value * 10) / 10
}
function validTemperature(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 150 ? round1(value) : null
}
function validPercent(value) {
  return typeof value === 'number' && Number.isFinite(value) ? round1(Math.min(100, Math.max(0, value))) : null
}
function validPower(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1000 ? round1(value) : null
}

function emptySensors() {
  return {
    available: false,
    sample() { return {} },
    dispose() {},
  }
}

/** Read rated memory speed/module count from SMBIOS type 17 (no WMI call). */
function readSmbiosMemory(koffi) {
  try {
    const kernel32 = koffi.load('kernel32.dll')
    const getTable = kernel32.func('uint32_t __stdcall GetSystemFirmwareTable(uint32_t signature, uint32_t tableId, void *buffer, uint32_t bufferSize)')
    const size = getTable(0x52534D42, 0, null, 0)
    if (!size) return null
    const buffer = Buffer.alloc(size)
    if (getTable(0x52534D42, 0, buffer, size) !== size) return null
    if (buffer.length < 8) return null
    const length = buffer.readUInt32LE(4)
    const end = Math.min(buffer.length, 8 + length)
    let offset = 8
    let configured = 0
    let rated = 0
    let modules = 0
    let typeCode = null
    let capacityMb = 0
    while (offset + 4 < end) {
      const type = buffer[offset]
      const blockLength = buffer[offset + 1]
      if (blockLength < 4) break
      if (type === 127) break
      if (type === 17 && offset + blockLength <= end && blockLength > 0x21) {
        const blockSize = buffer.readUInt16LE(offset + 0x0c)
        const speed = buffer.readUInt16LE(offset + 0x15)
        const configuredSpeed = buffer.readUInt16LE(offset + 0x20)
        const memType = buffer[offset + 0x12]
        if (blockSize > 0 && blockSize !== 0x7fff && speed > 0) {
          modules += 1
          capacityMb += blockSize
          rated = Math.max(rated, speed)
          configured = Math.max(configured, configuredSpeed > 0 ? configuredSpeed : speed)
          typeCode = memType
        }
      }
      let next = offset + blockLength
      while (next + 1 < end && !(buffer[next] === 0 && buffer[next + 1] === 0)) next += 1
      offset = next + 2
    }
    if (modules === 0) return null
    const typeName = typeCode === 34 ? 'DDR5' : typeCode === 26 ? 'DDR4' : typeCode === 24 ? 'DDR3' : null
    return {
      configuredMTs: configured || null,
      ratedMTs: rated || null,
      typeName,
      modules,
      capacityMb,
    }
  } catch {
    return null
  }
}

/**
 * AMD Display Library PMLog reader.
 * The context is created once per sampler and destroyed on dispose().
 */
function createAdlReader(koffi) {
  const adl = koffi.load('atiadlxx.dll')
  const suffix = Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36)
  const allocName = 'DshHudAlloc_' + suffix
  koffi.proto(allocName, 'void *', ['int'])
  const allocCallback = koffi.register((size) => koffi.alloc('uint8_t', Math.max(1, size)), allocName + ' *')
  let context = null
  let destroyed = false
  let adapterIndex = null
  let queryPmLog = null
  let mainDestroy = null
  const buffer = Buffer.alloc(2052)
  buffer.writeInt32LE(2052, 0)

  function cleanup() {
    if (destroyed) return
    destroyed = true
    if (context !== null && mainDestroy !== null) {
      try { mainDestroy(context) } catch { /* ignore */ }
    }
    try { koffi.unregister(allocCallback) } catch { /* ignore */ }
    context = null
  }

  try {
    const mainCreate = adl.func('int ADL2_Main_Control_Create(' + allocName + ' *callback, int enumConnectedAdapters, _Out_ uintptr_t *context)')
    mainDestroy = adl.func('int ADL2_Main_Control_Destroy(uintptr_t context)')
    const out = [0n]
    const status = mainCreate(allocCallback, 1, out)
    if (status !== 0 || out[0] === 0n) throw new Error('ADL2_Main_Control_Create status ' + status)
    context = out[0]
    queryPmLog = adl.func('int ADL2_New_QueryPMLogData_Get(uintptr_t context, int adapterIndex, void *out)')
  } catch (error) {
    cleanup()
    throw error
  }

  function readPmLog(index) {
    buffer.writeInt32LE(2052, 0)
    const rc = queryPmLog(context, index, buffer)
    if (rc !== 0) return false
    return true
  }

  function readSensor(id) {
    const offset = 4 + id * 8
    if (buffer.readInt32LE(offset) === 0) return null
    return buffer.readInt32LE(offset + 4)
  }

  return {
    sample() {
      if (destroyed || context === null) return {}
      let ok = adapterIndex !== null && readPmLog(adapterIndex)
      if (!ok) {
        adapterIndex = null
        for (let index = 0; index < 8; index += 1) {
          if (readPmLog(index)) { adapterIndex = index; ok = true; break }
        }
      }
      if (!ok) return {}
      const cpuTemp = validTemperature(readSensor(32))
      const gpuTemp = validTemperature(readSensor(28))
      const socTemp = validTemperature(readSensor(29))
      const gpuLoad = validPercent(readSensor(19))
      const cpuPower = validPower(readSensor(33))
      const gpuPower = validPower(readSensor(30))
      const apuPower = validPower(readSensor(23))
      const memClockRaw = readSensor(2)
      const gpuClockRaw = readSensor(1)
      const cpuClockRaw = readSensor(34)
      return {
        cpuTemperatureC: cpuTemp,
        socTemperatureC: socTemp,
        gpuTemperatureC: gpuTemp,
        gpuLoadPercent: gpuLoad,
        cpuPowerAdlW: cpuPower,
        gpuPowerW: gpuPower,
        systemPowerW: apuPower,
        memoryClockMHz: memClockRaw !== null && memClockRaw > 100 && memClockRaw < 20000 ? memClockRaw : null,
        gpuClockMHz: gpuClockRaw !== null && gpuClockRaw > 0 ? gpuClockRaw : null,
        cpuClockMHz: cpuClockRaw !== null && cpuClockRaw > 0 ? cpuClockRaw : null,
      }
    },
    dispose() {
      cleanup()
    },
  }
}

/**
 * PDH reader for RAPL package power, GPU engine utilisation, the GPU LUID
 * (from adapter memory) and the ACPI thermal-zone fallback.
 */
function createPdhReader(koffi) {
  const pdh = koffi.load('pdh.dll')
  const open = pdh.func('int32_t __stdcall PdhOpenQueryW(str16, uint64_t, _Out_ uint64_t *query)')
  const add = pdh.func('int32_t __stdcall PdhAddEnglishCounterW(uint64_t query, str16 path, uint64_t userData, _Out_ uint64_t *counter)')
  const collect = pdh.func('int32_t __stdcall PdhCollectQueryData(uint64_t query)')
  const close = pdh.func('int32_t __stdcall PdhCloseQuery(uint64_t query)')
  const getValue = pdh.func('int32_t __stdcall PdhGetFormattedCounterValue(uint64_t counter, uint32_t format, void *type, void *value)')
  const getArray = pdh.func('int32_t __stdcall PdhGetFormattedCounterArrayW(uint64_t counter, uint32_t format, _Inout_ uint32_t *size, _Inout_ uint32_t *count, void *buffer)')

  const queryOut = [0n]
  const opened = open(null, 0n, queryOut)
  if (opened !== 0 || queryOut[0] === 0n) throw new Error('PdhOpenQueryW status ' + opened)
  const query = queryOut[0]
  let closed = false

  function addCounter(counterPath) {
    const out = [0n]
    const rc = add(query, counterPath, 0n, out)
    return rc === 0 && out[0] !== 0n ? out[0] : null
  }

  const cpuPowerCounter = addCounter('\\Energy Meter(rapl_package0_pkg)\\Power')
  const gpuEngineCounter = addCounter('\\GPU Engine(*)\\Utilization Percentage')
  const gpuMemoryCounter = addCounter('\\GPU Adapter Memory(*)\\Dedicated Usage')
  const gpuMemorySharedCounter = addCounter('\\GPU Adapter Memory(*)\\Shared Usage')
  const thermalCounter = addCounter('\\Thermal Zone Information(*)\\High Precision Temperature')

  const engineBuffer = { buf: Buffer.alloc(262144), handle: gpuEngineCounter }
  const memoryBuffer = { buf: Buffer.alloc(4096), handle: gpuMemoryCounter }
  const memorySharedBuffer = { buf: Buffer.alloc(4096), handle: gpuMemorySharedCounter }
  const thermalBuffer = { buf: Buffer.alloc(4096), handle: thermalCounter }
  const singleValue = Buffer.alloc(16)
  const startedAt = Date.now()
  let gpuLuid = null

  try { collect(query) } catch { /* the first sample will retry */ }

  function readArray(state) {
    if (state.handle === null) return null
    let size = [state.buf.length]
    let count = [0]
    let rc = getArray(state.handle, 0x200, size, count, state.buf)
    if ((rc >>> 0) === 0x800007d2 || (rc === 0 && size[0] > state.buf.length)) {
      state.buf = Buffer.alloc(Math.max(size[0], state.buf.length * 2))
      size = [state.buf.length]
      count = [0]
      rc = getArray(state.handle, 0x200, size, count, state.buf)
    }
    if (rc !== 0 || count[0] === 0) return null
    const items = []
    for (let index = 0; index < count[0]; index += 1) {
      const base = index * 24
      const namePtr = state.buf.readBigUInt64LE(base)
      const status = state.buf.readUInt32LE(base + 8)
      const value = state.buf.readDoubleLE(base + 16)
      if (status !== 0 || namePtr === 0n) continue
      let name = ''
      try {
        const units = koffi.decode(namePtr, 'uint16_t', 112)
        let end = 0
        while (end < units.length && units[end] !== 0) end += 1
        name = String.fromCharCode.apply(null, Array.from(units.slice(0, end)))
      } catch { continue }
      items.push({ name, value })
    }
    return items
  }

  function readCpuPower() {
    if (cpuPowerCounter === null) return null
    const rc = getValue(cpuPowerCounter, 0x200, null, singleValue)
    if (rc !== 0) return null
    const status = singleValue.readUInt32LE(0)
    if (status !== 0) return null
    const raw = singleValue.readDoubleLE(8)
    if (!Number.isFinite(raw) || raw < 0 || raw > 500000) return null
    // The Power counter is reported in milliwatts.
    return round1(raw / 1000)
  }

  function luidFromAdapterName(name) {
    const match = /^luid_0x([0-9a-fA-F]{8})_0x([0-9a-fA-F]{8})_phys_\d+$/i.exec(name)
    return match === null ? null : (match[1] + match[2]).toLowerCase()
  }

  function readGpuMemory() {
    const dedicated = readArray(memoryBuffer)
    if (dedicated === null) return null
    const shared = readArray(memorySharedBuffer)
    const dedicatedByLuid = new Map()
    let best = -1
    let bestLuid = null
    for (const adapter of dedicated) {
      const luid = luidFromAdapterName(adapter.name)
      if (luid === null) continue
      dedicatedByLuid.set(luid, adapter.value)
      if (adapter.value > best) { best = adapter.value; bestLuid = luid }
    }
    if (gpuLuid === null || !dedicatedByLuid.has(gpuLuid)) {
      gpuLuid = best > 0 ? bestLuid : null
    }
    if (gpuLuid === null) return null
    let sharedBytes = null
    if (shared !== null) {
      for (const adapter of shared) {
        if (luidFromAdapterName(adapter.name) === gpuLuid) { sharedBytes = adapter.value; break }
      }
    }
    return {
      usedBytes: Math.max(0, dedicatedByLuid.get(gpuLuid) ?? 0),
      sharedBytes: sharedBytes === null ? null : Math.max(0, sharedBytes),
    }
  }

  function readGpuEngineLoad() {
    const engines = readArray(engineBuffer)
    if (engines === null) return null
    const totals = new Map()
    for (const engine of engines) {
      const match = /^pid_\d+_luid_0x([0-9a-fA-F]{8})_0x([0-9a-fA-F]{8})_phys_\d+_eng_\d+_engtype_(.+)$/i.exec(engine.name)
      if (match === null) continue
      const luid = (match[1] + match[2]).toLowerCase()
      if (gpuLuid !== null && luid !== gpuLuid) continue
      if (!Number.isFinite(engine.value) || engine.value <= 0) continue
      const key = match[3]
      totals.set(key, (totals.get(key) || 0) + engine.value)
    }
    if (totals.size === 0) return 0
    let max = 0
    for (const value of totals.values()) if (value > max) max = value
    return validPercent(max)
  }

  function readThermalZone() {
    const zones = readArray(thermalBuffer)
    if (zones === null || zones.length === 0) return null
    const value = zones[0].value
    if (!Number.isFinite(value)) return null
    const celsius = value > 1000 ? value / 10 - 273.15 : value
    return validTemperature(celsius)
  }

  return {
    sample() {
      if (closed || query === null) return {}
      try { collect(query) } catch { return {} }
      const gpuMemory = readGpuMemory()
      return {
        // The first PDH interval is too short to be a meaningful average.
        cpuPowerW: Date.now() - startedAt >= 900 ? readCpuPower() : null,
        gpuEngineLoadPercent: readGpuEngineLoad(),
        gpuMemoryUsedBytes: gpuMemory === null ? null : gpuMemory.usedBytes,
        gpuMemorySharedBytes: gpuMemory === null ? null : gpuMemory.sharedBytes,
        thermalZoneC: readThermalZone(),
      }
    },
    dispose() {
      if (closed) return
      closed = true
      try { close(query) } catch { /* ignore */ }
    },
  }
}

/**
 * Create the combined Windows sensor reader. It is safe to call on any
 * platform; unsupported platforms simply get an empty reader.
 */
export function createWindowsSensors() {
  if (process.platform !== 'win32') return emptySensors()
  const koffi = loadKoffi()
  if (!koffi) return emptySensors()

  let adl = null
  let pdh = null
  let memory = null
  try { adl = createAdlReader(koffi) } catch { adl = null }
  try { pdh = createPdhReader(koffi) } catch { pdh = null }
  try { memory = readSmbiosMemory(koffi) } catch { memory = null }
  let gpuMemoryTotalBytes = null
  try { gpuMemoryTotalBytes = readGpuDedicatedTotalBytes() } catch { gpuMemoryTotalBytes = null }
  if (adl === null && pdh === null) return emptySensors()

  let disposed = false
  return {
    available: true,
    sample() {
      if (disposed) return {}
      let a = {}
      let p = {}
      if (adl !== null) { try { a = adl.sample() } catch { a = {} } }
      if (pdh !== null) { try { p = pdh.sample() } catch { p = {} } }
      const cpuTemperatureC = numberOrNull(a.cpuTemperatureC) ?? numberOrNull(p.thermalZoneC)
      const cpuPowerW = numberOrNull(p.cpuPowerW)
      return {
        cpuTemperatureC,
        cpuPowerW,
        gpuTemperatureC: numberOrNull(a.gpuTemperatureC),
        gpuEngineLoadPercent: numberOrNull(p.gpuEngineLoadPercent) ?? numberOrNull(a.gpuLoadPercent),
        gpuMemoryUsedBytes: numberOrNull(p.gpuMemoryUsedBytes),
        gpuMemorySharedBytes: numberOrNull(p.gpuMemorySharedBytes),
        gpuMemoryTotalBytes: numberOrNull(gpuMemoryTotalBytes),
        gpuPowerW: numberOrNull(a.gpuPowerW),
        systemPowerW: numberOrNull(a.systemPowerW),
        memoryClockMHz: numberOrNull(a.memoryClockMHz),
        memoryRatedMTs: memory === null ? null : memory.configuredMTs,
        memoryType: memory === null ? null : memory.typeName,
        memoryModules: memory === null ? null : memory.modules,
        fanRpm: null,
        cpuClockMHz: numberOrNull(a.cpuClockMHz),
        gpuClockMHz: numberOrNull(a.gpuClockMHz),
        socTemperatureC: numberOrNull(a.socTemperatureC),
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      try { if (adl !== null) adl.dispose() } catch { /* ignore */ }
      try { if (pdh !== null) pdh.dispose() } catch { /* ignore */ }
    },
  }
}
