/**
 * Host half of the server manager bundle.
 *
 * The Host owns everything the browser cannot do: it keeps the saved server
 * list, stores SSH passwords in the credential store, runs the OpenSSH client,
 * and parses the health probe. The browser half talks to these operations
 * through exact `/api` Fetch routes, which the transport admits only for the
 * owner Peer and only after browser authentication.
 *
 * Saved servers live in this row's own Config; passwords live in credential
 * records addressed as `dsh-server-manager/<server id>`, so configuration never
 * carries a secret.
 */
import {
  disposeTransport,
  explainFailure,
  parseSystemReport,
  probeServer,
  runRemoteCommand,
  ServerManagerError,
  spawnRemoteShell,
  transportInfo,
} from './lib/ssh.js'
import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { buildInspectionReport, CLASSIFICATION_VERSION, INSPECT_PRIVILEGED_SCRIPT, INSPECT_SCRIPT } from './lib/inspect.js'
import { analyzeReport, buildAppChatPrompt, buildChatMessages, buildServerOpsChatPrompt, extractActionProposal, streamModel, streamingDisplayText } from './lib/ai.js'
import { ChatStore, CHAT_LIMITS, chatKey, trimChat } from './lib/chat.js'
import { buildAppAction, buildAppLookup, shellQuote } from './lib/actions.js'
import { adaptAuditEntry, AuditLog, clipAuditText } from './lib/audit.js'
import { TerminalHub } from './lib/terminal.js'
import { newServerId, normalizeServer, readServers, ServerEntryError } from './lib/servers.js'
import {
  buildUploadCommand,
  clampTimeout,
  confirmationPromptText,
  findAppRef,
  isDestructiveAction,
  isMutatingAction,
  listServerSummaries,
  mapActionError,
  normalizeUploadTarget,
  OPS_ERROR_CODES,
  OPS_LIMITS,
  OpsError,
  resolveServerRef,
  shapeCommandResult,
  summarizeReport,
  UPLOAD_LIMITS,
  wrapBase64,
} from './lib/ops.js'

/** Loader-facing name of the plugin. */
export const name = 'dsh-server-manager'
/** Host service consumed by the server-ops agent tool plugin; the value is provided in apply(). */
export const provide = 'serverOps'

/** Exact Fetch route prefix below `/api`. */
/** Directory and file that keep the last inspection per server across restarts. */
const DATA_DIR = process.env.DSH_HOME ? join(process.env.DSH_HOME, 'server-manager') : join(homedir(), '.dsh', 'server-manager')
/** Test seam: point all persisted server-manager data at another directory. */
const DATA_DIR_OVERRIDE = 'DSH_SERVER_MANAGER_DATA_DIR'
/** Test seam: point the trail at another file without touching the real one. */
const AUDIT_FILE_OVERRIDE = 'DSH_SERVER_MANAGER_AUDIT_FILE'
/** Bounded record set: one report is a few dozen kilobytes of plain JSON. */
const MAX_RECORDS = 20

let auditLog = null
/** The data directory; resolved lazily so tests can redirect it. */
function dataDirPath() {
  const override = process.env[DATA_DIR_OVERRIDE]
  return typeof override === 'string' && override.length > 0 ? override : DATA_DIR
}
/** The current audit store; resolved lazily so tests can redirect the file. */
function auditTrail() {
  const override = process.env[AUDIT_FILE_OVERRIDE]
  const file = typeof override === 'string' && override.length > 0 ? override : join(dataDirPath(), 'audit.jsonl')
  if (auditLog === null || auditLog.file !== file) auditLog = new AuditLog(file)
  return auditLog
}

/** Read the persisted inspection records; a missing or corrupt file is empty. */
function readRecords() {
  try {
    const value = JSON.parse(readFileSync(join(dataDirPath(), 'inspections.json'), 'utf8'))
    return value !== null && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

/** Write the records atomically, so a crash never leaves a half-written file. */
function writeRecords(records) {
  try {
    const dir = dataDirPath()
    const file = join(dir, 'inspections.json')
    mkdirSync(dir, { recursive: true })
    const temp = `${file}.tmp`
    writeFileSync(temp, JSON.stringify(records), 'utf8')
    renameSync(temp, file)
  } catch {
    /* persistence must never break an inspection */
  }
}

const ROUTE_PREFIX = '/api/dsh-server-manager'

/** Credential-record scope; every record is `<scope>/<server id>`. */
const CREDENTIAL_SCOPE = 'dsh-server-manager'

/** Headers that keep a live body uncompressed and unbuffered end to end. */
const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store, no-transform',
  'x-accel-buffering': 'no',
}

/** Largest saved server list. */
const MAX_SERVERS = 50

/**
 * System prompt guidance: server work is delegated to the dedicated server-ops
 * subagent. The saved server addresses are listed so a host remembered from
 * earlier turns, project notes, or an existing script is still recognized as a
 * saved server instead of being reached with a raw ssh/scp command.
 * @param {{ servers?: object[] }} state
 * @returns {string}
 */
export function serverOpsGuidance(state) {
  const lines = [
    '## Server operations',
    'The saved servers and their applications are managed by a dedicated server-ops subagent.',
    'For any action that inspects, starts, stops, restarts, reloads, upgrades, deploys on, or runs commands on a server, call the `server_ops` tool with a self-contained prompt: the server name or id, the application name, the exact goal, and any constraints.',
    'Do not use local shell or file tools to reach the saved servers.',
  ]
  const servers = Array.isArray(state?.servers) ? state.servers : []
  if (servers.length > 0) {
    lines.push('Saved servers:')
    for (const server of servers) {
      const target = `${server.user ? `${server.user}@` : ''}${server.host}${server.port !== undefined && server.port !== null ? `:${server.port}` : ''}`
      lines.push(`- ${server.name} (id ${server.id}) — ${target}`)
    }
  }
  lines.push(
    'Any ssh, scp, sftp, plink, or sshpass command aimed at one of these hosts or addresses — including an address remembered from earlier turns, project notes, or an existing script — is server work: do not run it through the local shell. Before using ssh or scp, call `server_list` to check whether the target is a saved server.',
    'Deploying local code or configuration to a saved server is server work too: delegate it to `server_ops`. The child can upload files with `server_upload` (server, path, localPath or content, optional encoding/mode — pass the absolute localPath for an existing local file) and run commands with `server_exec`; direct scp/ssh bypasses the approval flow and the server audit trail (操作留痕), so it must not be used.',
    'Read-only work (server_list, server_inspect, starting an application) needs no confirmation: delegate it directly.',
    'Changing work (stop, restart, reload, upgrade, server_exec, server_upload) needs the user\'s approval before the child runs it:',
    '1. If this session allows approvals, first call `server_confirm` with the server, the application and action, the exact command, or the upload path, and a short purpose. That shows the user an approval prompt. If the user approves, it returns a one-time `confirmation` token; include that token in the `server_ops` prompt and tell the child to pass it as the `confirmation` argument. If the user rejects or cancels, stop and report it; do not delegate the change.',
    '2. If `server_confirm` reports that approvals are disabled in this session (the danger-full-access preset), state the exact target and effect to the user, then delegate without a token; the child runs it directly in that mode.',
    'Relay any questions or confirmations the subagent returns to the user, and report its results verbatim, including exit codes and errors.',
  )
  return lines.join('\n')
}

/**
 * Effective approval policy for one agent's session, mirroring the approval
 * service: the session's logged override, else the configured default.
 * @param {object} approval - approval service.
 * @param {object} agent - the agent whose session decides.
 * @returns {'ask' | 'never'}
 */
function approvalPolicy(approval, agent) {
  try {
    const override = typeof approval.overrideOf === 'function' ? approval.overrideOf(agent.session) : undefined
    if (override === 'ask' || override === 'never') return override
    return approval.config?.policy === 'never' ? 'never' : 'ask'
  } catch {
    return 'ask'
  }
}

/**
 * Mount the Host half.
 * @param ctx - plugin Context.
 * @param config - this row's raw Config; only `servers` is read.
 */
export function apply(ctx, config) {
  const state = {
    servers: readServers(config ?? {}),
    /** Live probe cache: server id → status record. */
    status: new Map(),
    /** Last inspection report per server, so the AI pass need not resend it. */
    reports: new Map(),
    /** Last finished AI analysis per server, so re-entering keeps it. */
    analyses: new Map(),
    /** Isolated per-application conversations, keyed by server and application. */
    /** Manual classification overrides, keyed by server and application. */
    overrides: new Map(),
    chats: new ChatStore(),
    /** Password fallback for profiles without a credential store. */
    secrets: new Map(),
    /** Sudo-password fallback for profiles without a credential store. */
    sudoSecrets: new Map(),
    /** One-time user-confirmed tokens for destructive server operations: token → record. */
    confirmations: new Map(),
    /** Server-operations chat turns per server: server id → entries (user, assistant, tool). */
    opsChats: new Map(),
    /** Operations the chat proposed and the owner has not decided yet: proposal id → record. */
    proposals: new Map(),
  }
  // Inspection records outlive a restart: the panel shows the last run and its
  // analysis on the next launch instead of asking for a new inspection.
  const records = readRecords()
  for (const [serverId, report] of Object.entries(records.reports ?? {})) state.reports.set(serverId, report)
  for (const [serverId, analysis] of Object.entries(records.analyses ?? {})) state.analyses.set(serverId, analysis)
  for (const [serverId, kind] of Object.entries(records.overrides ?? {})) state.overrides.set(serverId, kind)
  const api = createApi(ctx, state)
  // The server-ops agent tool plugin reaches the same operations through this Host service.
  ctx.provide('serverOps', api.ops)

  // The helper directory and every live shell must not outlive the plugin.
  const sweeper = setInterval(() => {
    try {
      api.terminals.sweepIdle()
    } catch {
      /* an idle sweep must never break the plugin */
    }
  }, 60_000)
  sweeper.unref?.()
  ctx.effect(() => () => {
    clearInterval(sweeper)
    api.terminals.dispose()
    state.chats.dispose()
    void disposeTransport()
  }, 'dsh-server-manager: ssh helper and terminal cleanup')

  const logFailure = (error, failure) => {
    try {
      ctx.logger?.error?.('dsh-server-manager: the operation failed', error)
    } catch {
      /* the logger must never mask the failure */
    }
    const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : String(error)
    writeFailureLog(`${new Date().toISOString()} ${failure?.code ?? 'internal'} ${stack.slice(0, 8000)}\n`)
  }

  ctx.inject(['connection'], (scoped) => {
    const connection = typeof scoped.get === 'function' ? scoped.get('connection') : scoped.connection
    const register = connection?.fetch?.register
    if (typeof register !== 'function') {
      ctx.logger?.warn?.('dsh-server-manager: the connection service has no exact Fetch route registry; the panel cannot reach the Host')
      return
    }
    for (const [operation, handler] of Object.entries(api.routes)) {
      scoped.effect(() => register.call(connection.fetch, {
        path: `${ROUTE_PREFIX}/${operation}`,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: (request) => respond(handler, request, logFailure),
      }), `dsh-server-manager: ${operation} route`)
    }
  })

  // Tell the main agent about the server_ops delegation tool only where that tool is visible.
  ctx.inject(['systemPrompt', 'tools'], (scoped) => {
    const systemPrompt = typeof scoped.get === 'function' ? scoped.get('systemPrompt') : scoped.systemPrompt
    const tools = typeof scoped.get === 'function' ? scoped.get('tools') : scoped.tools
    if (systemPrompt === undefined || typeof systemPrompt.section !== 'function' || tools === undefined) return
    scoped.effect(() => systemPrompt.section({
      name: 'server-ops:delegation',
      retirement: 'The instructions for server-ops:delegation no longer apply.',
      order: 150,
      text: ({ agent }) => {
        if (agent === undefined) return ''
        try {
          return tools.get('server_ops', agent) === undefined ? '' : serverOpsGuidance(state)
        } catch {
          return ''
        }
      },
    }), 'dsh-server-manager: server-ops delegation guidance')

    // Keep the server-ops child on the five server tools only: platform-global
    // tools such as cua_run_code (local Node code), worktree/team tools, the
    // server_ops delegation tool, and server_confirm would let it reach local
    // files or servers around the approval and audit gate.
    const SERVER_OPS_TOOL_NAMES = ['server_list', 'server_inspect', 'server_app_action', 'server_exec', 'server_upload']
    const SERVER_OPS_DENIED_TOOLS = [
      'cua_run_code', 'enter_worktree', 'exit_worktree', 'load_workspace_dependencies',
      'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update',
      'server_confirm', 'server_ops', 'send_message', 'list_agents', 'list_subagent_models',
      'subagent', 'subagent_fork', 'workflow', 'ask_user_question', 'present', 'todo_write',
      'create_goal', 'update_goal', 'get_goal', 'job_list', 'job_kill', 'job_output',
    ]
    ctx.inject(['tools'], (scoped) => {
      const childTools = typeof scoped.get === 'function' ? scoped.get('tools') : scoped.tools
      if (childTools === undefined || typeof childTools.get !== 'function') return
      const masks = new Map()
      const attach = (agent) => {
        if (agent === undefined || agent === null || masks.has(agent)) return
        try {
          // Only the agents on the server-ops preset can see server_list.
          if (childTools.get('server_list', agent) === undefined) return
        } catch {
          return
        }
        try {
          masks.set(agent, agent.ctx.tools.restrict({ allow: SERVER_OPS_TOOL_NAMES }))
        } catch {
          try {
            masks.set(agent, agent.ctx.tools.restrict({ deny: SERVER_OPS_DENIED_TOOLS }))
          } catch {
            /* an agent without a scoped tools context cannot be restricted */
          }
        }
      }
      scoped.effect(() => () => {
        for (const dispose of masks.values()) dispose()
        masks.clear()
      }, 'dsh-server-manager: server-ops child tool restriction')
      scoped.effect(() => childTools.guard((execution) => {
        const agent = execution?.agent
        if (agent === undefined || agent === null) return undefined
        let isServerOpsChild = false
        try {
          isServerOpsChild = childTools.get('server_list', agent) !== undefined
        } catch {
          return undefined
        }
        if (!isServerOpsChild) return undefined
        if (SERVER_OPS_TOOL_NAMES.includes(execution.name)) return undefined
        return `Tool "${String(execution.name)}" is not available to the server-ops child. Use only server_list, server_inspect, server_app_action, server_exec, and server_upload.`
      }), 'dsh-server-manager: server-ops child tool guard')
      scoped.on('agent/created', ({ agent }) => {
        attach(agent)
        return undefined
      }, { global: true })
      scoped.on('agent/disposed', ({ agent }) => {
        const dispose = masks.get(agent)
        masks.delete(agent)
        dispose?.()
      }, { global: true })
    })

    // Main-agent tool: ask the user to approve one destructive server change and
    // mint the one-time token the server-ops child redeems. Root agents only.
    scoped.effect(() => tools.register({
      name: 'server_confirm',
      description: 'Ask the user to approve one destructive server change before delegating it to server_ops, and receive a one-time confirmation token that the child must pass as its `confirmation` argument. Provide exactly one of `app` and `action` (stop, restart, reload, or upgrade), `command` (for server_exec), or `upload` (the absolute remote path for server_upload), plus `server` and a short `purpose`. In a session with approvals enabled the user sees an approval prompt: allowed returns { required: true, token, expiresAt }; rejected, cancelled, or unavailable returns an error and the change must not run. In the danger-full-access preset (approvals disabled) it returns { required: false }, and the change can be delegated directly. Read-only work and starting an application need no confirmation.',
      parameters: {
        type: 'object',
        properties: {
          server: { type: 'string', description: 'Saved server id, or its unique name.' },
          app: { type: 'string', description: 'Application name or id, for stop, restart, reload, or upgrade.' },
          action: { type: 'string', enum: ['stop', 'restart', 'reload', 'upgrade'], description: 'Destructive application action to confirm.' },
          command: { type: 'string', description: 'Exact command line to approve for server_exec.' },
          upload: { type: 'string', description: 'Absolute remote file path to approve for server_upload.' },
          purpose: { type: 'string', description: 'Short reason shown to the user.' },
        },
        required: ['server'],
      },
      output: {
        schema: { type: 'string' },
        render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }],
      },
      host: 'independent',
      async execute(raw, exec) {
        const input = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
        if (exec === undefined || exec === null || exec.agent === undefined) {
          throw new Error('APPROVAL_UNAVAILABLE: the call has no agent to route approval through')
        }
        const subagents = ctx.get('subagents')
        let root
        try {
          root = typeof subagents?.rootOf === 'function' ? subagents.rootOf(exec.agent) : undefined
        } catch {
          root = undefined
        }
        if (root !== undefined && root !== exec.agent) {
          throw new Error('CONFIRMATION_ROOT_ONLY: only the delegating agent can request user confirmation; return the planned change to it instead of confirming inside the subagent')
        }
        const server = typeof input.server === 'string' ? input.server.trim() : ''
        if (server.length === 0) throw new Error('INVALID_ARGS: server is required')
        const command = typeof input.command === 'string' ? input.command.trim() : ''
        const upload = typeof input.upload === 'string' ? input.upload.trim() : ''
        const app = typeof input.app === 'string' ? input.app.trim() : ''
        const action = typeof input.action === 'string' ? input.action.trim().toLowerCase() : ''
        if (upload.length > 0) {
          if (app.length > 0 || action.length > 0 || command.length > 0) {
            throw new Error('INVALID_ARGS: pass exactly one of upload (for server_upload), command (for server_exec), or app and action')
          }
          try {
            normalizeUploadTarget(upload, undefined)
          } catch (error) {
            throw new Error(`INVALID_ARGS: ${error instanceof Error ? error.message : String(error)}`)
          }
        } else if (command.length > 0) {
          if (app.length > 0 || action.length > 0) throw new Error('INVALID_ARGS: pass either command (for server_exec) or app and action, not both')
        } else if (app.length > 0 && action.length > 0) {
          if (!isDestructiveAction(action)) throw new Error('INVALID_ARGS: action must be one of stop, restart, reload, upgrade; start needs no confirmation')
        } else {
          throw new Error('INVALID_ARGS: pass either upload (for server_upload), command (for server_exec), or app and action')
        }
        const approval = ctx.get('approval')
        if (approval === undefined || typeof approval.request !== 'function') {
          throw new Error('APPROVAL_UNAVAILABLE: no approval service is mounted')
        }
        if (approvalPolicy(approval, exec.agent) === 'never') {
          return JSON.stringify({
            required: false,
            note: 'Approvals are disabled in this session (danger-full-access). Delegate the change directly; the server-ops child runs it without a prompt.',
          })
        }
        const prompt = confirmationPromptText({ server, app, action, command, upload, purpose: input.purpose })
        let outcome
        try {
          outcome = await approval.request({
            agent: exec.agent,
            toolName: 'server_confirm',
            ...(exec.callId === undefined ? {} : { callId: exec.callId }),
            reason: prompt.reason,
            displayReason: { en: prompt.en, zh: prompt.zh, 'zh-CN': prompt.zh, 'zh-TW': prompt.zh },
            ...(exec.signal === undefined ? {} : { signal: exec.signal }),
          })
        } catch (error) {
          throw new Error(`APPROVAL_UNAVAILABLE: the approval request failed: ${error instanceof Error ? error.message : String(error)}`)
        }
        if (outcome === 'rejected') throw new Error('APPROVAL_REJECTED: the user rejected this change; report it and do not delegate it')
        if (outcome === 'cancelled') throw new Error('APPROVAL_CANCELLED: the approval request was cancelled; the change was not approved')
        if (outcome !== 'allowed-once') throw new Error('APPROVAL_UNAVAILABLE: no approval channel is available; the change was not approved')
        let minted
        try {
          minted = api.ops.mintConfirmation({ server, app, action, command, upload, purpose: input.purpose })
        } catch (error) {
          throw new Error(`${typeof error?.code === 'string' ? error.code : 'BAD_REQUEST'}: ${error instanceof Error ? error.message : String(error)}`)
        }
        return JSON.stringify({
          required: true,
          token: minted.token,
          expiresAt: minted.expiresAt,
          serverId: minted.serverId,
          kind: minted.kind,
          ...(minted.kind === 'exec' ? { command: minted.command } : minted.kind === 'upload' ? { upload: minted.upload } : { app: minted.app, action: minted.action }),
        })
      },
    }), 'dsh-server-manager: server_confirm tool')
  })
}

/** Wrap one JSON operation into a Fetch response. */
async function respond(handler, request, onFailure) {
  let body = {}
  try {
    const text = await request.text()
    if (text.trim().length > 0) body = JSON.parse(text)
  } catch {
    return payload({ ok: false, error: { code: 'bad-request', message: 'The request body is not JSON' } })
  }
  try {
    const value = await handler(body !== null && typeof body === 'object' ? body : {}, request)
    // A streaming handler owns its whole Response; everything else answers JSON.
    if (value instanceof Response) return value
    return payload({ ok: true, value })
  } catch (error) {
    const failure = failureOf(error)
    if (failure.code === 'internal') {
      try {
        request.hostLogger?.error?.(error)
      } catch {
        /* logging must never mask the failure */
      }
      try {
        onFailure?.(error, failure)
      } catch {
        /* logging must never mask the failure */
      }
    }
    return payload({ ok: false, error: failure })
  }
}

function payload(body) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function failureOf(error) {
  const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'internal'
  const message = error instanceof Error && error.message.length > 0
    ? error.message
    : typeof error === 'string' && error.length > 0 ? error : 'The operation failed'
  const failure = { code, message }
  if (typeof error?.detail === 'string' && error.detail.length > 0) failure.detail = error.detail
  // An unexplained Host failure carries its stack to the panel: the owner is the
  // only reader, and a generic "internal error" is impossible to act on.
  if (code === 'internal' && error instanceof Error && typeof error.stack === 'string') {
    failure.detail = error.stack.split('\n').slice(0, 8).join('\n')
  }
  return failure
}

/** Bounded diagnostic sink for unexpected Host failures. */
const FAILURE_LOG = join(tmpdir(), 'dsh-server-manager.log')
const FAILURE_LOG_LIMIT = 256 * 1024

/** Record one unexpected failure for the owner, without ever throwing. */
function writeFailureLog(line) {
  try {
    try {
      if (statSync(FAILURE_LOG).size > FAILURE_LOG_LIMIT) truncateSync(FAILURE_LOG, 0)
    } catch {
      /* the log does not exist yet */
    }
    appendFileSync(FAILURE_LOG, line, 'utf8')
  } catch {
    /* a diagnostic log must never mask the failure */
  }
}

function createApi(ctx, state) {
  // Manual classification overrides; a state object from an older instance may lack them.
  if (!(state.overrides instanceof Map)) state.overrides = new Map()
  // Confirmation tokens for destructive server operations; older states may lack the map.
  if (!(state.confirmations instanceof Map)) state.confirmations = new Map()
  // Server-operations chat state; older states may lack these maps.
  if (!(state.opsChats instanceof Map)) state.opsChats = new Map()
  if (!(state.proposals instanceof Map)) state.proposals = new Map()
  if (!(state.sudoSecrets instanceof Map)) state.sudoSecrets = new Map()

  /**
   * Adapt legacy audit records for one server against its latest inspection
   * report: fill category, resolve appId/appName both ways, and attribute old
   * commands/uploads to the application whose name or paths they touched.
   * The file is rewritten only when a record actually changed, so this is safe
   * to call at startup, after an inspection, and before listing the trail.
   */
  function migrateAuditForServer(server, report) {
    try {
      const apps = Array.isArray(report?.apps) ? report.apps : []
      if (apps.length === 0) return 0
      return auditTrail().migrate((entry) => (entry.serverId === server.id ? adaptAuditEntry(entry, apps) : entry))
    } catch {
      return 0
    }
  }

  // Adapt existing audit records as soon as a server's report is loaded.
  for (const [reportServerId, report] of state.reports) {
    const reportServer = state.servers.find((entry) => entry.id === reportServerId)
    if (reportServer !== undefined) migrateAuditForServer(reportServer, report)
  }

  const credentials = () => {
    try {
      return ctx.get('credentials')
    } catch {
      return undefined
    }
  }

  const recordKey = (serverId) => `${CREDENTIAL_SCOPE}/${serverId}`

  async function readPassword(server) {
    if (server.auth !== 'password') return undefined
    const store = credentials()
    if (store !== undefined && typeof store.readRecord === 'function') {
      try {
        const record = await store.readRecord(recordKey(server.id))
        const password = record?.kind === 'grant' ? record.payload?.password : undefined
        if (typeof password === 'string' && password.length > 0) {
          state.secrets.set(server.id, password)
          return password
        }
      } catch {
        /* fall through to the in-memory copy */
      }
    }
    return state.secrets.get(server.id)
  }

  async function hasPassword(server) {
    if (server.auth !== 'password') return false
    const store = credentials()
    if (store !== undefined && typeof store.describeRecord === 'function') {
      try {
        const info = await store.describeRecord(recordKey(server.id))
        if (info?.configured === true) return true
      } catch {
        /* an unreadable store means no durable password */
      }
    }
    return state.secrets.has(server.id)
  }

  async function writePassword(serverId, password) {
    state.secrets.set(serverId, password)
    const store = credentials()
    if (store !== undefined && typeof store.modifyRecord === 'function') {
      try {
        await store.modifyRecord(recordKey(serverId), async () => ({ kind: 'grant', payload: { password } }))
        return
      } catch {
        /* the in-memory copy keeps this run working */
      }
    }
  }

  async function clearPassword(serverId) {
    state.secrets.delete(serverId)
    const store = credentials()
    if (store !== undefined && typeof store.deleteRecord === 'function') {
      try {
        await store.deleteRecord(recordKey(serverId))
      } catch {
        /* deleting an absent record is already the goal */
      }
    }
  }

  // The sudo password is independent of the SSH login mode: a key login can
  // still need it to read firewall rules and port state as root.
  const sudoRecordKey = (serverId) => `${CREDENTIAL_SCOPE}/${serverId}-sudo`

  async function readSudoPassword(server) {
    const store = credentials()
    if (store !== undefined && typeof store.readRecord === 'function') {
      try {
        const record = await store.readRecord(sudoRecordKey(server.id))
        const password = record?.kind === 'grant' ? record.payload?.password : undefined
        if (typeof password === 'string' && password.length > 0) {
          state.sudoSecrets.set(server.id, password)
          return password
        }
      } catch {
        /* fall through to the in-memory copy */
      }
    }
    return state.sudoSecrets.get(server.id)
  }

  async function hasSudoPassword(server) {
    const store = credentials()
    if (store !== undefined && typeof store.describeRecord === 'function') {
      try {
        const info = await store.describeRecord(sudoRecordKey(server.id))
        if (info?.configured === true) return true
      } catch {
        /* an unreadable store means no durable sudo password */
      }
    }
    return state.sudoSecrets.has(server.id)
  }

  async function writeSudoPassword(serverId, password) {
    state.sudoSecrets.set(serverId, password)
    const store = credentials()
    if (store !== undefined && typeof store.modifyRecord === 'function') {
      try {
        await store.modifyRecord(sudoRecordKey(serverId), async () => ({ kind: 'grant', payload: { password } }))
        return
      } catch {
        /* the in-memory copy keeps this run working */
      }
    }
  }

  async function clearSudoPassword(serverId) {
    state.sudoSecrets.delete(serverId)
    const store = credentials()
    if (store !== undefined && typeof store.deleteRecord === 'function') {
      try {
        await store.deleteRecord(sudoRecordKey(serverId))
      } catch {
        /* deleting an absent record is already the goal */
      }
    }
  }

  function requireServer(serverId) {
    const server = state.servers.find((entry) => entry.id === serverId)
    if (server === undefined) throw new ServerManagerError('unknown-server', 'That server is not in the saved list any more')
    return server
  }

  /** Resolve an application reference inside the cached report. */
  function requireApp(report, appRef) {
    try {
      return findAppRef(report, appRef)
    } catch {
      throw new ServerManagerError('unknown-app', 'That application is not in the last inspection')
    }
  }

  async function serializeServers() {
    const servers = []
    for (const server of state.servers) {
      servers.push({
        ...server,
        hasPassword: await hasPassword(server),
        hasSudoPassword: await hasSudoPassword(server),
        status: state.status.get(server.id) ?? { status: 'unknown' },
      })
    }
    return servers
  }

  async function persist(nextServers) {
    const editor = ctx.get('configEditor')
    const entry = ctx.fiber?.entry
    if (editor === undefined || editor === null || typeof editor.edit !== 'function' || entry === undefined || entry === null) {
      throw new ServerManagerError('config-unavailable', 'This profile cannot save plugin configuration, so the server list stays in memory')
    }
    try {
      await editor.edit(entry, (current) => ({ ...(current ?? {}), servers: nextServers }))
    } catch (error) {
      throw new ServerManagerError('config-save-failed', `The server list could not be saved: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // Persist the last inspection, its analysis, and any manual classification
  // after a short delay, so a restart keeps what the panel already showed.
  let saveTimer = null
  function scheduleSave() {
    if (saveTimer !== null) return
    saveTimer = setTimeout(() => {
      saveTimer = null
      const reports = {}
      let count = 0
      for (const [serverId, report] of state.reports) {
        if (count >= MAX_RECORDS) break
        reports[serverId] = report
        count += 1
      }
      const analyses = {}
      const overrides = {}
      for (const serverId of Object.keys(reports)) {
        const analysis = state.analyses.get(serverId)
        if (analysis !== undefined) analyses[serverId] = analysis
        for (const [key, kind] of state.overrides) {
          if (key.startsWith(serverId + '::')) overrides[key] = kind
        }
      }
      writeRecords({ reports, analyses, overrides })
    }, 400)
    saveTimer.unref?.()
  }

  // One registry for interactive shells. The spawn function is the only place
  // that knows how a session reaches a server.
  const terminals = new TerminalHub({
    spawn: async ({ serverId, cols, rows, onData, onExit }) => {
      const server = requireServer(serverId)
      const password = await readPassword(server)
      return spawnRemoteShell(server, password, { cols, rows, onData, onExit })
    },
  })

  /**
   * Apply the owner's manual classification overrides to one report.
   * An override wins over the heuristic and is folded into the summary.
   */
  function applyClassOverrides(report, serverId) {
    if (state.overrides.size === 0) return report
    const apps = (Array.isArray(report.apps) ? report.apps : []).map((app) => {
      const override = state.overrides.get(`${serverId}::${app.id}`)
      if (override === undefined) return app
      return { ...app, kind: override, kindReason: 'manual' }
    })
    return {
      ...report,
      apps,
      appsSummary: {
        total: apps.length,
        system: apps.filter((app) => app.kind === 'system').length,
        component: apps.filter((app) => app.kind === 'component').length,
        user: apps.filter((app) => app.kind === 'user').length,
      },
    }
  }

  /** Servers with a change in flight; one change at a time, shared by UI and agent tools. */
  const busyServers = new Set()

  /**
   * Run one mutating operation for a server, refusing a second concurrent one.
   * @param {object} server - resolved saved server entry.
   * @param {() => Promise<unknown>} fn - the operation.
   */
  async function withServerLock(server, fn) {
    if (busyServers.has(server.id)) {
      throw new ServerManagerError('server-busy', `Another operation is already running on ${server.name}`)
    }
    busyServers.add(server.id)
    try {
      return await fn()
    } finally {
      busyServers.delete(server.id)
    }
  }

  /** Map a transport failure to the stable tool-facing code. */
  function transportOpsError(server, result) {
    const failure = explainFailure(server, result)
    const code = failure.code === 'ssh-timeout' ? OPS_ERROR_CODES.timeout : OPS_ERROR_CODES.sshFailed
    return new OpsError(code, failure.message, failure.detail)
  }

  /**
   * Run the full read-only inspection pass and cache its report plus the
   * overview metrics. Shared by the panel route and the agent tools.
   * @param {object} server - resolved saved server entry.
   */
  async function runInspection(server) {
    const password = await readPassword(server)
    const sudoPassword = await readSudoPassword(server)
    const startedAt = Date.now()
    const result = await runRemoteCommand(server, password, INSPECT_SCRIPT, { timeoutMs: 45000 })
    const transportFailure = result.spawnError !== undefined
      || result.timedOut === true
      || (result.code === 255 && /permission denied|could not resolve|connection (refused|timed out)|host key verification|no route to host/i.test(result.stderr))
    if (transportFailure) {
      const failure = explainFailure(server, result)
      state.status.set(server.id, { status: 'offline', checkedAt: Date.now(), error: failureOf(failure) })
      throw failure
    }
    // Probe firewall rules and listening ports as root as well, then append
    // those sections: splitSections keeps the later block for a repeated
    // section, so the privileged view replaces the unprivileged one.
    // A stored sudo password travels over stdin, never on a command line.
    // Without a stored password, try passwordless sudo (`sudo -n`): hosts such
    // as the Tencent Cloud server allow NOPASSWD sudo and need no secret.
    const usesSudoPassword = typeof sudoPassword === 'string' && sudoPassword.length > 0
    const privileged = await runRemoteCommand(
      server,
      password,
      usesSudoPassword
        ? `sudo -S -p '' sh -c ${shellQuote(INSPECT_PRIVILEGED_SCRIPT)}`
        : `sudo -n -p '' sh -c ${shellQuote(INSPECT_PRIVILEGED_SCRIPT)}`,
      {
        timeoutMs: 45000,
        ...(usesSudoPassword ? { input: `${sudoPassword}\n` } : {}),
      },
    )
    const privilegedOutput = typeof privileged.stdout === 'string' ? privileged.stdout : ''
    let firewallSudo
    if (privileged.spawnError === undefined && privileged.timedOut !== true && privileged.code === 0 && privilegedOutput.includes('###fwconfig')) {
      result.stdout = `${String(result.stdout ?? '')}\n${privilegedOutput}`
      firewallSudo = usesSudoPassword
        ? { configured: true, ok: true }
        : { configured: false, ok: true, passwordless: true }
    } else {
      const detail = String(privileged.stderr ?? '').trim().split(/\r?\n/).filter((line) => line.length > 0).slice(-2).join(' ')
      const error = detail.length > 0 ? detail.slice(0, 300) : `sudo exited with code ${String(privileged.code)}`
      firewallSudo = usesSudoPassword
        ? { configured: true, ok: false, error }
        : { configured: false, ok: false, error }
    }
    const finishedAt = Date.now()
    const report = applyClassOverrides(buildInspectionReport({
      serverId: server.id,
      output: result.stdout,
      startedAt,
      finishedAt,
    }), server.id)
    if (report !== null && typeof report === 'object' && report.firewall !== null && typeof report.firewall === 'object') {
      report.firewall.sudo = firewallSudo
    }
    state.reports.set(server.id, report)
    // A fresh report can attribute older audit records; adapt them now.
    migrateAuditForServer(server, report)
    // The facts changed, so the previous assessment no longer describes them.
    // Conversations stay: the next request rebuilds its prompt from the new facts.
    state.analyses.delete(server.id)
    scheduleSave()
    while (state.reports.size > 20) {
      const oldest = state.reports.keys().next().value
      if (oldest === undefined) break
      state.reports.delete(oldest)
    }
    const metrics = parseSystemReport(result.stdout)
    const status = { status: 'online', checkedAt: finishedAt, metrics }
    state.status.set(server.id, status)
    return { report, status }
  }

  /**
   * Re-run the inspection after a successful change, so a newly installed
   * application enters the report and gets its maintenance facts, and an
   * existing application's state, version, or commands are refreshed.
   * A refresh failure never fails the change that already ran.
   */
  async function refreshAfterChange(server) {
    try {
      const { report } = await runInspection(server)
      return {
        refreshed: true,
        apps: Array.isArray(report.apps) ? report.apps.length : 0,
        finishedAt: report.finishedAt,
      }
    } catch (error) {
      const failure = failureOf(error)
      return { refreshed: false, error: { code: failure.code, message: failure.message } }
    }
  }

  /**
   * Agent-facing server operations. The server-ops tool plugin reaches these
   * through the `serverOps` Host service, so the panel and the subagent share
   * one implementation of inspection, actions, and command execution.
   */
  /**
   * Normalize the optional audit context a caller passes with a change:
   * where it came from and how the owner authorized it.
   * @param {unknown} options
   * @returns {{ source: string, authorization: { mode: string, proposalId?: string, purpose?: string } }}
   */
  function auditContext(options) {
    const raw = options !== null && typeof options === 'object' && options.audit !== undefined && options.audit !== null ? options.audit : {}
    const rawAuthorization = raw.authorization !== null && typeof raw.authorization === 'object' ? raw.authorization : {}
    const authorization = { mode: typeof rawAuthorization.mode === 'string' && rawAuthorization.mode.length > 0 ? rawAuthorization.mode : 'unknown' }
    if (typeof rawAuthorization.proposalId === 'string' && rawAuthorization.proposalId.length > 0) authorization.proposalId = rawAuthorization.proposalId
    if (typeof rawAuthorization.purpose === 'string' && rawAuthorization.purpose.length > 0) authorization.purpose = rawAuthorization.purpose
    return {
      source: typeof raw.source === 'string' && raw.source.length > 0 ? raw.source : 'unknown',
      authorization,
      ...(typeof raw.appId === 'string' && raw.appId.length > 0 ? { appId: raw.appId } : {}),
      ...(typeof raw.appName === 'string' && raw.appName.length > 0 ? { appName: raw.appName } : {}),
    }
  }

  /** Append one change record; auditing must never break the operation itself. */
  function recordAudit(server, record) {
    try {
      return auditTrail().append({ serverId: server.id, serverName: server.name, ...record })
    } catch {
      return null
    }
  }

  /** Shape one executed command result for an audit record. */
  function auditResultFields(outcome) {
    return {
      outcome: 'ran',
      exitCode: outcome.exitCode,
      durationMs: outcome.durationMs,
      timedOut: outcome.timedOut === true,
      stdout: clipAuditText(outcome.stdout),
      stderr: clipAuditText(outcome.stderr),
      stdoutBytes: outcome.stdoutBytes,
      stderrBytes: outcome.stderrBytes,
      truncated: outcome.truncated === true,
    }
  }

  const ops = {
    /** Saved servers with their live connection summary; no credentials. */
    async listServers() {
      return listServerSummaries(state.servers, state.status)
    },

    /**
     * Return the cached inspection when it is fresh, otherwise inspect now.
     * @param {string} ref - server id or unique name.
     * @param {{ refresh?: boolean }} [options]
     */
    async inspectServer(ref, options = {}) {
      const server = resolveServerRef(state.servers, ref)
      const refresh = options !== null && typeof options === 'object' && options.refresh === true
      const cached = state.reports.get(server.id)
      const fresh = cached !== undefined
        && typeof cached.finishedAt === 'number'
        && cached.classificationVersion === CLASSIFICATION_VERSION
        && Date.now() - cached.finishedAt <= OPS_LIMITS.inspectMaxAgeMs
      if (fresh && !refresh) return summarizeReport(cached)
      const { report } = await runInspection(server)
      return summarizeReport(report)
    },

    /**
     * Mint a one-time token for a destructive change the user has just approved.
     * The token is bound to the server and to the target (command or app+action).
     * @param {{ server: string, app?: string, action?: string, command?: string, upload?: string, purpose?: string }} request
     */
    mintConfirmation(request) {
      const now = Date.now()
      for (const [key, record] of state.confirmations) {
        if (record.expiresAt <= now) state.confirmations.delete(key)
      }
      const server = resolveServerRef(state.servers, request?.server)
      const command = typeof request?.command === 'string' ? request.command.trim() : ''
      const uploadRaw = typeof request?.upload === 'string' ? request.upload.trim() : ''
      const app = typeof request?.app === 'string' ? request.app.trim() : ''
      const action = typeof request?.action === 'string' ? request.action.trim().toLowerCase() : ''
      const purpose = typeof request?.purpose === 'string' ? request.purpose.trim() : ''
      let record
      if (uploadRaw.length > 0) {
        const target = normalizeUploadTarget(uploadRaw, undefined)
        record = { kind: 'upload', serverId: server.id, serverName: server.name, path: target.path, purpose }
      } else if (command.length > 0) {
        record = { kind: 'exec', serverId: server.id, serverName: server.name, command, purpose }
      } else if (app.length > 0 && action.length > 0) {
        if (!isDestructiveAction(action)) {
          throw new OpsError(OPS_ERROR_CODES.badRequest, 'Only stop, restart, reload, upgrade, or server_exec need confirmation; start runs directly')
        }
        let appId = null
        const report = state.reports.get(server.id)
        if (report !== undefined) {
          try {
            appId = findAppRef(report, app).id
          } catch {
            appId = null
          }
        }
        record = { kind: 'app', serverId: server.id, serverName: server.name, app: app.toLowerCase(), appId, action, purpose }
      } else {
        throw new OpsError(OPS_ERROR_CODES.badRequest, 'server_confirm needs either a command (for server_exec), an upload path (for server_upload), or an application and action')
      }
      const token = randomUUID()
      const expiresAt = now + OPS_LIMITS.confirmationTtlMs
      state.confirmations.set(token, { token, ...record, createdAt: now, expiresAt })
      return {
        token,
        expiresAt,
        serverId: server.id,
        serverName: server.name,
        kind: record.kind,
        ...(record.kind === 'exec' ? { command } : record.kind === 'upload' ? { upload: record.path } : { app, action }),
      }
    },

    /**
     * Validate and consume one confirmation token for the child's actual call.
     * The token is single-use and bound to the server and target; a mismatch, a
     * reuse, or an expired token refuses the call.
     * @param {string} token
     * @param {{ server: string, app?: string, action?: string, command?: string, upload?: string }} expected
     */
    consumeConfirmation(token, expected) {
      const key = typeof token === 'string' ? token.trim() : ''
      const record = key.length > 0 ? state.confirmations.get(key) : undefined
      if (record === undefined) {
        throw new OpsError(OPS_ERROR_CODES.confirmationInvalid, 'The confirmation token is unknown or has already been used. Ask the delegating agent to obtain a new confirmation with server_confirm.')
      }
      if (record.expiresAt <= Date.now()) {
        state.confirmations.delete(key)
        throw new OpsError(OPS_ERROR_CODES.confirmationExpired, 'The confirmation token has expired. Ask the delegating agent to obtain a new confirmation with server_confirm.')
      }
      let server
      try {
        server = resolveServerRef(state.servers, expected?.server)
      } catch (error) {
        if (error instanceof OpsError) throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for another server')
        throw error
      }
      if (server.id !== record.serverId) {
        throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for another server')
      }
      const command = typeof expected?.command === 'string' ? expected.command.trim() : ''
      const upload = typeof expected?.upload === 'string' ? expected.upload.trim() : ''
      const expectedKind = upload.length > 0 ? 'upload' : command.length > 0 ? 'exec' : 'app'
      if (expectedKind !== record.kind) {
        throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for a different kind of change')
      }
      if (record.kind === 'upload') {
        const target = normalizeUploadTarget(upload, undefined)
        if (target.path !== record.path) {
          throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for a different upload path')
        }
      } else if (record.kind === 'exec') {
        if (command !== record.command) {
          throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for a different command')
        }
      } else {
        const app = typeof expected?.app === 'string' ? expected.app.trim().toLowerCase() : ''
        const action = typeof expected?.action === 'string' ? expected.action.trim().toLowerCase() : ''
        if (action !== record.action) {
          throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for a different action')
        }
        let currentAppId = null
        const report = state.reports.get(server.id)
        if (report !== undefined) {
          try {
            currentAppId = findAppRef(report, expected.app).id
          } catch {
            currentAppId = null
          }
        }
        const appMatches = app === record.app || (record.appId !== null && currentAppId === record.appId)
        if (!appMatches) {
          throw new OpsError(OPS_ERROR_CODES.confirmationMismatch, 'The confirmation was approved for a different application')
        }
      }
      state.confirmations.delete(key)
      return {
        serverId: server.id,
        kind: record.kind,
        ...(record.kind === 'exec' ? { command: record.command } : record.kind === 'upload' ? { upload: record.path } : { app: record.app, action: record.action }),
      }
    },

    /**
     * Run one application action (start/stop/restart/reload/upgrade) over SSH.
     * @param {string} ref - server id or unique name.
     * @param {string} appRef - application id or unique name.
     * @param {string} action
     */
    async runAppAction(ref, appRef, action, options = {}) {
      const server = resolveServerRef(state.servers, ref)
      const name = typeof action === 'string' ? action.trim().toLowerCase() : ''
      const audit = auditContext(options)
      if (!isMutatingAction(name)) {
        throw new OpsError(OPS_ERROR_CODES.actionUnsupported, `Unknown action "${String(action)}". Supported: start, stop, restart, reload, upgrade.`)
      }
      return withServerLock(server, async () => {
        let report = state.reports.get(server.id)
        if (report === undefined) report = (await runInspection(server)).report
        const app = findAppRef(report, appRef)
        let built
        try {
          built = buildAppAction(app, name, report.packageManager ?? null)
        } catch (error) {
          throw mapActionError(error)
        }
        const base = { source: audit.source, authorization: audit.authorization, kind: 'app_action', appId: app.id, appName: app.name, action: name, command: built.command }
        const password = await readPassword(server)
        const startedAt = Date.now()
        let result
        try {
          result = await runRemoteCommand(server, password, built.command, { timeoutMs: built.timeoutMs })
        } catch (error) {
          const failure = failureOf(error)
          recordAudit(server, { ...base, outcome: 'error', durationMs: Date.now() - startedAt, error: { code: failure.code, message: failure.message } })
          throw error
        }
        const durationMs = Date.now() - startedAt
        if (result.spawnError !== undefined || result.timedOut === true) {
          const failure = transportOpsError(server, result)
          recordAudit(server, { ...base, outcome: 'error', durationMs, timedOut: result.timedOut === true, error: { code: failure.code, message: failure.message } })
          throw failure
        }
        const outcome = {
          appId: app.id,
          appName: app.name,
          action: name,
          command: built.command,
          ...shapeCommandResult(result, durationMs),
        }
        recordAudit(server, { ...base, ...auditResultFields(outcome) })
        outcome.inspection = outcome.exitCode === 0
          ? await refreshAfterChange(server)
          : { refreshed: false, skipped: true }
        return outcome
      })
    },

    /**
     * Run one shell command on a server for deployment or diagnostics.
     * @param {string} ref - server id or unique name.
     * @param {string} command - the command line for the remote shell.
     * @param {{ timeoutSeconds?: number, audit?: object }} [options]
     */
    async runCommand(ref, command, options = {}) {
      const server = resolveServerRef(state.servers, ref)
      const text = typeof command === 'string' ? command.trim() : ''
      const audit = auditContext(options)
      if (text.length === 0) throw new OpsError(OPS_ERROR_CODES.badRequest, 'The command is empty')
      if (text.length > OPS_LIMITS.maxCommandChars) {
        throw new OpsError(OPS_ERROR_CODES.badRequest, `The command is longer than ${OPS_LIMITS.maxCommandChars} characters`)
      }
      const timeoutSeconds = clampTimeout(options !== null && typeof options === 'object' ? options.timeoutSeconds : undefined)
      const refresh = options !== null && typeof options === 'object' && options.refresh === false ? false : true
      return withServerLock(server, async () => {
        const base = {
          source: audit.source,
          authorization: audit.authorization,
          kind: 'exec',
          command: text,
          ...(audit.appId === undefined ? {} : { appId: audit.appId }),
          ...(audit.appName === undefined ? {} : { appName: audit.appName }),
        }
        const password = await readPassword(server)
        const startedAt = Date.now()
        let result
        try {
          result = await runRemoteCommand(server, password, text, { timeoutMs: timeoutSeconds * 1000 })
        } catch (error) {
          const failure = failureOf(error)
          recordAudit(server, { ...base, outcome: 'error', durationMs: Date.now() - startedAt, error: { code: failure.code, message: failure.message } })
          throw error
        }
        const durationMs = Date.now() - startedAt
        if (result.spawnError !== undefined || result.timedOut === true) {
          const failure = transportOpsError(server, result)
          recordAudit(server, { ...base, outcome: 'error', durationMs, timedOut: result.timedOut === true, error: { code: failure.code, message: failure.message } })
          throw failure
        }
        const outcome = { command: text, ...shapeCommandResult(result, durationMs) }
        recordAudit(server, { ...base, ...auditResultFields(outcome) })
        outcome.inspection = refresh && outcome.exitCode === 0
          ? await refreshAfterChange(server)
          : { refreshed: false, skipped: true }
        return outcome
      })
    },

    /**
     * Upload one text file to a saved server over SSH. The content travels over
     * stdin as wrapped base64, is decoded into a temp file in the target
     * directory, chmod'ed, moved over the target atomically, and the remote
     * sha256 is compared with the local one.
     * @param {string} ref - server id or unique name.
     * @param {string} path - absolute remote file path.
     * @param {string} content - file content (UTF-8 text or base64); pass '' when localPath is used.
     * @param {{ encoding?: 'utf8'|'base64', mode?: string, localPath?: string, audit?: object }} [options]
     */
    async uploadFile(ref, path, content, options = {}) {
      const server = resolveServerRef(state.servers, ref)
      const rawOptions = options !== null && typeof options === 'object' ? options : {}
      const { path: target, mode } = normalizeUploadTarget(path, rawOptions.mode)
      const encoding = rawOptions.encoding === 'base64' ? 'base64' : 'utf8'
      const localPath = typeof rawOptions.localPath === 'string' ? rawOptions.localPath.trim() : ''
      let bytes
      if (localPath.length > 0) {
        if (typeof content === 'string' && content.length > 0) {
          throw new OpsError(OPS_ERROR_CODES.badRequest, 'Pass either content or localPath, not both')
        }
        if (!isAbsolute(localPath)) {
          throw new OpsError(OPS_ERROR_CODES.badRequest, 'localPath must be an absolute path on this machine')
        }
        let stat
        try {
          stat = statSync(localPath)
        } catch {
          throw new OpsError(OPS_ERROR_CODES.badRequest, `The local file cannot be read: ${localPath}`)
        }
        if (!stat.isFile()) throw new OpsError(OPS_ERROR_CODES.badRequest, 'localPath must point to a regular file')
        if (stat.size > UPLOAD_LIMITS.maxBytes) {
          throw new OpsError(OPS_ERROR_CODES.badRequest, `The local file is larger than ${UPLOAD_LIMITS.maxBytes} bytes`)
        }
        try {
          bytes = readFileSync(localPath)
        } catch {
          throw new OpsError(OPS_ERROR_CODES.badRequest, `The local file cannot be read: ${localPath}`)
        }
      } else {
        if (typeof content !== 'string') throw new OpsError(OPS_ERROR_CODES.badRequest, 'content must be a string')
        bytes = encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8')
      }
      if (bytes.length > UPLOAD_LIMITS.maxBytes) {
        throw new OpsError(OPS_ERROR_CODES.badRequest, `The uploaded file is larger than ${UPLOAD_LIMITS.maxBytes} bytes`)
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const audit = auditContext(rawOptions)
      const command = buildUploadCommand(target, mode)
      return withServerLock(server, async () => {
        const base = {
          source: audit.source,
          authorization: audit.authorization,
          kind: 'upload',
          command: `upload ${shellQuote(target)} (${bytes.length} bytes, sha256 ${sha256.slice(0, 12)})`,
          path: target,
          bytes: bytes.length,
          sha256,
          mode,
          ...(localPath.length === 0 ? {} : { localPath }),
          ...(audit.appId === undefined ? {} : { appId: audit.appId }),
          ...(audit.appName === undefined ? {} : { appName: audit.appName }),
        }
        const password = await readPassword(server)
        const startedAt = Date.now()
        let result
        try {
          result = await runRemoteCommand(server, password, command, {
            timeoutMs: 60000,
            input: wrapBase64(bytes.toString('base64')),
          })
        } catch (error) {
          const failure = failureOf(error)
          recordAudit(server, { ...base, outcome: 'error', durationMs: Date.now() - startedAt, error: { code: failure.code, message: failure.message } })
          throw error
        }
        const durationMs = Date.now() - startedAt
        if (result.spawnError !== undefined || result.timedOut === true) {
          const failure = transportOpsError(server, result)
          recordAudit(server, { ...base, outcome: 'error', durationMs, timedOut: result.timedOut === true, error: { code: failure.code, message: failure.message } })
          throw failure
        }
        const outcome = {
          path: target, mode, bytes: bytes.length, sha256,
          ...(localPath.length === 0 ? {} : { localPath }),
          ...shapeCommandResult(result, durationMs),
        }
        const remoteHash = String(outcome.stdout ?? '').trim().split(/\s+/)[0] ?? ''
        outcome.verified = /^[0-9a-f]{64}$/i.test(remoteHash) ? remoteHash.toLowerCase() === sha256 : null
        recordAudit(server, { ...base, ...auditResultFields(outcome), verified: outcome.verified })
        return outcome
      })
    },
  }

  // ------------------------------------------------------ server operations chat
  /** Chat turns kept per server; generous enough to hold action results. */
  const OPS_CHAT_LIMITS = { ...CHAT_LIMITS, maxMessages: 40, maxChars: 40000 }
  /** A proposed operation the owner has not decided stays valid this long. */
  const PROPOSAL_TTL_MS = 10 * 60 * 1000
  let opsEntryCounter = 0
  const newOpsEntryId = (role) => `ops-${Date.now().toString(36)}-${++opsEntryCounter}-${role}`

  /** Stored chat keys: one per server for the operations chat, one per application for the app chat. */
  const serverChatKey = (serverId) => `srv:${serverId}`
  const appChatKey = (serverId, appId) => `app:${serverId}:${appId}`

  function opsHistory(key) {
    const entries = state.opsChats.get(key)
    return Array.isArray(entries) ? entries : []
  }

  function appendOpsEntries(key, ...entries) {
    const next = trimChat([...opsHistory(key), ...entries], OPS_CHAT_LIMITS)
    state.opsChats.set(key, next)
    return next
  }

  /** Model messages from stored entries: tool results travel as user turns. */
  function buildOpsMessages(entries, message, selection, prefix) {
    const mapped = entries.map((entry) => (entry.role === 'tool'
      ? { role: 'user', text: `[Operation result]\n${entry.text}`, id: entry.id }
      : { role: entry.role, text: entry.text, id: entry.id }))
    if (message !== null && message !== undefined) return buildChatMessages(mapped, message, selection, prefix)
    const provider = typeof selection?.provider === 'string' ? selection.provider : ''
    const model = typeof selection?.model === 'string' ? selection.model : ''
    return mapped.map((turn, index) => ({
      role: turn.role === 'user' ? 'user' : 'assistant',
      id: typeof turn.id === 'string' && turn.id.length > 0 ? turn.id : `${prefix}-${index}`,
      content: [{ type: 'text', text: turn.text }],
      source: turn.role === 'user' ? { kind: 'user' } : { kind: 'model', provider, model },
    }))
  }

  function pruneProposals() {
    const now = Date.now()
    for (const [key, record] of state.proposals) {
      if (record.expiresAt <= now) state.proposals.delete(key)
    }
  }

  function publicProposal(record) {
    return {
      id: record.id,
      serverId: record.serverId,
      kind: record.kind,
      ...(record.app === null || record.app === undefined ? {} : { app: record.app }),
      ...(record.action === null || record.action === undefined ? {} : { action: record.action }),
      ...(record.command === null || record.command === undefined ? {} : { command: record.command }),
      reason: record.reason ?? '',
      expiresAt: record.expiresAt,
    }
  }

  /**
   * Validate one model proposal against the current report and store it.
   * @param {object} server - resolved server.
   * @param {object} report - current report.
   * @param {object} proposed - parsed dsm-action proposal.
   * @param {{ kind: 'server' } | { kind: 'app', appId: string }} [scope] - the
   *   window that proposed it; the application chat only accepts that
   *   application's app_action and inspect proposals.
   */
  function createProposal(server, report, proposed, scope = { kind: 'server' }) {
    const appScope = scope !== null && typeof scope === 'object' && scope.kind === 'app'
    let app = null
    let action = null
    let command = null
    let timeoutSeconds
    let targetAppId = null
    if (appScope) {
      if (proposed.kind === 'exec') {
        throw new OpsError(OPS_ERROR_CODES.actionUnsupported, 'Shell commands are not available in the application chat')
      }
      const owner = findAppRef(report, scope.appId)
      targetAppId = owner.id
      if (proposed.kind === 'app_action') {
        const target = findAppRef(report, proposed.app)
        if (target.id !== owner.id) {
          throw new OpsError(OPS_ERROR_CODES.actionUnsupported, 'The application chat can only act on its own application')
        }
        const built = buildAppAction(target, proposed.action, report.packageManager ?? null)
        app = target.name
        action = proposed.action
        command = built.command
      } else if (proposed.kind === 'app_lookup') {
        const target = findAppRef(report, proposed.app)
        if (target.id !== owner.id) {
          throw new OpsError(OPS_ERROR_CODES.actionUnsupported, 'The application chat can only read its own application')
        }
        const built = buildAppLookup(target, proposed)
        app = target.name
        command = built.command
        timeoutSeconds = Math.ceil(built.timeoutMs / 1000)
      }
    } else if (proposed.kind === 'app_action') {
      const resolved = findAppRef(report, proposed.app)
      targetAppId = resolved.id
      const built = buildAppAction(resolved, proposed.action, report.packageManager ?? null)
      app = resolved.name
      action = proposed.action
      command = built.command
    } else if (proposed.kind === 'exec') {
      command = proposed.command
      timeoutSeconds = proposed.timeoutSeconds
    } else if (proposed.kind === 'app_lookup') {
      const resolved = findAppRef(report, proposed.app)
      targetAppId = resolved.id
      const built = buildAppLookup(resolved, proposed)
      app = resolved.name
      command = built.command
      timeoutSeconds = Math.ceil(built.timeoutMs / 1000)
    }
    pruneProposals()
    const now = Date.now()
    const record = {
      id: randomUUID(),
      serverId: server.id,
      scope: appScope ? 'app' : 'server',
      appId: targetAppId,
      kind: proposed.kind,
      app,
      action,
      command,
      timeoutSeconds,
      reason: proposed.reason ?? '',
      createdAt: now,
      expiresAt: now + PROPOSAL_TTL_MS,
      status: 'pending',
    }
    state.proposals.set(record.id, record)
    return record
  }

  /** Execute one owner-approved proposal through the same operations as the panel. */
  async function executeProposal(server, proposal, audit) {
    if (proposal.kind === 'app_action') {
      const outcome = await ops.runAppAction(server.id, proposal.app, proposal.action, { audit })
      return {
        kind: 'app_action', ok: true, app: outcome.appName ?? proposal.app, action: proposal.action,
        command: outcome.command, exitCode: outcome.exitCode, durationMs: outcome.durationMs,
        timedOut: outcome.timedOut, stdout: outcome.stdout, stderr: outcome.stderr, truncated: outcome.truncated,
        inspection: outcome.inspection ?? null,
      }
    }
    if (proposal.kind === 'exec') {
      const outcome = await ops.runCommand(server.id, proposal.command, {
        ...(typeof proposal.timeoutSeconds === 'number' ? { timeoutSeconds: proposal.timeoutSeconds } : {}),
        audit,
      })
      return {
        kind: 'exec', ok: true, command: outcome.command, exitCode: outcome.exitCode, durationMs: outcome.durationMs,
        timedOut: outcome.timedOut, stdout: outcome.stdout, stderr: outcome.stderr, truncated: outcome.truncated,
        inspection: outcome.inspection ?? null,
      }
    }
    if (proposal.kind === 'app_lookup') {
      const outcome = await ops.runCommand(server.id, proposal.command, {
        ...(typeof proposal.timeoutSeconds === 'number' ? { timeoutSeconds: proposal.timeoutSeconds } : {}),
        refresh: false,
        audit: {
          ...audit,
          ...(typeof proposal.appId === 'string' && proposal.appId.length > 0 ? { appId: proposal.appId } : {}),
          ...(typeof proposal.app === 'string' && proposal.app.length > 0 ? { appName: proposal.app } : {}),
        },
      })
      return {
        kind: 'app_lookup', ok: true, app: proposal.app, appId: proposal.appId ?? null,
        command: outcome.command, exitCode: outcome.exitCode, durationMs: outcome.durationMs,
        timedOut: outcome.timedOut, stdout: outcome.stdout, stderr: outcome.stderr, truncated: outcome.truncated,
      }
    }
    const summary = await ops.inspectServer(server.id, { refresh: true })
    return {
      kind: 'inspect', ok: true, status: summary.status, counts: summary.counts,
      findings: summary.findings.length, apps: summary.apps.length, finishedAt: summary.finishedAt,
    }
  }

  /** The model- and owner-facing text for one tool result entry. */
  function toolEntryText(result) {
    if (result.rejected === true) return 'Owner rejected this operation; nothing ran.'
    if (result.error !== undefined) return `Operation failed (${result.error.code}): ${result.error.message}`
    if (result.kind === 'inspect') {
      return `Inspection refreshed: verdict ${result.status}, findings ${result.findings}, applications ${result.apps}.`
    }
    const lines = [`Command: ${result.command}`, `Exit code: ${result.exitCode}`, `Duration: ${result.durationMs} ms`]
    if (result.timedOut === true) lines.push('The command timed out.')
    if (typeof result.stdout === 'string' && result.stdout.length > 0) lines.push(`stdout:\n${result.stdout}`)
    if (typeof result.stderr === 'string' && result.stderr.length > 0) lines.push(`stderr:\n${result.stderr}`)
    if (result.truncated === true) lines.push('(output truncated)')
    if (result.inspection !== undefined && result.inspection !== null) {
      if (result.inspection.refreshed === true) {
        lines.push(`Inspection refreshed after the change: ${result.inspection.apps} applications are now in the report, including any newly installed application with its maintenance facts.`)
      } else if (result.inspection.error !== undefined) {
        lines.push(`Inspection refresh failed (${result.inspection.error.code}): ${result.inspection.error.message}`)
      }
    }
    return lines.join('\n')
  }

  /** Wrap a Server-Sent Events turn; every failure becomes one error event. */
  function sseTurn(run) {
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      start: async (controller) => {
        let closed = false
        const send = (event) => {
          if (closed) return
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
          } catch {
            closed = true
          }
        }
        try {
          await run(send)
        } catch (error) {
          send({ type: 'error', error: failureOf(error) })
        } finally {
          if (!closed) {
            try {
              controller.close()
            } catch {
              /* the reader went away first */
            }
          }
          closed = true
        }
      },
      cancel() {
        /* the Fetch abort signal reaches the model call */
      },
    })
    return new Response(stream, { status: 200, headers: SSE_HEADERS })
  }

  /** Check that the profile has a usable model route for one chat turn. */
  function modelRoute() {
    const llm = ctx.get('llm')
    if (llm === null || llm === undefined || typeof llm.stream !== 'function') {
      throw new ServerManagerError('ai-unavailable', 'No language model is mounted in this profile')
    }
    const selector = ctx.get('agentDefaultModel')
    const selection = typeof selector?.currentSelection === 'function' ? selector.currentSelection() : undefined
    if (typeof selection?.provider !== 'string' || typeof selection?.model !== 'string') {
      throw new ServerManagerError('ai-model-missing', 'This profile has no default model selected')
    }
    return { llm, selection }
  }

  /**
   * Run one owner decision on a pending proposal: execute or record the
   * refusal, stream the result entry, then stream the model's follow-up with
   * the updated facts and history. Shared by the server and application chats.
   * @param {{ server: object, proposal: object, decision: 'allow'|'reject', locale: string, route: object|null, request: object, send: Function, key: string, app: object|null }} input
   */
  async function runActionDecision({ server, proposal, decision, locale, route, request, send, key, app }) {
    let result
    const chatSource = app !== null && app !== undefined ? 'app-chat' : 'server-chat'
    const audit = { source: chatSource, authorization: { mode: 'confirmation-card', proposalId: proposal.id } }
    if (decision === 'reject') {
      result = { kind: proposal.kind, ok: false, rejected: true, app: proposal.app ?? null, action: proposal.action ?? null, command: proposal.command ?? null }
      if (proposal.kind === 'app_action' || proposal.kind === 'exec' || proposal.kind === 'app_lookup') {
        recordAudit(server, {
          source: chatSource,
          authorization: { mode: 'confirmation-card', proposalId: proposal.id },
          kind: proposal.kind,
          ...(proposal.appId === null || proposal.appId === undefined ? {} : { appId: proposal.appId }),
          ...(proposal.app === null || proposal.app === undefined ? {} : { appName: proposal.app }),
          ...(proposal.action === null || proposal.action === undefined ? {} : { action: proposal.action }),
          ...(proposal.command === null || proposal.command === undefined ? {} : { command: proposal.command }),
          outcome: 'rejected',
          ...(typeof proposal.reason === 'string' && proposal.reason.length > 0 ? { reason: proposal.reason } : {}),
        })
      }
    } else {
      try {
        result = await executeProposal(server, proposal, audit)
      } catch (error) {
        result = {
          kind: proposal.kind, ok: false, app: proposal.app ?? null, action: proposal.action ?? null,
          command: proposal.command ?? null, error: failureOf(error),
        }
      }
      const inspectionRefreshed = result.inspection !== undefined && result.inspection !== null && result.inspection.refreshed === true
      if (result.ok === true && (proposal.kind === 'inspect' || inspectionRefreshed)) send({ type: 'refreshed' })
    }
    const text = toolEntryText(result)
    const toolEntry = { role: 'tool', text, id: newOpsEntryId('t'), result }
    appendOpsEntries(key, toolEntry)
    send({ type: 'result', entry: { role: 'tool', text, id: toolEntry.id, result } })
    if (route === null) {
      send({ type: 'done', text: '', model: null })
      return
    }
    const report = state.reports.get(server.id)
    if (report === undefined) {
      send({ type: 'done', text: '', model: null })
      return
    }
    const scoped = app !== null && app !== undefined
    const options = scoped ? { app } : undefined
    let raw = ''
    let finalModel = null
    try {
      const { system } = scoped ? buildAppChatPrompt(app, report, locale) : buildServerOpsChatPrompt(report, locale)
      const messages = buildOpsMessages(opsHistory(key), null, route.selection, `ops-${server.id}`)
      for await (const event of streamModel({ llm: route.llm, selection: route.selection, system, messages, maxTokens: 900, signal: request.signal })) {
        if (event.type === 'delta') {
          raw += String(event.text ?? '')
          send({ type: 'display', text: streamingDisplayText(raw, options) })
        }
        if (event.type === 'done') finalModel = typeof event.model === 'string' ? event.model : null
      }
    } catch (error) {
      const failure = failureOf(error)
      const partial = streamingDisplayText(raw, options)
      if (raw.length > 0) appendOpsEntries(key, { role: 'assistant', text: partial, id: newOpsEntryId('a') })
      send({ type: 'done', text: partial, model: finalModel, error: failure })
      return
    }
    const parsed = extractActionProposal(raw, options)
    let action = null
    let displayText = parsed.text
    if (parsed.proposal !== null) {
      try {
        action = publicProposal(createProposal(server, report, parsed.proposal, scoped ? { kind: 'app', appId: app.id } : { kind: 'server' }))
      } catch {
        action = null
        displayText = raw
      }
    }
    appendOpsEntries(key, { role: 'assistant', text: displayText, id: newOpsEntryId('a') })
    send({ type: 'done', text: displayText, model: finalModel, ...(action === null ? {} : { action }) })
  }

  return {
    terminals,
    ops,
    routes: {
      /** Current server list plus what this machine can authenticate with. */
      async state() {
        return { servers: await serializeServers(), transport: transportInfo() }
      },

      /**
       * Test a secret from the server editor without saving anything: the SSH
       * login (password/key/agent) or the sudo password used for the privileged
       * inspection probe. Typed values win; a blank field falls back to the
       * stored secret of an existing entry. Fixed commands only, no mutation.
       */
      async test(body) {
        let draft
        try {
          draft = normalizeServer(body.server ?? {}, { existing: state.servers })
        } catch (error) {
          if (error instanceof ServerEntryError) throw new ServerManagerError(error.code, error.message)
          throw error
        }
        const kind = body.kind === 'sudo' ? 'sudo' : 'ssh'
        const stored = state.servers.find((entry) => entry.id === draft.id) ?? null
        let sshPassword
        if (draft.auth === 'password') {
          sshPassword = typeof body.password === 'string' && body.password.length > 0
            ? body.password
            : (stored === null ? undefined : await readPassword(stored))
          if (typeof sshPassword !== 'string' || sshPassword.length === 0) {
            return { kind, ok: false, code: 'password-missing' }
          }
        }
        if (kind === 'ssh') {
          try {
            const result = await runRemoteCommand(draft, sshPassword, 'printf dsm-ok', { timeoutMs: 15000 })
            if (result.spawnError === undefined && result.timedOut !== true && result.code === 0 && String(result.stdout ?? '').includes('dsm-ok')) {
              return { kind, ok: true }
            }
            const failure = explainFailure(draft, result)
            return { kind, ok: false, code: failure.code, message: failure.message, detail: failure.detail ?? '' }
          } catch (error) {
            const failure = failureOf(error)
            return { kind, ok: false, code: failure.code, message: failure.message, detail: failure.detail ?? '' }
          }
        }
        const sudoPassword = typeof body.sudoPassword === 'string' && body.sudoPassword.length > 0
          ? body.sudoPassword
          : (stored === null ? undefined : await readSudoPassword(stored))
        if (typeof sudoPassword !== 'string' || sudoPassword.length === 0) {
          // No sudo password typed or stored: try passwordless sudo (NOPASSWD).
          // A host that allows it needs no secret at all for privileged inspection.
          try {
            const result = await runRemoteCommand(draft, sshPassword, "sudo -n -p '' sh -c 'printf sudo-ok'", { timeoutMs: 20000 })
            if (result.spawnError === undefined && result.timedOut !== true && result.code === 0 && String(result.stdout ?? '').trim() === 'sudo-ok') {
              return { kind, ok: true, passwordless: true }
            }
          } catch {
            /* fall through to the missing-password result */
          }
          return { kind, ok: false, code: 'sudo-password-missing' }
        }
        try {
          const result = await runRemoteCommand(draft, sshPassword, "sudo -k -S -p '' sh -c 'printf sudo-ok'", {
            timeoutMs: 20000,
            input: `${sudoPassword}\n`,
          })
          if (result.spawnError === undefined && result.timedOut !== true && result.code === 0 && String(result.stdout ?? '').trim() === 'sudo-ok') {
            return { kind, ok: true }
          }
          const stderr = String(result.stderr ?? '').trim()
          const code = /incorrect password|sorry, try again|no password was provided|password is required|a terminal is required|no tty present/i.test(stderr)
            ? 'sudo-auth'
            : /not in the sudoers|may not run sudo|is not allowed to execute/i.test(stderr)
              ? 'sudo-not-allowed'
              : result.timedOut === true ? 'ssh-timeout' : 'sudo-failed'
          return {
            kind,
            ok: false,
            code,
            message: result.timedOut === true ? 'The sudo test timed out' : 'The sudo password was not accepted',
            detail: stderr.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0).slice(-3).join('\n').slice(0, 500),
          }
        } catch (error) {
          const failure = failureOf(error)
          return { kind, ok: false, code: failure.code, message: failure.message, detail: failure.detail ?? '' }
        }
      },

      /** Create or update one server entry and optionally its password. */
      async save(body) {
        let draft
        try {
          draft = normalizeServer(body.server ?? {}, { existing: state.servers })
        } catch (error) {
          if (error instanceof ServerEntryError) throw new ServerManagerError(error.code, error.message)
          throw error
        }
        const index = state.servers.findIndex((entry) => entry.id === draft.id)
        if (index < 0 && state.servers.length >= MAX_SERVERS) {
          throw new ServerManagerError('limit', `At most ${MAX_SERVERS} servers can be saved`)
        }
        const next = state.servers.slice()
        if (index >= 0) next[index] = draft
        else next.push(draft)

        if (typeof body.password === 'string') {
          if (body.password.length === 0) await clearPassword(draft.id)
          else await writePassword(draft.id, body.password)
        }
        if (typeof body.sudoPassword === 'string') {
          if (body.sudoPassword.length === 0) await clearSudoPassword(draft.id)
          else await writeSudoPassword(draft.id, body.sudoPassword)
        }
        if (index < 0) state.status.delete(draft.id)

        await persist(next)
        state.servers = next
        return { serverId: draft.id, servers: await serializeServers() }
      },

      /** Remove one server entry and its stored password. */
      async remove(body) {
        const server = requireServer(body.serverId)
        await clearPassword(server.id)
        await clearSudoPassword(server.id)
        state.status.delete(server.id)
        state.reports.delete(server.id)
        state.analyses.delete(server.id)
        scheduleSave()
        state.chats.dropServer(server.id)
        for (const key of [...state.opsChats.keys()]) {
          if (key === serverChatKey(server.id) || key.startsWith(`app:${server.id}:`)) state.opsChats.delete(key)
        }
        for (const key of [...state.proposals.keys()]) {
          if (state.proposals.get(key)?.serverId === server.id) state.proposals.delete(key)
        }
        for (const key of [...state.overrides.keys()]) {
          if (key.startsWith(server.id + '::')) state.overrides.delete(key)
        }
        const next = state.servers.filter((entry) => entry.id !== server.id)
        await persist(next)
        state.servers = next
        return { servers: await serializeServers() }
      },

      /** Connect once and collect the health report. */
      async probe(body) {
        const server = requireServer(body.serverId)
        const password = await readPassword(server)
        try {
          const { metrics } = await probeServer(server, password, { timeoutMs: 30000 })
          const status = { status: 'online', checkedAt: Date.now(), metrics }
          state.status.set(server.id, status)
          return { serverId: server.id, status }
        } catch (error) {
          const failure = failureOf(error)
          state.status.set(server.id, { status: 'offline', checkedAt: Date.now(), error: failure })
          throw error
        }
      },

      /**
       * Run the full read-only inspection and return a dashboard-ready report.
       * The pass also refreshes the overview metrics, because its sections are
       * the probe's sections plus the inspection extras.
       */
      async inspect(body) {
        const server = requireServer(body.serverId)
        const { report, status } = await runInspection(server)
        return { serverId: server.id, report, status }
      },

      /**
       * Ask the configured model for an assessment of the last inspection and
       * stream it back as Server-Sent Events. The model explains facts; it does
       * not collect anything itself.
       */
      async 'inspect/analyze'(body, request) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        if (report === undefined) {
          throw new ServerManagerError('inspection-missing', 'Run the inspection again before asking for an analysis')
        }
        const selector = ctx.get('agentDefaultModel')
        const selection = typeof selector?.currentSelection === 'function' ? selector.currentSelection() : undefined
        const locale = typeof body.locale === 'string' && body.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        const encodedReport = report
        const encoder = new TextEncoder()
        const events = new ReadableStream({
          start: async (controller) => {
            let closed = false
            let text = ''
            const send = (event) => {
              if (closed) return
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
              } catch {
                closed = true
              }
            }
            try {
              for await (const event of analyzeReport({
                llm: ctx.get('llm'),
                selection,
                report: encodedReport,
                locale,
                signal: request.signal,
              })) {
                if (event.type === 'delta') text += String(event.text ?? '')
                if (event.type === 'done') {
                  // Cache the finished assessment so re-entering the panel and
                  // reopening the server shows it again without another model call.
                  state.analyses.set(server.id, {
                    text,
                    model: typeof event.model === 'string' ? event.model : null,
                    finishedAt: Date.now(),
                  })
                  scheduleSave()
                }
                send(event)
              }
            } catch (error) {
              send({ type: 'error', error: failureOf(error) })
            } finally {
              if (!closed) {
                try {
                  controller.close()
                } catch {
                  /* the reader went away first */
                }
              }
              closed = true
            }
          },
          cancel() {
            /* the Fetch abort signal reaches the model call */
          },
        })
        return new Response(events, { status: 200, headers: SSE_HEADERS })
      },

      /**
       * The last inspection and its finished analysis for one server, so a panel
       * remount (or a page reload) can restore the dashboard instead of looking
       * like no inspection ever ran.
       */
      async 'inspect/last'(body) {
        const server = requireServer(body.serverId)
        return {
          serverId: server.id,
          report: state.reports.get(server.id) ?? null,
          analysis: state.analyses.get(server.id) ?? null,
        }
      },

      /**
       * Recent server-changing operations from the append-only audit trail:
       * the panel's own buttons, both chats, and the server-ops subagent, kept
       * across restarts, plugin reloads, reset, and server removal. Legacy
       * records are adapted on read: categories and application attribution
       * are filled from the latest inspection report, and an application
       * filter also matches older records that only carried an app name.
       */
      async 'audit/list'(body) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        if (report !== undefined) migrateAuditForServer(server, report)
        const apps = Array.isArray(report?.apps) ? report.apps : []
        const appRef = typeof body.appId === 'string' && body.appId.length > 0 ? body.appId : null
        const rawLimit = body.limit === undefined ? null : Number(body.limit)
        const requested = rawLimit !== null && Number.isFinite(rawLimit)
          ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200)
          : (appRef === null ? 50 : 20)
        let entries = auditTrail().list({
          serverId: server.id,
          limit: appRef === null ? requested : 200,
        })
        entries = entries.map((entry) => adaptAuditEntry(entry, apps))
        if (appRef !== null) {
          let app = null
          if (report !== undefined) {
            try {
              app = findAppRef(report, appRef)
            } catch {
              app = null
            }
          }
          const wantedId = app !== null && typeof app.id === 'string' ? app.id : appRef
          const wantedName = app !== null && typeof app.name === 'string' ? app.name : null
          entries = entries
            .filter((entry) => entry.appId === wantedId
              || (wantedName !== null && entry.appName === wantedName)
              || entry.appName === appRef)
            .slice(0, requested)
        }
        return { serverId: server.id, entries }
      },

      /**
       * Run one application action (start, stop, restart, reload, upgrade) from
       * the dashboard. The command is built from the last inspection's facts,
       * so the browser never composes a shell line.
       */
      async 'app/action'(body) {
        const server = requireServer(body.serverId)
        return withServerLock(server, async () => {
          const report = state.reports.get(server.id)
          if (report === undefined) {
            throw new ServerManagerError('inspection-missing', 'Run the inspection again before acting on an application')
          }
          const apps = Array.isArray(report.apps) ? report.apps : []
          const app = apps.find((entry) => entry.id === body.appId)
          if (app === undefined) {
            throw new ServerManagerError('unknown-app', 'That application is not in the last inspection')
          }
          const built = buildAppAction(app, body.action, report.packageManager ?? null)
          const auditBase = {
            source: 'panel-action',
            authorization: { mode: 'panel' },
            kind: 'app_action',
            appId: app.id,
            appName: app.name,
            action: typeof body.action === 'string' ? body.action.toLowerCase() : String(body.action),
            command: built.command,
          }
          const password = await readPassword(server)
          const startedAt = Date.now()
          let result
          try {
            result = await runRemoteCommand(server, password, built.command, { timeoutMs: built.timeoutMs })
          } catch (error) {
            const failure = failureOf(error)
            recordAudit(server, { ...auditBase, outcome: 'error', durationMs: Date.now() - startedAt, error: { code: failure.code, message: failure.message } })
            throw error
          }
          if (result.spawnError !== undefined || result.timedOut === true) {
            const failure = explainFailure(server, result)
            recordAudit(server, { ...auditBase, outcome: 'error', durationMs: Date.now() - startedAt, timedOut: result.timedOut === true, error: { code: failure.code, message: failure.message } })
            throw failure
          }
          const outcome = {
            exitCode: result.code,
            durationMs: Date.now() - startedAt,
            timedOut: result.timedOut === true,
            stdout: String(result.stdout ?? ''),
            stderr: String(result.stderr ?? ''),
          }
          recordAudit(server, {
            ...auditBase,
            outcome: 'ran',
            exitCode: result.code,
            durationMs: outcome.durationMs,
            timedOut: outcome.timedOut,
            stdout: clipAuditText(outcome.stdout),
            stderr: clipAuditText(outcome.stderr),
          })
          return {
            appId: app.id,
            action: body.action,
            command: built.command,
            exitCode: result.code,
            stdout: String(result.stdout ?? '').slice(0, 20000),
            stderr: String(result.stderr ?? '').slice(0, 8000),
            durationMs: outcome.durationMs,
          }
        })
      },

      /**
       * Close one server's live connection: every shell opened to it and the
       * cached probe result. The saved entry, its inspection, and its chats stay.
       */
      async disconnect(body) {
        const server = requireServer(body.serverId)
        let closed = 0
        for (const session of terminals.list()) {
          if (session.serverId !== server.id) continue
          terminals.closeQuietly(session.id)
          closed += 1
        }
        state.status.delete(server.id)
        return { serverId: server.id, closed }
      },

      /**
       * Reclassify one application as a system component, a system service, or
       * a user application; the choice is persisted and applied to later reports.
       */
      async 'app/classify'(body) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        if (report === undefined) {
          throw new ServerManagerError('inspection-missing', 'Run the inspection again before classifying an application')
        }
        const apps = Array.isArray(report.apps) ? report.apps : []
        const app = apps.find((entry) => entry.id === body.appId)
        if (app === undefined) {
          throw new ServerManagerError('unknown-app', 'That application is not in the last inspection')
        }
        const kind = body.kind === 'system' || body.kind === 'user' || body.kind === 'component' ? body.kind : null
        if (kind === null) throw new ServerManagerError('bad-request', 'kind must be system, component, or user')
        state.overrides.set(`${server.id}::${app.id}`, kind)
        const next = applyClassOverrides(state.reports.get(server.id), server.id)
        state.reports.set(server.id, next)
        scheduleSave()
        return { serverId: server.id, appId: app.id, kind, report: next }
      },

      /**
       * One turn of the application operations chat. The prompt is scoped to this
       * application: its facts, its available actions, and at most one proposal
       * (this application's app_action or an inspect refresh) per reply.
       */
      async 'app/chat'(body, request) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        if (report === undefined) {
          throw new ServerManagerError('inspection-missing', 'Run the inspection again before chatting about an application')
        }
        const app = requireApp(report, body.appId)
        const message = typeof body.message === 'string' ? body.message.trim() : ''
        if (message.length === 0) throw new ServerManagerError('bad-request', 'The message is empty')
        if (message.length > CHAT_LIMITS.maxMessageChars) throw new ServerManagerError('bad-request', 'The message is too long')
        const { llm, selection } = modelRoute()
        const locale = typeof body.locale === 'string' && body.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        const key = appChatKey(server.id, app.id)
        return sseTurn(async (send) => {
          const history = opsHistory(key)
          const userEntry = { role: 'user', text: message, id: newOpsEntryId('u') }
          const { system } = buildAppChatPrompt(app, report, locale)
          const messages = buildOpsMessages([...history, userEntry], null, selection, `ops-${server.id}-${app.id}`)
          let raw = ''
          let finalModel = null
          for await (const event of streamModel({ llm, selection, system, messages, maxTokens: 1200, signal: request.signal })) {
            if (event.type === 'delta') {
              raw += String(event.text ?? '')
              send({ type: 'display', text: streamingDisplayText(raw, { app }) })
            }
            if (event.type === 'done') finalModel = typeof event.model === 'string' ? event.model : null
          }
          const parsed = extractActionProposal(raw, { app })
          let action = null
          let displayText = parsed.text
          if (parsed.proposal !== null) {
            try {
              action = publicProposal(createProposal(server, report, parsed.proposal, { kind: 'app', appId: app.id }))
            } catch {
              action = null
              displayText = raw
            }
          }
          appendOpsEntries(key, userEntry, { role: 'assistant', text: displayText, id: newOpsEntryId('a') })
          send({ type: 'done', text: displayText, model: finalModel, ...(action === null ? {} : { action }) })
        })
      },

      /** Stored turns and the still-pending proposal of one application chat. */
      async 'app/chat/history'(body) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        if (report === undefined) {
          throw new ServerManagerError('inspection-missing', 'Run the inspection again before chatting about an application')
        }
        const app = requireApp(report, body.appId)
        const key = appChatKey(server.id, app.id)
        pruneProposals()
        let pending = null
        for (const record of state.proposals.values()) {
          if (record.serverId === server.id && record.scope === 'app' && record.appId === app.id && record.status === 'pending') {
            pending = publicProposal(record)
            break
          }
        }
        return {
          serverId: server.id,
          appId: app.id,
          messages: opsHistory(key).map((entry) => ({
            role: entry.role,
            text: entry.text,
            id: entry.id,
            ...(entry.result === undefined ? {} : { result: entry.result }),
          })),
          pending,
        }
      },

      /** Forget one application conversation and its pending proposal. */
      async 'app/chat/clear'(body) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        let appId = typeof body.appId === 'string' ? body.appId : ''
        if (report !== undefined) {
          try {
            appId = findAppRef(report, body.appId).id
          } catch {
            /* keep the caller's key when the application is gone */
          }
        }
        state.opsChats.delete(appChatKey(server.id, appId))
        state.chats.clear(chatKey(server.id, appId))
        for (const key of [...state.proposals.keys()]) {
          const record = state.proposals.get(key)
          if (record?.serverId === server.id && record.scope === 'app' && record.appId === appId) state.proposals.delete(key)
        }
        return { serverId: server.id, appId, messages: [], cleared: true }
      },

      /**
       * Decide one pending application-chat proposal. Only that application's
       * own action (or an inspect refresh) can be approved here; a proposal
       * from the server chat or for another application is refused.
       */
      async 'app/chat/action'(body, request) {
        const server = requireServer(body.serverId)
        const proposal = typeof body.proposalId === 'string' ? state.proposals.get(body.proposalId) : undefined
        if (proposal === undefined || proposal.serverId !== server.id || proposal.scope !== 'app') {
          throw new ServerManagerError('bad-request', 'That proposed operation is no longer pending')
        }
        if (typeof body.appId === 'string' && body.appId.length > 0 && body.appId !== proposal.appId) {
          throw new ServerManagerError('bad-request', 'That proposed operation belongs to another application')
        }
        if (proposal.status !== 'pending') throw new ServerManagerError('bad-request', 'That proposed operation was already decided')
        if (proposal.expiresAt <= Date.now()) {
          state.proposals.delete(proposal.id)
          throw new ServerManagerError('bad-request', 'That proposed operation expired; ask again')
        }
        const report = state.reports.get(server.id)
        if (report === undefined) throw new ServerManagerError('inspection-missing', 'Run the inspection again before acting on an application')
        const app = requireApp(report, proposal.appId)
        const decision = body.decision === 'allow' ? 'allow' : body.decision === 'reject' ? 'reject' : null
        if (decision === null) throw new ServerManagerError('bad-request', 'decision must be allow or reject')
        proposal.status = decision === 'allow' ? 'allowed' : 'rejected'
        const locale = typeof body.locale === 'string' && body.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        let route
        try {
          route = modelRoute()
        } catch {
          route = null
        }
        return sseTurn((send) => runActionDecision({
          server, proposal, decision, locale, route, request, send, key: appChatKey(server.id, app.id), app,
        }))
      },


      /**
       * One turn of the server-operations chat. The model sees the latest
       * inspection facts plus this server's history; a valid dsm-action block in
       * its reply becomes a pending proposal the owner must confirm.
       */
      async 'server/chat'(body, request) {
        const server = requireServer(body.serverId)
        const report = state.reports.get(server.id)
        if (report === undefined) {
          throw new ServerManagerError('inspection-missing', 'Run the inspection again before chatting about this server')
        }
        const message = typeof body.message === 'string' ? body.message.trim() : ''
        if (message.length === 0) throw new ServerManagerError('bad-request', 'The message is empty')
        if (message.length > CHAT_LIMITS.maxMessageChars) throw new ServerManagerError('bad-request', 'The message is too long')
        const { llm, selection } = modelRoute()
        const locale = typeof body.locale === 'string' && body.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        const key = serverChatKey(server.id)
        return sseTurn(async (send) => {
          const history = opsHistory(key)
          const userEntry = { role: 'user', text: message, id: newOpsEntryId('u') }
          const { system } = buildServerOpsChatPrompt(report, locale)
          const messages = buildOpsMessages([...history, userEntry], null, selection, `ops-${server.id}`)
          let raw = ''
          let finalModel = null
          for await (const event of streamModel({ llm, selection, system, messages, maxTokens: 1500, signal: request.signal })) {
            if (event.type === 'delta') {
              raw += String(event.text ?? '')
              send({ type: 'display', text: streamingDisplayText(raw) })
            }
            if (event.type === 'done') finalModel = typeof event.model === 'string' ? event.model : null
          }
          const parsed = extractActionProposal(raw)
          let action = null
          let displayText = parsed.text
          if (parsed.proposal !== null) {
            try {
              action = publicProposal(createProposal(server, report, parsed.proposal))
            } catch {
              // A proposal the panel cannot validate never becomes a confirmation card.
              action = null
              displayText = raw
            }
          }
          appendOpsEntries(key, userEntry, { role: 'assistant', text: displayText, id: newOpsEntryId('a') })
          send({ type: 'done', text: displayText, model: finalModel, ...(action === null ? {} : { action }) })
        })
      },

      /** Stored turns and the still-pending proposal of one server chat. */
      async 'server/chat/history'(body) {
        const server = requireServer(body.serverId)
        const key = serverChatKey(server.id)
        pruneProposals()
        let pending = null
        for (const record of state.proposals.values()) {
          if (record.serverId === server.id && record.scope === 'server' && record.status === 'pending') {
            pending = publicProposal(record)
            break
          }
        }
        return {
          messages: opsHistory(key).map((entry) => ({
            role: entry.role,
            text: entry.text,
            id: entry.id,
            ...(entry.result === undefined ? {} : { result: entry.result }),
          })),
          pending,
        }
      },

      /** Forget the operations chat and pending proposals of one server. */
      async 'server/chat/clear'(body) {
        const server = requireServer(body.serverId)
        state.opsChats.delete(serverChatKey(server.id))
        for (const key of [...state.proposals.keys()]) {
          const record = state.proposals.get(key)
          if (record?.serverId === server.id && record.scope === 'server') state.proposals.delete(key)
        }
        return { cleared: true }
      },

      /**
       * Decide one pending proposal. `reject` records the refusal; `allow` runs
       * the operation exactly like the panel action then streams the model's
       * follow-up explanation. The result entry is always streamed first.
       */
      async 'server/chat/action'(body, request) {
        const server = requireServer(body.serverId)
        const proposal = typeof body.proposalId === 'string' ? state.proposals.get(body.proposalId) : undefined
        if (proposal === undefined || proposal.serverId !== server.id || proposal.scope !== 'server') {
          throw new ServerManagerError('bad-request', 'That proposed operation is no longer pending')
        }
        if (proposal.status !== 'pending') throw new ServerManagerError('bad-request', 'That proposed operation was already decided')
        if (proposal.expiresAt <= Date.now()) {
          state.proposals.delete(proposal.id)
          throw new ServerManagerError('bad-request', 'That proposed operation expired; ask again')
        }
        const decision = body.decision === 'allow' ? 'allow' : body.decision === 'reject' ? 'reject' : null
        if (decision === null) throw new ServerManagerError('bad-request', 'decision must be allow or reject')
        proposal.status = decision === 'allow' ? 'allowed' : 'rejected'
        const locale = typeof body.locale === 'string' && body.locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
        let route
        try {
          route = modelRoute()
        } catch {
          route = null
        }
        return sseTurn((send) => runActionDecision({
          server, proposal, decision, locale, route, request, send, key: serverChatKey(server.id), app: null,
        }))
      },

      /** Open one interactive shell on a remote pseudo-terminal. */
      async 'terminal/open'(body) {
        const server = requireServer(body.serverId)
        const opened = await terminals.open({ serverId: server.id, cols: body.cols, rows: body.rows })
        return { ...opened, serverId: server.id }
      },

      /**
       * Attach to a session's output as Server-Sent Events. `cursor` is the
       * number of characters the reader already has, so a reconnect replays
       * only what was missed.
       */
      async 'terminal/output'(body, request) {
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
        const cursor = Number(body.cursor)
        const encoder = new TextEncoder()
        let detach = () => {}
        const events = new ReadableStream({
          start: (controller) => {
            let closed = false
            const close = () => {
              if (closed) return
              closed = true
              detach()
              try {
                controller.close()
              } catch {
                /* the reader went away first */
              }
            }
            const send = (event) => {
              if (closed) return
              try {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
              } catch {
                close()
                return
              }
              if (event.type === 'exit') close()
            }
            try {
              detach = terminals.subscribe(sessionId, cursor, send)
            } catch (error) {
              send({ type: 'error', error: failureOf(error) })
              close()
              return
            }
            if (request.signal.aborted) close()
            else request.signal.addEventListener('abort', close, { once: true })
          },
          cancel: () => {
            detach()
          },
        })
        return new Response(events, { status: 200, headers: SSE_HEADERS })
      },

      /** Forward one keystroke payload to a shell. */
      async 'terminal/input'(body) {
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
        return terminals.write(sessionId, body.data)
      },

      /** Terminate one shell and its process. */
      async 'terminal/close'(body) {
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
        return terminals.closeQuietly(sessionId)
      },

      /** Forget the cached probe result for one server, or for all of them. */
      async reset(body) {
        if (typeof body.serverId === 'string' && body.serverId.length > 0) {
          state.status.delete(body.serverId)
          state.chats.dropServer(body.serverId)
          for (const key of [...state.opsChats.keys()]) {
            if (key === serverChatKey(body.serverId) || key.startsWith(`app:${body.serverId}:`)) state.opsChats.delete(key)
          }
          for (const key of [...state.proposals.keys()]) {
            if (state.proposals.get(key)?.serverId === body.serverId) state.proposals.delete(key)
          }
        } else {
          state.status.clear()
          state.opsChats.clear()
          state.proposals.clear()
        }
        return { servers: await serializeServers() }
      },
    },
  }
}

/** Generate a fresh server id for a caller that builds entries elsewhere. */
export { newServerId }

// Test seam: pply builds this API, and the route smoke test builds it directly
// around a fake Context so every Fetch operation can run without a live DSH Host.
export { createApi, respond }
