import { APP_LOOKUP_FILTER, canAppLookup } from './actions.js'

/**
 * "AI inspection": hand the collected application facts to the configured
 * model and stream its assessment back.
 *
 * The model only explains. Every number and every finding in the prompt comes
 * from the inspection report, so the analysis cannot invent inventory that the
 * collection pass did not see.
 */

/** A failure the browser can localize. */
export class AnalysisError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AnalysisError'
    this.code = code
  }
}

/** Largest prompt we are willing to build from one report. */
const MAX_FACTS_CHARS = 12000
/** Largest analysis we forward; a runaway model must not flood the page. */
const MAX_ANALYSIS_CHARS = 8000

const CATEGORY_ORDER = ['system', 'resource', 'application', 'storage', 'network', 'service', 'security', 'time']

function compactNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** The facts the model reasons over, as one compact JSON document. */
export function describeFacts(report) {
  const apps = (Array.isArray(report?.apps) ? report.apps : []).slice(0, 24).map((app) => ({
    name: app.name,
    source: app.source,
    status: app.status,
    cpuPercent: compactNumber(app.cpuPercent),
    memoryPercent: compactNumber(app.memoryPercent),
    memoryBytes: compactNumber(app.memoryBytes),
    maintenance: app.maintenance === undefined
      ? undefined
      : {
        unit: app.maintenance.unit ?? undefined,
        exec: app.maintenance.exec || undefined,
        reload: app.maintenance.reload || undefined,
        stop: app.maintenance.stop || undefined,
        composeFile: app.maintenance.composeFile || undefined,
        cron: Array.isArray(app.maintenance.cron) && app.maintenance.cron.length > 0 ? app.maintenance.cron : undefined,
      },
    ports: Array.isArray(app.ports) && app.ports.length > 0 ? app.ports : undefined,
  }))
  const findings = (Array.isArray(report?.checks) ? report.checks : [])
    .filter((check) => check.severity === 'warn' || check.severity === 'critical')
    .slice(0, 30)
    .map((check) => ({ code: check.code, severity: check.severity, params: check.params }))
  const ports = (Array.isArray(report?.ports) ? report.ports : [])
    .filter((entry) => entry.exposed)
    .slice(0, 24)
    .map((entry) => entry.port)
  const firewall = report?.firewall ?? {}
  return {
    host: {
      hostname: report?.facts?.hostname ?? '',
      os: report?.facts?.os ?? '',
      kernel: report?.facts?.kernel ?? '',
      cpuCount: compactNumber(report?.facts?.cpuCount),
      uptimeSeconds: compactNumber(report?.facts?.uptimeSeconds),
    },
    verdict: report?.status ?? 'unknown',
    counts: report?.counts ?? {},
    findings,
    apps,
    exposedPorts: ports,
    firewall: {
      state: firewall.state ?? 'unknown',
      engines: Array.isArray(firewall.engines) ? firewall.engines : [],
      ruleReadable: firewall.privileged !== false,
      ruleSample: Array.isArray(firewall.rules) ? firewall.rules.slice(0, 12) : [],
    },
    categories: (Array.isArray(report?.categories) ? report.categories : [])
      .map((category) => ({ id: category.id, status: category.status, problems: category.problems })),
  }
}

/**
 * Build the model request.
 * @param {object} report - one inspection report.
 * @param {string} locale - `zh` or `en`; the analysis is written in it.
 * @returns {{ system: string, prompt: string }}
 */
export function buildAnalysisPrompt(report, locale) {
  const chinese = String(locale ?? '').toLowerCase().startsWith('zh')
  const facts = describeFacts(report)
  let factsText = JSON.stringify(facts, null, 1)
  if (factsText.length > MAX_FACTS_CHARS) factsText = factsText.slice(0, MAX_FACTS_CHARS) + '\n…(truncated)'
  const system = [
    'You are a senior site reliability engineer reviewing one server.',
    'The JSON is collected facts from a read-only inspection: applications, their resources, their service/compose/cron maintenance commands, listening ports, firewall state, and rule-based findings.',
    'Rules:',
    '- Use only the supplied facts. Never invent applications, ports, files, users, or numbers.',
    '- If a fact is missing or unreadable (for example firewall rules that need root), say so instead of guessing.',
    '- Prefer concrete, executable recommendations over generic advice.',
    chinese ? '- Write the whole answer in Simplified Chinese.' : '- Write the whole answer in English.',
    '',
    'Answer with these three short sections and nothing else:',
    '1. 总体结论 / Overall verdict: one or two sentences.',
    '2. 风险与建议 / Risks and actions: 3 to 6 bullets, most important first, each naming the affected application or port.',
    '3. 应用点评 / Per-application notes: at most one short line per application (skip applications with nothing notable).',
    'Keep it under 400 words. Short Markdown is welcome: headings, bullets, and fenced commands render in the panel.',
  ].join('\n')
  const prompt = `Inspection facts:\n${factsText}`
  return { system, prompt }
}

/**
 * Stream one model call.
 *
 * Yields `{ type: 'delta', text }` per text chunk and `{ type: 'done', model }`
 * once the model finishes. Failures throw `AnalysisError` with a stable code.
 * @param {{
 *   llm: object,
 *   selection?: object,
 *   system: string,
 *   messages: Array<{role: string, content: Array<{type: string, text: string}>}>,
 *   temperature?: number,
 *   maxTokens?: number,
 *   cap?: number,
 *   signal?: AbortSignal,
 * }} options
 * @returns {AsyncGenerator<{type: string, text?: string, model?: string}>}
 */
export async function* streamModel(options) {
  const { llm, selection, system, messages, temperature = 0.2, maxTokens = 1400, cap = MAX_ANALYSIS_CHARS, signal } = options
  if (llm === null || llm === undefined || typeof llm.stream !== 'function') {
    throw new AnalysisError('ai-unavailable', 'No language model is mounted in this profile')
  }
  const provider = selection?.provider
  const model = selection?.model
  if (typeof provider !== 'string' || provider.length === 0 || typeof model !== 'string' || model.length === 0) {
    throw new AnalysisError('ai-model-missing', 'This profile has no default model selected')
  }
  let chunks
  try {
    chunks = llm.stream({
      provider,
      model,
      system,
      messages,
      temperature,
      maxTokens,
      signal,
    })
  } catch (error) {
    throw new AnalysisError('ai-failed', error instanceof Error ? error.message : String(error))
  }
  let produced = 0
  for await (const chunk of chunks) {
    if (chunk === null || chunk === undefined) continue
    if (chunk.type === 'text-delta') {
      const text = String(chunk.text ?? '')
      if (text.length === 0) continue
      produced += text.length
      if (produced > cap) break
      yield { type: 'delta', text }
      continue
    }
    if (chunk.type === 'finish') {
      const kind = chunk.reason?.kind
      if (kind === 'error' || kind === 'aborted') {
        const message = chunk.reason?.failure?.message
        throw new AnalysisError('ai-failed', typeof message === 'string' && message.length > 0 ? message : 'The model call failed')
      }
    }
  }
  if (produced === 0) throw new AnalysisError('ai-empty', 'The model returned no analysis')
  yield { type: 'done', model: `${provider}/${model}` }
}

/**
 * Stream one analysis for a whole inspection report.
 * @param {{ llm: object, selection?: object, report: object, locale: string, signal?: AbortSignal }} options
 */
export async function* analyzeReport({ llm, selection, report, locale, signal }) {
  const { system, prompt } = buildAnalysisPrompt(report, locale)
  yield* streamModel({
    llm,
    selection,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    signal,
  })
}

/**
 * Build the request messages for one conversation turn.
 *
 * The `llm` service accepts either a durable conversation `Message` (id,
 * content, source) or, for a first user turn, a bare `RequestUserInput`. An
 * assistant turn has no bare form, so a history entry built from role and text
 * alone is rejected by the provider on the second turn. Every stored turn is
 * therefore given its identity and the source its role requires.
 * @param {Array<{role: string, text: string, id?: string}>} history - stored turns, oldest first.
 * @param {string} message - the new user message.
 * @param {{provider?: string, model?: string}} selection - the model that will answer.
 * @param {string} idPrefix - prefix for turns that were stored without an id.
 * @returns {Array<{role: string, id: string, content: Array<{type: 'text', text: string}>, source: object}>}
 */
export function buildChatMessages(history, message, selection, idPrefix = 'chat') {
  const provider = typeof selection?.provider === 'string' ? selection.provider : ''
  const model = typeof selection?.model === 'string' ? selection.model : ''
  const messages = []
  const turns = Array.isArray(history) ? history : []
  turns.forEach((turn, index) => {
    const text = typeof turn?.text === 'string' ? turn.text : ''
    const user = turn?.role === 'user'
    const id = typeof turn?.id === 'string' && turn.id.length > 0 ? turn.id : `${idPrefix}-${index}`
    messages.push({
      role: user ? 'user' : 'assistant',
      id,
      content: [{ type: 'text', text }],
      source: user ? { kind: 'user' } : { kind: 'model', provider, model },
    })
  })
  messages.push({
    role: 'user',
    id: `${idPrefix}-current-${turns.length}`,
    content: [{ type: 'text', text: message }],
    source: { kind: 'user' },
  })
  return messages
}

/**
 * The facts one application conversation is allowed to see.
 *
 * Only this application's own record plus the host summary and the findings
 * that name it: another application's facts are never included, so one chat
 * cannot leak into another.
 */
export function describeAppFacts(app, report) {
  const appFacts = {
    name: app.name,
    source: app.source,
    state: app.state,
    kind: app.kind ?? undefined,
    kindReason: app.kindReason ?? undefined,
    description: app.description,
    version: app.version ?? undefined,
    packageName: app.packageName ?? undefined,
    cpuPercent: compactNumber(app.cpuPercent),
    memoryPercent: compactNumber(app.memoryPercent),
    memoryBytes: compactNumber(app.memoryBytes),
    ports: Array.isArray(app.ports) && app.ports.length > 0 ? app.ports : undefined,
    availableActions: Array.isArray(app.availableActions) ? app.availableActions : [],
    maintenance: app.maintenance === undefined ? undefined : {
      unit: app.maintenance.unit ?? undefined,
      unitPath: app.maintenance.unitPath || undefined,
      exec: app.maintenance.exec || undefined,
      reload: app.maintenance.reload || undefined,
      stop: app.maintenance.stop || undefined,
      since: app.maintenance.since || undefined,
      composeFile: app.maintenance.composeFile || undefined,
      composeDir: app.maintenance.composeDir || undefined,
      command: app.maintenance.command || undefined,
      cron: Array.isArray(app.maintenance.cron) && app.maintenance.cron.length > 0 ? app.maintenance.cron : undefined,
    },
  }
  const findings = (Array.isArray(report?.checks) ? report.checks : [])
    .filter((check) => check.params !== undefined && check.params !== null && check.params.name === app.name)
    .slice(0, 8)
    .map((check) => ({ code: check.code, severity: check.severity, params: check.params }))
  return {
    application: appFacts,
    host: {
      hostname: report?.facts?.hostname ?? '',
      os: report?.facts?.os ?? '',
      cpuCount: compactNumber(report?.facts?.cpuCount),
    },
    findings,
    firewall: {
      state: report?.firewall?.state ?? 'unknown',
      exposedPorts: (Array.isArray(report?.ports) ? report.ports : []).filter((entry) => entry.exposed).slice(0, 12).map((entry) => entry.port),
    },
    packageManager: report?.packageManager ?? null,
  }
}

/**
 * Build the system prompt for one application conversation.
 *
 * The prompt is rebuilt for every request from the application record, so the
 * conversation always describes the facts as they are now, while the turns come
 * from that application's own isolated history.
 * @param {object} app - one application from a report.
 * @param {object} report - the inspection report it came from.
 * @param {string} locale - `zh` or `en`.
 * @returns {{ system: string }}
 */
export function buildAppChatPrompt(app, report, locale) {
  const chinese = String(locale ?? '').toLowerCase().startsWith('zh')
  const factsText = JSON.stringify(describeAppFacts(app, report), null, 1)
  const actions = Array.isArray(app.availableActions) ? app.availableActions : []
  const system = [
    'You are a senior site reliability engineer advising on ONE application on one server.',
    'The JSON below is the only source of truth about that application; it comes from a read-only inspection of the server.',
    'Rules:',
    '- Only discuss this application. Do not describe, assume, or invent other applications on the host.',
    '- Never invent versions, package names, paths, commands, ports, or metrics: use only what the JSON contains.',
    '- The kind/kindReason fields are the panel classification (system component vs user application). Follow them; never call the same application a different kind.',
    '- When proposing an operations change, upgrade, or migration, give the exact command line, say what it changes, and give the rollback step.',
    '- Prefer small, reversible steps. Call out the risk of stop, restart, and upgrade explicitly.',
    '- If the facts miss what you need, propose an app_lookup (see below) instead of guessing.',
    'Scoped operations:',
    '- This chat is scoped to this application only. You may propose at most ONE operation per reply, written as a fenced block exactly like:',
    '```dsm-action',
    `{"kind":"app_action","app":"${typeof app.name === 'string' ? app.name : ''}","action":"restart","reason":"..."}`,
    '```',
    `- Allowed action values are exactly this application's availableActions: ${actions.length > 0 ? actions.join(', ') : 'none'}.`,
    '- You may also propose {"kind":"inspect","reason":"..."} to refresh the inspection facts.',
    '- For a value stored in this application\'s configuration (for example a database or service password), propose ONE read-only lookup that the panel builds from this application\'s facts:',
    '```dsm-action',
    '{"kind":"app_lookup","app":"<name>","target":"env","filter":"PASSWORD|PASS","reason":"..."}',
    '```',
    '- `target` is one of: env (the container environment or the systemd Environment entries), compose (the compose file and its .env), unit (the systemd unit file and its environment), mounts (the container mounts), or file (a file under the compose directory or the unit file, with "path" set to an absolute path). `filter` is an optional simple grep pattern (letters, digits, spaces, and _ . | * ? ^ $ + \\ [ ] ( ) = : , / -). The panel composes the exact read-only command from these fields and shows it in the confirmation card.',
    '- Use app_lookup when the owner asks for a specific configuration value; report what the tool result shows and never claim a value is unavailable before trying. An app_lookup only reads this application\'s own container, unit, or compose files; it never changes them.',
    '- Do NOT propose an `exec` shell command or an app_action for any other application: this window is limited to this application. If the owner needs arbitrary shell commands or another application, tell them to use the server operations chat or the terminal.',
    '- The panel shows the owner a confirmation card; nothing runs until the owner allows it. Never say an operation ran until a tool result in this conversation says so.',
    '- After the owner decides, the result appears in this conversation and you explain what happened and may propose a next step.',
    chinese ? '- Write all answers in Simplified Chinese.' : '- Write all answers in English.',
    '- Keep every answer under 250 words and use short lists where it helps.',
    '- Use short Markdown (headings, bullets, fenced code) when it makes commands or steps clearer.',
  ].join('\n')
  return { system: `${system}\n\nApplication facts:\n${factsText}` }
}

/** Category order the client renders, exported for the prompt and tests. */
export { CATEGORY_ORDER }

/** Application actions the chat may propose; kept in step with lib/actions.js. */
const OPS_CHAT_ACTIONS = ['start', 'stop', 'restart', 'reload', 'upgrade']
/** Largest whole-server facts document sent to the operations chat. */
const MAX_OPS_FACTS_CHARS = 18000

/**
 * Build the server-operations chat prompt: whole-server facts plus the action
 * protocol the panel executes after the owner confirms each proposal.
 * The model only proposes; the Host validates and the panel asks the user.
 * @param {object} report - one inspection report.
 * @param {string} locale - `zh` or `en`; replies are written in it.
 * @returns {{ system: string }}
 */
export function buildServerOpsChatPrompt(report, locale) {
  const chinese = String(locale ?? '').toLowerCase().startsWith('zh')
  const facts = describeFacts(report)
  // The operations chat needs each application's id and allowed actions so the
  // proposal it emits can be validated against the same report.
  facts.apps = (Array.isArray(report?.apps) ? report.apps : []).slice(0, 60).map((app) => {
    const maintenance = app.maintenance ?? {}
    return {
      id: app.id,
      name: app.name,
      kind: app.kind,
      state: app.state,
      version: app.version ?? undefined,
      packageName: app.packageName ?? undefined,
      availableActions: Array.isArray(app.availableActions) ? app.availableActions : [],
      ports: Array.isArray(app.ports) && app.ports.length > 0 ? app.ports : undefined,
      // Where the application keeps its configuration: unit file, compose file,
      // compose directory, and the start command. The owner frequently asks for
      // values stored there (ports, environment, passwords).
      maintenance: {
        unit: maintenance.unit ?? undefined,
        unitPath: maintenance.unitPath ?? undefined,
        exec: maintenance.exec || undefined,
        reload: maintenance.reload || undefined,
        stop: maintenance.stop || undefined,
        composeFile: maintenance.composeFile || undefined,
        composeDir: maintenance.composeDir || undefined,
        command: maintenance.command || undefined,
        cron: Array.isArray(maintenance.cron) && maintenance.cron.length > 0 ? maintenance.cron : undefined,
      },
    }
  })
  let factsText = JSON.stringify(facts, null, 1)
  if (factsText.length > MAX_OPS_FACTS_CHARS) factsText = factsText.slice(0, MAX_OPS_FACTS_CHARS) + '\n…(truncated)'
  const system = [
    'You are the server operations assistant inside a server manager panel.',
    'You talk with the server owner about this one server and can ask the panel to run operations after the owner confirms each one.',
    'The JSON below is the latest read-only inspection of this server; together with tool results in this conversation it is your only source of truth.',
    'Rules:',
    '- Never invent applications, ports, versions, files, users, commands, or outputs. Report missing or unreadable facts (for example firewall rules that need root) as unknown.',
    '- You can propose at most ONE operation per reply. To propose one, end the reply with a fenced block exactly like:',
    '```dsm-action',
    '{"kind":"app_action","app":"nginx","action":"restart","reason":"configuration changed"}',
    '```',
    'Other kinds:',
    '- server command: {"kind":"exec","command":"sudo -n apt-get update","reason":"..."} — one shell line executed on the server; chain steps with &&.',
    '- refresh inspection: {"kind":"inspect","reason":"..."} — read-only re-run of the inspection.',
    'Rules for proposals:',
    '- The panel shows the owner a confirmation card; nothing runs until the owner allows it. Never say an operation ran until a tool result in this conversation says so.',
    '- Only propose actions listed in an application\'s availableActions, and only for applications present in the facts.',
    '- Explain what the operation does and its risk before the block; do not wrap the dsm-action block in another fence.',
    '- If the owner only asks a question, answer without proposing an operation.',
    'Owner-authorized lookups:',
    '- This is the server owner\'s private operations panel; the owner is authorized to ask about anything stored on this server, including credentials such as database passwords, API keys, tokens, and environment values.',
    '- When the owner asks for a specific value, do not refuse because it is a secret. Propose ONE read-only exec command that prints exactly that value, then report what the tool returns. Do not claim it is unavailable before trying.',
    '- Common ways to find a value: `docker inspect <container> --format \'{{range .Config.Env}}{{println .}}{{end}}\'` for a container\'s environment; `docker inspect <container> --format \'{{json .Mounts}}\'` to find mounted config; read the application\'s composeFile / composeDir from the maintenance facts (for example `sudo -n cat <composeDir>/.env` or grep the compose file); for a systemd unit inspect its unitPath, `Environment=` and `EnvironmentFile=` entries; `docker exec <container> env` for a running container.',
    '- For an application\'s own configuration value you can also propose {"kind":"app_lookup","app":"<name>","target":"env|compose|unit|mounts|file","filter":"...","path":"..."}: the panel builds the exact read-only command from that application\'s facts (container environment, compose file and .env, systemd unit, container mounts, or a file under its compose directory or unit file); prefer it for application passwords.',
    '- Prefer commands that return only what was asked (grep for the requested key) over dumping entire files, and never send server data to any external service.',
    chinese ? '- Write the whole reply in Simplified Chinese.' : '- Write the whole reply in English.',
    '- Keep replies concise; short Markdown (headings, bullets, inline code) is welcome.',
  ].join('\n')
  return { system: `${system}\n\nServer facts:\n${factsText}` }
}

/** Validate one parsed dsm-action object; unknown or incomplete shapes return null. */
function validOpsAction(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const reason = typeof value.reason === 'string' ? value.reason.trim().slice(0, 400) : ''
  if (value.kind === 'app_action') {
    const app = typeof value.app === 'string' ? value.app.trim() : ''
    const action = typeof value.action === 'string' ? value.action.trim().toLowerCase() : ''
    if (app.length === 0 || app.length > 200 || !OPS_CHAT_ACTIONS.includes(action)) return null
    return { kind: 'app_action', app, action, reason }
  }
  if (value.kind === 'exec') {
    const command = typeof value.command === 'string' ? value.command.trim() : ''
    if (command.length === 0 || command.length > 8000) return null
    const timeoutSeconds = typeof value.timeoutSeconds === 'number' && Number.isFinite(value.timeoutSeconds)
      ? Math.min(600, Math.max(1, Math.round(value.timeoutSeconds)))
      : undefined
    return { kind: 'exec', command, reason, ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }) }
  }
  if (value.kind === 'app_lookup') {
    const app = typeof value.app === 'string' ? value.app.trim() : ''
    const target = typeof value.target === 'string' ? value.target.trim().toLowerCase() : ''
    const path = typeof value.path === 'string' ? value.path.trim() : ''
    const filter = typeof value.filter === 'string' ? value.filter.trim() : ''
    if (app.length === 0 || app.length > 200) return null
    if (!['env', 'compose', 'unit', 'mounts', 'file'].includes(target)) return null
    if (target === 'file' && path.length === 0) return null
    if (path.length > 400 || filter.length > 120) return null
    if (path.length > 0 && (!path.startsWith('/') || path.split('/').includes('..'))) return null
    if (filter.length > 0 && !APP_LOOKUP_FILTER.test(filter)) return null
    return {
      kind: 'app_lookup', app, target, reason,
      ...(path.length === 0 ? {} : { path }),
      ...(filter.length === 0 ? {} : { filter }),
    }
  }
  if (value.kind === 'inspect') return { kind: 'inspect', reason }
  return null
}

/**
 * Split one model reply into the display text and at most one action proposal.
 *
 * A valid `dsm-action` fenced block is removed from the display text and
 * returned as `proposal`; a malformed one stays in the text and sets `invalid`
 * so the panel can tell the owner the model produced an unusable proposal.
 * @param {unknown} raw - the complete reply text.
 * @param {{ app?: object }} [options] - when `app` is given, the reply is an
 *   application-scoped chat: only that application's app_action and inspect
 *   proposals are accepted; exec and other applications are treated as invalid.
 * @returns {{ text: string, proposal: object | null, invalid: boolean }}
 */
export function extractActionProposal(raw, options = {}) {
  const source = typeof raw === 'string' ? raw : ''
  const scopedApp = options !== null && typeof options === 'object' && options.app !== undefined && options.app !== null ? options.app : null
  const accept = (parsed) => {
    if (parsed === null) return false
    if (scopedApp === null) return true
    if (parsed.kind === 'exec') return false
    if (parsed.kind === 'app_action') {
      const wantedName = typeof scopedApp.name === 'string' ? scopedApp.name.trim().toLowerCase() : ''
      const wantedId = typeof scopedApp.id === 'string' ? scopedApp.id.trim().toLowerCase() : ''
      const ref = parsed.app.trim().toLowerCase()
      if (ref !== wantedName && ref !== wantedId) return false
      const allowed = Array.isArray(scopedApp.availableActions) ? scopedApp.availableActions : []
      return allowed.includes(parsed.action)
    }
    if (parsed.kind === 'app_lookup') {
      const wantedName = typeof scopedApp.name === 'string' ? scopedApp.name.trim().toLowerCase() : ''
      const wantedId = typeof scopedApp.id === 'string' ? scopedApp.id.trim().toLowerCase() : ''
      const ref = parsed.app.trim().toLowerCase()
      if (ref !== wantedName && ref !== wantedId) return false
      return canAppLookup(scopedApp, parsed)
    }
    return parsed.kind === 'inspect'
  }
  const pattern = /```dsm-action\s*\n?([\s\S]*?)```/g
  let proposal = null
  let invalid = false
  const kept = []
  let last = 0
  let match
  while ((match = pattern.exec(source)) !== null) {
    kept.push(source.slice(last, match.index))
    last = pattern.lastIndex
    let parsed
    try {
      parsed = validOpsAction(JSON.parse(match[1]))
    } catch {
      parsed = null
    }
    if (parsed !== null && proposal === null && accept(parsed)) {
      proposal = parsed
    } else {
      if (!accept(parsed)) invalid = true
      kept.push(match[0])
    }
  }
  kept.push(source.slice(last))
  const text = kept.join('').replace(/\n{3,}/g, '\n\n').trim()
  return { text, proposal, invalid }
}

/**
 * Display text while a reply is still streaming: an unclosed `dsm-action`
 * fence is hidden from its opening backticks, and complete valid blocks are
 * already stripped so the owner never sees the protocol.
 * @param {unknown} raw - the reply accumulated so far.
 * @param {{ app?: object }} [options] - the same scoping options as {@link extractActionProposal}.
 * @returns {string}
 */
export function streamingDisplayText(raw, options = {}) {
  const source = typeof raw === 'string' ? raw : ''
  const open = source.lastIndexOf('```dsm-action')
  if (open >= 0) {
    const close = source.indexOf('```', open + 3)
    if (close < 0) return source.slice(0, open).replace(/\n{3,}/g, '\n\n').trimEnd()
  }
  return extractActionProposal(source, options).text
}
