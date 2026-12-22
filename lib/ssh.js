/**
 * SSH transport for the server manager.
 *
 * The transport runs the user's own OpenSSH client as a child process instead
 * of reimplementing the protocol, so host-key trust (known_hosts), ssh_config,
 * agent identities, and ProxyJump keep working exactly as they do in a shell.
 *
 * Password authentication needs a helper the OpenSSH CLI can drive without a
 * TTY: `sshpass` on POSIX, or PuTTY's `plink` on Windows. Both are detected at
 * runtime; when neither exists the caller receives an actionable failure
 * instead of a hanging prompt.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

/** OpenSSH options every invocation shares. */
const BASE_OPTIONS = [
  '-o', 'ConnectTimeout=8',
  '-o', 'ServerAliveInterval=15',
  '-o', 'ServerAliveCountMax=2',
  '-o', 'StrictHostKeyChecking=accept-new',
]

/** Remote script that prints one labelled block per probe section. */
export const PROBE_SCRIPT = [
  'echo "###hostname"; hostname 2>/dev/null || uname -n 2>/dev/null',
  'echo "###uname"; uname -srm 2>/dev/null',
  'echo "###os"; grep -E \'^PRETTY_NAME=\' /etc/os-release 2>/dev/null | head -n 1',
  'echo "###uptime"; cat /proc/uptime 2>/dev/null; uptime 2>/dev/null',
  'echo "###loadavg"; cat /proc/loadavg 2>/dev/null',
  'echo "###nproc"; nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null',
  'echo "###meminfo"; head -n 5 /proc/meminfo 2>/dev/null',
  'echo "###mem"; free -b 2>/dev/null | head -n 3',
  'echo "###disk"; df -kP 2>/dev/null | head -n 24',
  'echo "###users"; who 2>/dev/null | wc -l',
  'echo "###date"; date -u "+%Y-%m-%dT%H:%M:%SZ" 2>/dev/null',
  'echo "###cpustat"; grep -E \'^cpu \' /proc/stat 2>/dev/null',
  'sleep 0.4',
  'echo "###cpustat2"; grep -E \'^cpu \' /proc/stat 2>/dev/null',
  'echo "###end"',
].join('\n')

const TOOL_CACHE = new Map()
let askpassDir

/** Find an executable on PATH without spawning it. */
export function findOnPath(name) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : ['']
  const dirs = String(process.env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext)
      try {
        if (existsSync(candidate)) return candidate
      } catch {
        /* an unreadable PATH entry is simply not a match */
      }
    }
  }
  return undefined
}

/** Report which credential helpers this machine has. */
export function transportInfo() {
  const ssh = findOnPath('ssh')
  const sshpass = process.platform === 'win32' ? undefined : findOnPath('sshpass')
  const plink = process.platform === 'win32' ? findOnPath('plink') : undefined
  return {
    platform: process.platform,
    ssh: ssh !== undefined,
    sshPath: ssh ?? null,
    sshpass: sshpass !== undefined,
    plink: plink !== undefined,
    passwordSupport: sshpass !== undefined || plink !== undefined,
  }
}

function sshBinary() {
  return sshClient ??= findOnPath('ssh') ?? 'ssh'
}
let sshClient

/**
 * Build one `ssh` argv. The command travels as a single argument, so no local
 * shell ever sees it; the remote login shell runs it. `options.tty` forces a
 * remote pseudo-terminal, which an interactive shell needs.
 */
export function buildSshArgs(server, command, options = {}) {
  const args = [...BASE_OPTIONS]
  const passwordAuth = options.passwordAuth === true
  if (options.tty === true) args.push('-tt')
  if (passwordAuth) {
    args.push('-o', 'BatchMode=no', '-o', 'NumberOfPasswordPrompts=1')
    args.push('-o', 'PubkeyAuthentication=no')
    args.push('-o', 'PreferredAuthentications=password,keyboard-interactive')
  } else {
    args.push('-o', 'BatchMode=yes')
  }
  if (server.port !== undefined && server.port !== null) args.push('-p', String(server.port))
  if (!passwordAuth && server.auth === 'key' && server.keyPath) {
    args.push('-i', server.keyPath, '-o', 'IdentitiesOnly=yes')
  }
  // An interactive session must survive a quiet minute; the shared keepalives
  // already cover the transport.
  args.push(`${server.user ? `${server.user}@` : ''}${server.host}`)
  if (typeof command === 'string' && command.length > 0) args.push(command)
  return args
}

/** Build one `plink` argv (Windows password path). */
function buildPlinkArgs(server, password, command) {
  const args = ['-ssh', '-batch']
  if (server.port !== undefined) args.push('-P', String(server.port))
  args.push('-pw', password)
  args.push(`${server.user ? `${server.user}@` : ''}${server.host}`)
  if (typeof command === 'string' && command.length > 0) args.push(command)
  return args
}

/**
 * Run one process and collect its bounded output.
 * @returns {Promise<{code:number, stdout:string, stderr:string, timedOut?:boolean, spawnError?:string}>}
 */
export function runProcess(command, args, options = {}) {
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 20000)
  const input = options.input === undefined || options.input === null ? undefined : String(options.input)
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(command, args, {
        windowsHide: true,
        env: { ...process.env, ...(options.env ?? {}) },
        stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: messageOf(error), spawnError: messageOf(error) })
      return
    }
    if (input !== undefined) {
      // Feed one stdin payload (for example a sudo password) without putting
      // it on a command line, then close the stream so the remote command ends.
      child.stdin?.on('error', () => {
        /* the process may exit before reading its input */
      })
      try {
        child.stdin?.end(input)
      } catch {
        /* a spawn that failed has no usable stdin */
      }
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    let timer
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(result)
    }
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 512 * 1024) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 128 * 1024) stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      finish({ code: -1, stdout, stderr: stderr + messageOf(error), spawnError: messageOf(error) })
    })
    child.on('close', (code) => finish({ code: code ?? -1, stdout, stderr }))
    timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* the process already exited */
      }
      finish({ code: -1, stdout, stderr, timedOut: true })
    }, timeoutMs)
    timer.unref?.()
  })
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

async function ensureAskpassHelper() {
  if (askpassDir !== undefined) return join(askpassDir, process.platform === 'win32' ? 'askpass.cmd' : 'askpass.sh')
  const dir = join(tmpdir(), `dsh-server-manager-${process.pid}-${Date.now().toString(36)}`)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') {
    const file = join(dir, 'askpass.cmd')
    await writeFile(file, '@echo off\r\necho %DSM_SSH_PASSWORD%\r\n', 'utf8')
    askpassDir = dir
    return file
  }
  const file = join(dir, 'askpass.sh')
  await writeFile(file, '#!/bin/sh\nprintf \'%s\\n\' "$DSM_SSH_PASSWORD"\n', 'utf8')
  await chmod(file, 0o700)
  askpassDir = dir
  return file
}

/** Remove the helper directory created for this process. */
export async function disposeTransport() {
  if (askpassDir === undefined) return
  const dir = askpassDir
  askpassDir = undefined
  await rm(dir, { recursive: true, force: true }).catch(() => {})
}

/**
 * Execute one command on a server.
 * @returns {Promise<{code:number, stdout:string, stderr:string, timedOut?:boolean, transport:string}>}
 */
/**
 * Decide which local program carries one command and with which environment.
 * Every transport path (one-shot and streaming) builds its invocation here, so
 * password handling cannot drift between them.
 */
async function planInvocation(server, password, command, options = {}) {
  const tty = options.tty === true
  if (server.auth === 'password') {
    if (!password) throw new ServerManagerError('password-missing', 'No password is stored for this server')
    if (process.platform !== 'win32') {
      const sshpass = findOnPath('sshpass')
      if (sshpass !== undefined) {
        return {
          command: sshpass,
          args: ['-e', sshBinary(), ...buildSshArgs(server, command, { passwordAuth: true, tty })],
          env: { SSHPASS: password },
          transport: 'sshpass',
        }
      }
    } else {
      const plink = findOnPath('plink')
      if (plink !== undefined) {
        return { command: plink, args: buildPlinkArgs(server, password, command), env: {}, transport: 'plink' }
      }
    }
    const askpass = await ensureAskpassHelper()
    return {
      command: sshBinary(),
      args: buildSshArgs(server, command, { passwordAuth: true, tty }),
      env: {
        DISPLAY: process.env.DISPLAY ?? ':0',
        SSH_ASKPASS: askpass,
        SSH_ASKPASS_REQUIRE: 'force',
        DSM_SSH_PASSWORD: password,
      },
      transport: 'askpass',
    }
  }
  return { command: sshBinary(), args: buildSshArgs(server, command, { tty }), env: {}, transport: 'ssh' }
}

export async function runRemoteCommand(server, password, command, options = {}) {
  const plan = await planInvocation(server, password, command)
  const result = await runProcess(plan.command, plan.args, {
    env: plan.env,
    timeoutMs: options.timeoutMs ?? 20000,
    ...(options.input === undefined ? {} : { input: options.input }),
  })
  return { ...result, transport: plan.transport }
}

/** One error with a stable code the browser can branch on. */
export class ServerManagerError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'ServerManagerError'
    this.code = code
    this.detail = detail
  }
}

/** Translate a failed transport result into a stable, explainable failure. */
export function explainFailure(server, result) {
  const stderr = String(result.stderr ?? '').trim()
  const target = `${server.user ? `${server.user}@` : ''}${server.host}`
  if (result.spawnError !== undefined) {
    return new ServerManagerError('ssh-missing', `Cannot start the ssh client: ${result.spawnError}`)
  }
  if (result.timedOut === true) {
    return new ServerManagerError('ssh-timeout', `The ${target} connection timed out`, stderr)
  }
  const lower = stderr.toLowerCase()
  if (lower.includes('permission denied')) {
    const hint = result.transport === 'askpass' && process.platform === 'win32'
      ? ' Password authentication on Windows needs PuTTY plink on PATH; use a private key instead.'
      : ''
    return new ServerManagerError('ssh-auth', `Authentication to ${target} failed.${hint}`, stderr)
  }
  if (lower.includes('host key verification failed')) {
    return new ServerManagerError('ssh-host-key', `The host key of ${target} does not match the trusted key`, stderr)
  }
  if (lower.includes('could not resolve hostname')) {
    return new ServerManagerError('ssh-dns', `Cannot resolve the host name of ${target}`, stderr)
  }
  if (lower.includes('connection refused')) {
    return new ServerManagerError('ssh-refused', `${target} refused the connection`, stderr)
  }
  const detail = stderr
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^warning: (permanently added|identity file)/i.test(line))
    .slice(-3)
    .join('\n')
  return new ServerManagerError('ssh-failed', `The command on ${target} failed (exit code ${result.code})`, detail)
}

/** Collect the health probe from one server. */
export async function probeServer(server, password, options = {}) {
  const result = await runRemoteCommand(server, password, PROBE_SCRIPT, { timeoutMs: options.timeoutMs ?? 30000 })
  if (result.code !== 0 || result.timedOut === true) throw explainFailure(server, result)
  const metrics = parseSystemReport(result.stdout)
  return { metrics, raw: String(result.stdout ?? '').slice(0, 20000) }
}

/** Parse the labelled probe sections into typed metrics. */
export function parseSystemReport(text) {
  const sections = new Map()
  let current = null
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const heading = /^###([\w]+)/.exec(rawLine.trim())
    if (heading) {
      current = heading[1]
      sections.set(current, [])
      continue
    }
    if (current !== null) sections.get(current).push(rawLine)
  }
  const linesOf = (key) => (sections.get(key) ?? []).map((line) => line.trim()).filter(Boolean)
  const textOf = (key) => linesOf(key).join(' ').trim()
  const number = (value) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }

  const metrics = { hostname: textOf('hostname') || null, kernel: textOf('uname') || null }

  const osLine = textOf('os')
  const prettyName = /^PRETTY_NAME="?(.*?)"?$/.exec(osLine)
  metrics.os = prettyName ? prettyName[1] : osLine || null

  const uptimeLines = linesOf('uptime')
  const uptimeSeconds = number((uptimeLines[0] ?? '').split(/\s+/)[0])
  if (uptimeSeconds !== undefined) metrics.uptimeSeconds = Math.round(uptimeSeconds)
  if (uptimeLines.length > 1) metrics.uptimeText = uptimeLines.slice(1).join(' ').trim()

  const loadLine = textOf('loadavg')
  const loadFromProc = loadLine.split(/\s+/).slice(0, 3).map(number)
  const loadFromUptime = /load average[s]?:\s*([\d.,\s]+)/i.exec(metrics.uptimeText ?? '')
  if (loadFromProc.length === 3 && loadFromProc.every((value) => value !== undefined)) {
    metrics.loadAverage = loadFromProc
  } else if (loadFromUptime) {
    metrics.loadAverage = loadFromUptime[1].split(',').map((value) => number(value.trim())).filter((value) => value !== undefined)
  }

  const cpuCount = number(textOf('nproc').split(/\s+/)[0])
  if (cpuCount !== undefined && cpuCount > 0) metrics.cpuCount = cpuCount

  const memory = parseMeminfo(linesOf('meminfo')) ?? parseFreeBytes(linesOf('mem'))
  if (memory !== undefined) metrics.memory = memory

  const disks = parseDisks(linesOf('disk'))
  if (disks.length > 0) metrics.disks = disks

  const users = number(textOf('users'))
  if (users !== undefined) metrics.loggedInUsers = users

  const remoteTime = textOf('date')
  if (remoteTime) metrics.remoteTime = remoteTime

  const usage = cpuUsage(sections.get('cpustat')?.[0], sections.get('cpustat2')?.[0])
  if (usage !== undefined) metrics.cpuUsagePercent = usage

  return metrics
}

/** `/proc/meminfo` always reports kibibytes, so the unit needs no guessing. */
function parseMeminfo(lines) {
  const values = {}
  for (const line of lines) {
    const match = /^(MemTotal|MemFree|MemAvailable|Buffers|Cached):\s+(\d+)\s*kB/i.exec(line)
    if (match) values[match[1].toLowerCase()] = Number(match[2]) * 1024
  }
  const total = values.memtotal
  if (total === undefined || total <= 0) return undefined
  return memoryFromTotal(total, values.memavailable, values.memfree, (values.buffers ?? 0) + (values.cached ?? 0))
}

/** `free -b` reports bytes; used only when /proc/meminfo is unavailable. */
function parseFreeBytes(lines) {
  const header = lines.find((line) => /^mem:/i.test(line))
  const columns = (lines[0] ?? '').split(/\s+/).map((value) => value.toLowerCase())
  if (header === undefined) return undefined
  const fields = header.split(/\s+/)
  const values = {}
  for (let index = 1; index < fields.length && index < columns.length; index += 1) {
    const value = Number(fields[index])
    if (Number.isFinite(value)) values[columns[index]] = value
  }
  const total = values.total
  if (total === undefined || total <= 0) return undefined
  return memoryFromTotal(total, values.available, values.free, values['buff/cache'] ?? values.buffcache ?? 0)
}

function memoryFromTotal(total, available, free, cache) {
  const used = available !== undefined ? total - available : Math.max(0, total - (free ?? 0) - cache)
  return {
    totalBytes: Math.round(total),
    usedBytes: Math.round(used),
    availableBytes: Math.round(available ?? Math.max(0, total - used)),
    usedPercent: total > 0 ? Math.round((used / total) * 1000) / 10 : 0,
  }
}

function parseDisks(lines) {
  const disks = []
  for (const line of lines) {
    if (!/^\//.test(line) && !/^[A-Za-z]:/.test(line)) continue
    const fields = line.split(/\s+/)
    if (fields.length < 6) continue
    const [filesystem, size, used, available, capacity] = fields
    const mount = fields.slice(5).join(' ')
    const percent = Number(capacity.replace('%', ''))
    disks.push({
      filesystem,
      mount,
      sizeKb: Number(size),
      usedKb: Number(used),
      availableKb: Number(available),
      usedPercent: Number.isFinite(percent) ? percent : undefined,
    })
    if (disks.length >= 12) break
  }
  return disks
}

function cpuUsage(first, second) {
  const a = parseCpuLine(first)
  const b = parseCpuLine(second)
  if (a === undefined || b === undefined) return undefined
  const totalDelta = b.total - a.total
  const idleDelta = b.idle - a.idle
  if (totalDelta <= 0) return undefined
  const percent = ((totalDelta - idleDelta) / totalDelta) * 100
  return Math.min(100, Math.max(0, Math.round(percent * 10) / 10))
}

function parseCpuLine(line) {
  const match = /^cpu\s+([\d\s]+)$/.exec(String(line ?? '').trim())
  if (!match) return undefined
  const values = match[1].trim().split(/\s+/).map(Number)
  if (values.length < 4 || values.some((value) => !Number.isFinite(value))) return undefined
  const total = values.reduce((sum, value) => sum + value, 0)
  const idle = values[3] + (values[4] ?? 0)
  return { total, idle }
}

/** Clamp a requested terminal dimension into a sane range. */
function dimension(value, fallback, minimum, maximum) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.round(number)))
}

/**
 * Start one interactive remote shell on a remote pseudo-terminal.
 *
 * `ssh -tt` allocates the remote PTY even though this process has no terminal
 * of its own, and the bootstrap command sizes that PTY explicitly, because it
 * would otherwise default to 80x24 regardless of the panel. Output arrives
 * through `onData` as decoded text; keystrokes go to `write()`.
 * @returns {Promise<{cols:number, rows:number, transport:string, write(data:string):void, kill():void, dispose():void}>}
 */
export async function spawnRemoteShell(server, password, options = {}) {
  const cols = dimension(options.cols, 100, 20, 500)
  const rows = dimension(options.rows, 30, 6, 200)
  const bootstrap = `stty rows ${rows} cols ${cols} 2>/dev/null; exec "\${SHELL:-/bin/sh}" -l`
  const plan = await planInvocation(server, password, bootstrap, { tty: true })
  const onData = typeof options.onData === 'function' ? options.onData : () => {}
  const onExit = typeof options.onExit === 'function' ? options.onExit : () => {}
  // `spawnProcess` is a test seam: the interactive path is otherwise only
  // reachable with a live SSH server.
  const spawnProcess = typeof options.spawnProcess === 'function' ? options.spawnProcess : spawn
  const child = spawnProcess(plan.command, plan.args, {
    windowsHide: true,
    env: { ...process.env, TERM: 'xterm-256color', ...plan.env },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const decoder = new TextDecoder('utf-8')
  child.stdout?.on('data', (chunk) => {
    const text = decoder.decode(chunk, { stream: true })
    if (text.length > 0) onData(text)
  })
  // ssh-level diagnostics (host-key prompts, connection errors) belong in the
  // same view as the shell output the user is looking at.
  child.stderr?.on('data', (chunk) => {
    const text = decoder.decode(chunk, { stream: true })
    if (text.length > 0) onData(text)
  })
  let settled = false
  child.on('error', (error) => {
    if (settled) return
    settled = true
    onExit({ code: -1, error: messageOf(error) })
  })
  child.on('close', (code) => {
    if (settled) return
    settled = true
    const tail = decoder.decode()
    if (tail.length > 0) onData(tail)
    onExit({ code: code ?? -1 })
  })
  return {
    cols,
    rows,
    transport: plan.transport,
    write(data) {
      if (settled || child.stdin === null) return
      try {
        child.stdin.write(data)
      } catch {
        /* the session already ended */
      }
    },
    kill() {
      try {
        child.kill()
      } catch {
        /* already gone */
      }
    },
    dispose() {
      try {
        child.stdin?.end()
      } catch {
        /* already closed */
      }
      try {
        child.kill()
      } catch {
        /* already gone */
      }
    },
  }
}
