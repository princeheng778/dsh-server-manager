/**
 * Agent tool plugin for the server-ops preset.
 *
 * It registers four model-facing tools that reach the saved servers through
 * the `serverOps` Host service exposed by index.js. The plugin is mounted only
 * inside the `server-ops` agent preset, so the main agent never holds these
 * tools and must delegate server work through the `server_ops` tool.
 *
 * Registered tools: server_list, server_inspect, server_app_action, server_exec,
 * server_upload. Read-only calls (server_list, server_inspect) and start run directly.
 * Stop, restart, reload, upgrade, and every server_exec/server_upload call must carry a
 * one-time `confirmation` token that the main agent obtained from the
 * Host-level server_confirm tool after the user approved that exact change
 * (DSH pins every delegated child's approval policy to "never", so a child can
 * never prompt the user itself). A delegation in the danger-full-access preset
 * is pre-authorized and needs no token.
 */

/** Loader identity. */
export const name = 'dsh-server-manager-tools'

/** Host services this plugin needs before it can register its tools. */
export const inject = ['tools', 'serverOps']

/** Actions accepted by server_app_action and run under the per-server lock. */
const ACTIONS = ['start', 'stop', 'restart', 'reload', 'upgrade']

/** Actions that change a service in a way a user should confirm. */
const DESTRUCTIVE = new Set(['stop', 'restart', 'reload', 'upgrade'])

/** Output text returned when a remote command reports a missing sudo grant. */
const SUDO_HINT = 'sudo on the server requires a password; configure passwordless sudo for this operation or run it manually.'

const SUDO_PATTERN = /password is required|no tty present|a terminal is required|is not in the sudoers|must have a tty/i

/**
 * Validate and normalize a tool's arguments.
 * @param {unknown} raw - model arguments.
 * @param {{ required?: string[], strings?: string[], booleans?: string[], numbers?: string[] }} shape
 * @returns {Record<string, unknown>}
 */
function readArgs(raw, shape = {}) {
  const args = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  for (const key of shape.required ?? []) {
    const value = args[key]
    if (value === undefined || value === null || (typeof value === 'string' && value.trim().length === 0)) {
      throw new Error(`INVALID_ARGS: ${key} is required`)
    }
  }
  for (const key of shape.strings ?? []) {
    if (args[key] !== undefined && typeof args[key] !== 'string') throw new Error(`INVALID_ARGS: ${key} must be a string`)
  }
  for (const key of shape.booleans ?? []) {
    if (args[key] !== undefined && typeof args[key] !== 'boolean') throw new Error(`INVALID_ARGS: ${key} must be a boolean`)
  }
  for (const key of shape.numbers ?? []) {
    if (args[key] !== undefined && (typeof args[key] !== 'number' || !Number.isFinite(args[key]))) {
      throw new Error(`INVALID_ARGS: ${key} must be a finite number`)
    }
  }
  return args
}

/**
 * Attach the sudo hint when the remote output says passwordless sudo failed.
 * @param {object} result - shaped command result.
 * @returns {object}
 */
function withSudoHint(result) {
  if (typeof result?.stderr === 'string' && SUDO_PATTERN.test(result.stderr)) {
    return { ...result, sudoHint: SUDO_HINT }
  }
  return result
}

/**
 * Whether this delegation runs in the pre-authorized danger-full-access mode.
 * DSH pins every delegated child's approval policy to "never", so an approval
 * prompt can never succeed inside a child; instead the child inherits the
 * parent's danger-full-access preset when the parent was in that mode, and only
 * then may a destructive call run without a user-confirmed token.
 * @param {object} ctx - plugin context.
 * @param {object} exec - tool run context.
 * @returns {boolean}
 */
function isPreAuthorized(ctx, exec) {
  if (exec === undefined || exec === null || exec.agent === undefined) return false
  try {
    const presets = typeof ctx.get === 'function' ? ctx.get('permissionPresets') : undefined
    const current = typeof presets?.current === 'function' ? presets.current(exec.agent.session) : undefined
    return current === 'danger-full-access'
  } catch {
    return false
  }
}

/**
 * Gate one destructive server call on a user-confirmed token.
 *
 * A delegated child cannot obtain user approval itself (DSH fixes every child's
 * approval policy to "never"); the main agent obtains it through `server_confirm`
 * in its own session and passes the one-time token to the child. This helper
 * redeems and validates the token against the actual call before it runs.
 * Danger-full-access delegations are pre-authorized and skip the token.
 * @param {object} ctx - plugin context.
 * @param {object} ops - serverOps service.
 * @param {{ server: string, app?: string, action?: string, command?: string }} expected - the call being gated.
 * @param {unknown} token - the confirmation token from the tool arguments.
 * @param {object} exec - tool run context.
 */
async function requireConfirmation(ctx, ops, expected, token, exec) {
  if (isPreAuthorized(ctx, exec)) return 'pre-authorized'
  const value = typeof token === 'string' ? token.trim() : ''
  if (value.length === 0) {
    throw new Error('CONFIRMATION_REQUIRED: this change has not been approved by the user. Return the planned change to the delegating agent; it must call server_confirm and pass the returned token as the `confirmation` argument. Do not retry without a token.')
  }
  try {
    await ops.consumeConfirmation(value, expected)
  } catch (error) {
    const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'CONFIRMATION_INVALID'
    throw new Error(`${code}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return 'session-approval'
}

/** Shared output declaration: every tool returns one JSON string. */
const JSON_OUTPUT = {
  schema: { type: 'string' },
  /**
   * @param {unknown} _args
   * @param {unknown} value
   * @returns {{ type: 'text', text: string }[]}
   */
  render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value ?? null) }],
}

/**
 * Register the four server tools and the approval gate they use.
 * @param {object} ctx - plugin context with `tools`, `serverOps`, and optional `approval`.
 */
export function apply(ctx) {
  const tools = typeof ctx.get === 'function' ? ctx.get('tools') : ctx.tools
  const ops = typeof ctx.get === 'function' ? ctx.get('serverOps') : ctx.serverOps
  if (tools === undefined || typeof tools.register !== 'function') return
  if (ops === undefined) return

  /**
   * Register one tool as an effect of this plugin instance.
   * @param {object} definition
   */
  const register = (definition) => {
    ctx.effect(() => tools.register(definition), `dsh-server-manager: ${definition.name} tool`)
  }

  // server_list — read-only discovery of the saved servers.
  register({
    name: 'server_list',
    description: 'List the saved servers this plugin can manage, with id, name, host, port, user, authentication kind, live connection state, and last probe time. Credentials are never returned. Use a returned id or unique name as the `server` argument of the other server tools.',
    parameters: { type: 'object', properties: {} },
    output: JSON_OUTPUT,
    host: 'independent',
    async execute(_args) {
      return JSON.stringify({ servers: await ops.listServers() })
    },
  })

  // server_inspect — read-only inspection or cached report.
  register({
    name: 'server_inspect',
    description: 'Inspect one saved server over SSH and return its problems and applications. Returns the cached inspection when it is fresh (under 3 days); pass refresh true to run a new inspection now. Each application lists its id, name, kind (user application, system component, or system service), state, version, ports, package, and available actions (start, stop, restart, reload, upgrade). Read-only; does not ask for approval.',
    parameters: {
      type: 'object',
      properties: {
        server: { type: 'string', description: 'Saved server id, or its unique name.' },
        refresh: { type: 'boolean', description: 'Run a new inspection even when a fresh cached one exists.' },
      },
      required: ['server'],
    },
    output: JSON_OUTPUT,
    host: 'independent',
    async execute(raw) {
      const args = readArgs(raw, { required: ['server'], strings: ['server'], booleans: ['refresh'] })
      return JSON.stringify(await ops.inspectServer(args.server, { refresh: args.refresh === true }))
    },
  })

  // server_app_action — start/stop/restart/reload/upgrade one application.
  register({
    name: 'server_app_action',
    description: 'Start, stop, restart, reload, or upgrade one application on a saved server over SSH. Use server_inspect first to learn the application name and its available actions. start runs directly. stop, restart, reload, and upgrade require a `confirmation` token from the delegating agent, which it obtains by asking the user through server_confirm; pass the exact token it gave you. Under the danger-full-access permission preset (delegations there are pre-authorized) no token is needed. The result carries command, exitCode, durationMs, stdout, stderr, and truncation flags; a non-zero exitCode is a real result, not a tool failure. After a successful action (exit code 0) the plugin automatically re-runs the inspection so state, version, and maintenance facts stay current; the result carries an `inspection` field and a later server_inspect returns the updated report. Actions unavailable for that application return ACTION_UNSUPPORTED without running anything. Every attempt is recorded in the server audit trail (source, authorization mode, command, exit code, output excerpt).',
    parameters: {
      type: 'object',
      properties: {
        server: { type: 'string', description: 'Saved server id, or its unique name.' },
        app: { type: 'string', description: 'Application name or id from the last inspection.' },
        action: { type: 'string', enum: ACTIONS, description: 'One of: start, stop, restart, reload, upgrade.' },
        confirmation: { type: 'string', description: 'One-time confirmation token the delegating agent obtained from server_confirm for this exact app and action. Required for stop, restart, reload, and upgrade unless the delegation is pre-authorized (danger-full-access).' },
      },
      required: ['server', 'app', 'action'],
    },
    output: JSON_OUTPUT,
    host: 'independent',
    async execute(raw, exec) {
      const args = readArgs(raw, { required: ['server', 'app', 'action'], strings: ['server', 'app', 'action', 'confirmation'] })
      const action = String(args.action).trim().toLowerCase()
      if (!ACTIONS.includes(action)) throw new Error(`INVALID_ARGS: action must be one of ${ACTIONS.join(', ')}`)
      let authorizationMode = 'direct'
      if (DESTRUCTIVE.has(action)) {
        authorizationMode = await requireConfirmation(ctx, ops, { server: args.server, app: args.app, action }, args.confirmation, exec)
      }
      return JSON.stringify(withSudoHint(await ops.runAppAction(args.server, args.app, action, {
        audit: { source: 'subagent', authorization: { mode: authorizationMode } },
      })))
    },
  })

  // server_exec — run one deployment or diagnostics command over SSH.
  register({
    name: 'server_exec',
    description: 'Run ONE shell command line on a saved server over SSH. Arguments: `server` is the saved server id or name from server_list, `command` is the complete remote shell line. Example: {"server":"web-1","command":"docker exec my-app python -m app.cli daily --dry-run"}. Put the command in `command`, never in `server`; do not split one command across arguments. Every call requires a `confirmation` token from the delegating agent, which it obtains by asking the user through server_confirm for this exact command; pass the exact token it gave you. Under the danger-full-access permission preset (delegations there are pre-authorized) no token is needed. Each call is a fresh connection: cd and environment changes do not persist, so chain commands in one line. timeoutSeconds defaults to 60 and is capped at 600. Output is truncated to 8 KiB each for stdout and stderr, and the result marks truncation and original byte counts. A non-zero exitCode is a real result, not a tool failure. After a successful command (exit code 0) the plugin automatically re-runs the inspection, so a newly installed application appears in the report with its maintenance facts; the result carries an `inspection` field and a later server_inspect returns the updated report. Quote paths and arguments for the remote shell; do not wrap the whole command in extra quotes. Every attempt is recorded in the server audit trail (source, authorization mode, purpose, command, exit code, output excerpt).',
    parameters: {
      type: 'object',
      properties: {
        server: { type: 'string', description: 'Saved server id or unique name exactly as returned by server_list (for example "web-1" or "srv-…"); never a command or path.' },
        command: { type: 'string', description: 'The complete remote shell command line (for example "docker exec my-app python -m app.cli daily --dry-run"). Required.' },
        timeoutSeconds: { type: 'number', description: 'Timeout in seconds, 1 to 600; defaults to 60.' },
        purpose: { type: 'string', description: 'Short reason shown to the user in the approval prompt.' },
        confirmation: { type: 'string', description: 'One-time confirmation token the delegating agent obtained from server_confirm for this exact command. Required unless the delegation is pre-authorized (danger-full-access).' },
      },
      required: ['server', 'command'],
    },
    output: JSON_OUTPUT,
    host: 'independent',
    async execute(raw, exec) {
      const args = readArgs(raw, {
        required: ['server', 'command'],
        strings: ['server', 'command', 'purpose', 'confirmation'],
        numbers: ['timeoutSeconds'],
      })
      const authorizationMode = await requireConfirmation(ctx, ops, { server: args.server, command: args.command }, args.confirmation, exec)
      return JSON.stringify(withSudoHint(await ops.runCommand(args.server, args.command, {
        ...(args.timeoutSeconds === undefined ? {} : { timeoutSeconds: args.timeoutSeconds }),
        audit: {
          source: 'subagent',
          authorization: {
            mode: authorizationMode,
            ...(typeof args.purpose === 'string' && args.purpose.length > 0 ? { purpose: args.purpose } : {}),
          },
        },
      })))
    },
  })

  // server_upload — write one file's content to an absolute remote path.
  register({
    name: 'server_upload',
    description: 'Upload one file to an absolute remote path on a saved server over SSH, for deployments (replacing scp). Arguments: `server` (saved server id/name from server_list), `path` (absolute REMOTE file path, for example "/home/deploy/app/tracker/cli.py"), and either `localPath` (absolute path of an existing file on this machine, preferred for deploying local project files — the Host reads it; do not copy large file content through the conversation) or `content` (the complete file text; UTF-8 or base64 with encoding "base64"). Example: {"server":"web-1","path":"/home/deploy/app/tracker/cli.py","localPath":"C:\\\\Users\\\\deploy\\\\Documents\\\\app\\\\tracker\\\\cli.py","mode":"644"}. The file is written atomically (temp file in the target directory, chmod, then mv -f); parent directories are created; the remote sha256 is checked and reported as `verified`; at most 1 MiB; `mode` defaults to 644 (use 755 for scripts). Every call requires a `confirmation` token from the delegating agent, which it obtains by asking the user through server_confirm with the `upload` argument set to this exact absolute path; under the danger-full-access permission preset (delegations there are pre-authorized) no token is needed. The result carries path, mode, bytes, sha256, verified, exitCode, durationMs, stdout, stderr; a non-zero exitCode is a real result, not a tool failure. Every attempt is recorded in the server audit trail (source, authorization mode, purpose, localPath, path, bytes, sha256, exit code).',
    parameters: {
      type: 'object',
      properties: {
        server: { type: 'string', description: 'Saved server id or unique name exactly as returned by server_list (never a path or command).' },
        path: { type: 'string', description: 'Absolute remote file path on the server (for example /home/deploy/app/tracker/cli.py); not a local path.' },
        localPath: { type: 'string', description: 'Absolute local path on this machine of an existing file to upload. Preferred for deploying local project files; pass either localPath or content, not both.' },
        content: { type: 'string', description: 'Complete file content as UTF-8 text (or base64 when encoding is "base64"); omit when localPath is set. Use either content or localPath.' },
        encoding: { type: 'string', enum: ['utf8', 'base64'], description: 'Encoding of content; defaults to utf8.' },
        mode: { type: 'string', description: 'Octal permission such as 644 (default) or 755 for scripts.' },
        purpose: { type: 'string', description: 'Short reason shown to the user in the approval prompt.' },
        confirmation: { type: 'string', description: 'One-time confirmation token the delegating agent obtained from server_confirm for this exact upload path. Required unless the delegation is pre-authorized (danger-full-access).' },
      },
      required: ['server', 'path'],
    },
    output: JSON_OUTPUT,
    host: 'independent',
    async execute(raw, exec) {
      const args = readArgs(raw, {
        required: ['server', 'path'],
        strings: ['server', 'path', 'content', 'localPath', 'encoding', 'mode', 'purpose', 'confirmation'],
      })
      const content = typeof args.content === 'string' ? args.content : ''
      const localPath = typeof args.localPath === 'string' ? args.localPath.trim() : ''
      if (content.length === 0 && localPath.length === 0) throw new Error('INVALID_ARGS: pass either content or localPath')
      if (content.length > 0 && localPath.length > 0) throw new Error('INVALID_ARGS: pass either content or localPath, not both')
      const authorizationMode = await requireConfirmation(ctx, ops, { server: args.server, upload: args.path }, args.confirmation, exec)
      return JSON.stringify(withSudoHint(await ops.uploadFile(args.server, args.path, content, {
        ...(args.encoding === undefined ? {} : { encoding: args.encoding }),
        ...(args.mode === undefined ? {} : { mode: args.mode }),
        ...(localPath.length > 0 ? { localPath } : {}),
        audit: {
          source: 'subagent',
          authorization: {
            mode: authorizationMode,
            ...(typeof args.purpose === 'string' && args.purpose.length > 0 ? { purpose: args.purpose } : {}),
          },
        },
      })))
    },
  })
}
