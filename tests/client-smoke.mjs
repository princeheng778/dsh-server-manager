/**
 * Local smoke test for the server manager's browser half, run without a
 * browser: the module loader is stubbed, React is replaced with a tiny
 * renderer that invokes function components, and the Host Fetch API is faked.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/client-smoke.mjs
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')

// ------------------------------------------------------------ React stand-in
let hookQueue = []
let hookIndex = 0
// Refs survive re-renders on purpose: the real component keeps its refs while
// it is mounted, and the terminal's session handle lives in one of them.
let persistentRefs = []
function resetHooks(values) {
  hookQueue = [...values]
  hookIndex = 0
}
function resetRefs() {
  persistentRefs = []
}
function nextHook(fallback) {
  return hookQueue.length > 0 ? hookQueue.shift() : fallback
}

const React = {
  Fragment: Symbol('Fragment'),
  createElement(type, props, ...children) {
    const merged = { ...(props ?? {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged }
  },
  useState(initial) {
    hookIndex += 1
    const value = nextHook(typeof initial === 'function' ? initial() : initial)
    return [value, () => {}]
  },
  useEffect() {
    hookIndex += 1
    return undefined
  },
  useCallback(fn) {
    hookIndex += 1
    return fn
  },
  useRef(initial) {
    const index = hookIndex
    hookIndex += 1
    if (persistentRefs[index] === undefined) persistentRefs[index] = { current: initial }
    return persistentRefs[index]
  },
}

// ------------------------------------------------------- module loader stand-in
let loaded
globalThis.window = {
  __ModuleLoader__: {
    load(specification) {
      loaded = specification
    },
  },
}

const requireStub = (id) => {
  if (id === 'react') return React
  throw new Error(`unexpected module import: ${id}`)
}

// The module registers itself while evaluating.
new Function('window', 'require', `${source}\n`)(globalThis.window, requireStub)
assert.ok(loaded !== undefined, 'client.js registered a module')
assert.equal(loaded.id, 'dsh-server-manager')

// ------------------------------------------------------------------- the test
const host = loaded.factory(requireStub)
assert.equal(host.name, 'dsh-server-manager')
assert.deepEqual(host.inject, ['slots', 'locale'])

let dictionaries
let activeLocale = 'zh'
const registrations = []
const strips = []
const ctx = {
  effect(callback) {
    const disposer = callback()
    return typeof disposer === 'function' ? disposer : () => {}
  },
  locale: {
    register(namespace, dicts) {
      dictionaries = { namespace, dicts }
      return () => {}
    },
    bind(namespace) {
      return (key, params) => {
        const template = dictionaries?.dicts?.[activeLocale]?.[key] ?? key
        if (params === undefined || params === null) return template
        return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
      }
    },
    subscribe() { return () => {} },
  },
  slots: {
    inject(owner, callback) {
      strips.push(owner)
      callback()
      return () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
}

host.apply(ctx)

assert.equal(dictionaries.namespace, 'dsh-server-manager')
assert.ok(dictionaries.dicts.en && dictionaries.dicts.zh, 'both dictionaries are registered')
assert.deepEqual(strips, ['sidebar.panellist', 'main'])

const sidebar = registrations.find((entry) => entry.options.name === 'sidebar.panellist')
const main = registrations.find((entry) => entry.options.name === 'main')
assert.ok(sidebar, 'sidebar entry registered')
assert.ok(main, 'main panel registered')
assert.equal(sidebar.options.id, 'server-manager')
assert.equal(main.options.key, 'server-manager')
assert.equal(sidebar.options.locale, 'dsh-server-manager')
assert.equal(sidebar.options.label(), '服务器管理', 'localized label follows the active locale')
activeLocale = 'en'
assert.equal(sidebar.options.label(), 'Server manager')
activeLocale = 'zh'

// ---------------------------------------------------------------- mini render
const invoke = (element, depth = 0) => {
  if (element === null || element === undefined || typeof element !== 'object') return element
  if (Array.isArray(element)) return element.map((child) => invoke(child, depth))
  if (depth > 30) return element
  const { type, props } = element
  if (typeof type === 'function') {
    const rendered = type(props ?? {})
    return invoke(rendered, depth + 1)
  }
  if (props !== undefined && props.children !== undefined) {
    return { ...element, props: { ...props, children: invoke(props.children, depth + 1) } }
  }
  return element
}

const textOf = (node) => {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (typeof node === 'object' && node.props !== undefined) return textOf(node.props.children)
  return ''
}

const iconElement = invoke({ type: sidebar.component, props: { size: 22, active: false } })
assert.equal(iconElement.type, 'svg')
assert.equal(iconElement.props.width, 22)
assert.ok(Array.isArray(iconElement.props.children) || typeof iconElement.props.children === 'object')

const sampleServer = {
  id: 's1',
  name: 'web-01',
  host: '10.0.0.5',
  port: 22,
  user: 'deploy',
  auth: 'key',
  keyPath: '/home/deploy/.ssh/id_ed25519',
  hasPassword: false,
  status: {
    status: 'online',
    checkedAt: 1_767_000_000_000,
    metrics: {
      hostname: 'web-01',
      kernel: 'Linux 6.8.0 x86_64',
      os: 'Ubuntu 24.04.1 LTS',
      uptimeSeconds: 184_560,
      uptimeText: 'up 2 days, 3:16, 2 users, load average: 0.42, 0.31, 0.25',
      loadAverage: [0.42, 0.31, 0.25],
      cpuCount: 8,
      cpuUsagePercent: 17.5,
      loggedInUsers: 2,
      remoteTime: '2026-12-08T12:55:00Z',
      memory: { totalBytes: 16_683_531_264, usedBytes: 10_426_402_816, usedPercent: 62.5 },
      disks: [
        { filesystem: '/dev/nvme0n1p2', mount: '/', sizeKb: 102_687_672, usedKb: 41_234_567, usedPercent: 43 },
        { filesystem: '/dev/nvme0n1p1', mount: '/boot/efi', sizeKb: 523_248, usedKb: 12_640, usedPercent: 93 },
      ],
    },
  },
}

// 1. Empty list view.
resetHooks([0, [], null, true, null, null, null, false, null, null, null, null, false, null, {}, null, {}, null])
const emptyTree = invoke({ type: main.component, props: {} })
assert.match(textOf(emptyTree), /服务器管理/)
assert.match(textOf(emptyTree), /还没有添加服务器/)

// 1b. The server list offers a connection switch per saved server.
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, null, null, null, null, false, null, {}, null, {}, null])
const listTree = invoke({ type: main.component, props: {} })
assert.ok(findElement(listTree, (element) => element.props?.role === 'button' && String(element.props?.className ?? '').includes('dsm-row-open')), 'a server row opens the server')
const listText = textOf(listTree)
assert.ok(listText.includes('断开') || listText.includes('打开'), 'the merged control names the connection action')
// 2. Detail view with a full health report.
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null, null, false, null, {}, null, {}, null, null, null, true])
const detailTree = invoke({ type: main.component, props: {} })
const detailText = textOf(detailTree)
for (const expected of [
  'web-01', 'deploy@10.0.0.5:22',
  '运行时长', '2 天 3 小时', '启动于',
  '平均负载', '1 分钟', '5 分钟', '15 分钟', '8 核',
  '17.5%', '62.5%', '磁盘', '93%', '/boot/efi', '2 个挂载点', '详情',
  '终端', '打开终端',
]) {
  assert.ok(detailText.includes(expected), `detail view shows ${expected}; got: ${detailText.slice(0, 400)}`)
}
assert.ok(!detailText.includes('/dev/nvme0n1p2'), 'the per-mount rows stay collapsed until the disk tile is opened')

// The disk tile expands its detail only when opened.
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null, null, false, null, {}, null, {}, null, null, null, false, true])
const expandedTree = invoke({ type: main.component, props: {} })
const expandedText = textOf(expandedTree)
assert.ok(expandedText.includes('/dev/nvme0n1p2'), 'the opened disk tile lists every mount')
assert.ok(expandedText.includes('挂载点'), 'the opened tile has a heading')
assert.ok(expandedText.includes('收起'), 'the opened tile offers collapse')

// Print the two cards the review called unreadable, so the rendered wording is
// inspectable without a browser.
const compact = (node) => textOf(node).replace(/\s+/g, ' ').trim()
const grid = findElement(detailTree, (element) => element.props?.className === 'dsm-grid')
assert.ok(grid, 'the metric grid is rendered')
console.log(`rendered metrics (zh): ${compact(grid)}`)
console.log(`rendered load card (zh): ${compact(findElement(grid, (element) => element.props?.className === 'dsm-load-row'))}`)

// 4. Editor form, password mode.
resetHooks([0, [], null, true, null, null, null, false, null, {
  id: 'srv-new',
  isNew: true,
  name: 'db-01',
  host: '10.0.0.9',
  port: '22',
  user: 'root',
  auth: 'password',
  keyPath: '',
  note: '',
  password: '',
  hasPassword: false,
}, null, null, false, null, {}, null, {}, null])
const formTree = invoke({ type: main.component, props: {} })
const formText = textOf(formTree)
assert.match(formText, /添加服务器/)
assert.match(formText, /密码/)
assert.match(formText, /sudo 密码/)
assert.match(formText, /仅用于需要 root 权限的巡检数据/)
assert.match(formText, /备注（选填）/)
assert.ok((formText.match(/测试/g) ?? []).length >= 3, 'both secret fields and the save row offer test buttons')

// -------------------------------------------------- dictionary key coverage
const usedKeys = [...source.matchAll(/(?<![\w$])t\('([^']+)'/g)].map((match) => match[1])
const errorCodes = [
  'password-missing', 'ssh-auth', 'ssh-refused', 'ssh-dns', 'ssh-timeout', 'ssh-host-key',
  'ssh-missing', 'ssh-failed', 'unknown-server', 'config-unavailable', 'config-save-failed',
  'limit', 'bad-server', 'bad-request', 'route', 'internal',
  'ai-unavailable', 'ai-model-missing', 'ai-failed', 'ai-empty', 'inspection-missing', 'client',
]
for (const code of errorCodes) usedKeys.push(`error.code.${code}`)
// Keys the component builds at run time cannot be found by scanning t() calls.
for (const state of ['idle', 'connecting', 'live', 'exited', 'closed', 'error']) usedKeys.push(`terminal.status.${state}`)
for (const id of ['system', 'resource', 'application', 'storage', 'network', 'service', 'security', 'time']) {
  usedKeys.push(`inspect.category.${id}`)
}
for (const status of ['ok', 'warn', 'critical']) usedKeys.push(`inspect.status.${status}`)
for (const severity of ['ok', 'info', 'warn', 'critical']) usedKeys.push(`inspect.severity.${severity}`)
for (const kind of ['system', 'user']) usedKeys.push('inspect.appKind.' + kind)
for (const reason of ['core-unit', 'package-priority', 'admin-unit', 'installed-package', 'custom', 'container', 'base-image', 'manual', 'system-package']) {
  usedKeys.push('inspect.appKindReason.' + reason)
}
for (const group of ['user', 'system']) usedKeys.push('inspect.appGroup.' + group)
usedKeys.push('inspect.appsSummary')
usedKeys.push('inspect.appSource.systemd', 'inspect.appSource.docker')
const inspectCheckCodes = [
  'system.facts', 'system.systemd', 'system.reboot',
  'resource.load', 'resource.cpu', 'resource.memory', 'resource.swap', 'resource.swap-none',
  'storage.usage', 'storage.inode', 'storage.readonly', 'storage.healthy',
  'network.listen', 'network.estab', 'port.exposed',
  'app.memory-high', 'app.cpu-high',
  'service.failed', 'service.failed-ok', 'service.zombie',
  'security.ssh-root', 'security.ssh-root-ok', 'security.ssh-password',
  'security.firewall', 'security.firewall-ok', 'security.firewall-unknown', 'security.sessions',
  'time.ntp', 'time.ntp-ok', 'time.ntp-unknown',
]
for (const code of inspectCheckCodes) usedKeys.push(`inspect.check.${code}`)
const shippedLocales = ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
const placeholdersOf = (value) => [...String(value).matchAll(/\{[A-Za-z0-9_]+\}/g)].map((match) => match[0]).sort().join(',')
for (const locale of shippedLocales) {
  const dict = dictionaries.dicts[locale]
  assert.ok(dict, `the ${locale} dictionary is registered`)
  for (const key of usedKeys) {
    assert.ok(typeof dict[key] === 'string' && dict[key].length > 0, `${locale} is missing "${key}"`)
  }
}
const enKeys = new Set(Object.keys(dictionaries.dicts.en))
for (const locale of shippedLocales) {
  const keys = Object.keys(dictionaries.dicts[locale])
  assert.deepEqual([...keys].sort(), [...enKeys].sort(), `${locale} describes the same keys as en`)
  for (const key of enKeys) {
    assert.equal(placeholdersOf(dictionaries.dicts[locale][key]), placeholdersOf(dictionaries.dicts.en[key]), `${locale} keeps the placeholders of "${key}"`)
  }
}
for (const locale of shippedLocales) {
  const meta = JSON.parse(await readFile(new URL(`../locale/${locale}.json`, import.meta.url), 'utf8'))
  assert.ok(typeof meta.meta?.title === 'string' && meta.meta.title.length > 0, `${locale} has a plugin title`)
  assert.ok(typeof meta.meta?.description === 'string' && meta.meta.description.length > 0, `${locale} has a plugin description`)
}

// ------------------------------------------- password is never cleared by edit
/** Find the first element in a raw tree whose predicate matches. */
function findElement(node, predicate, depth = 0) {
  if (node === null || node === undefined || typeof node !== 'object' || depth > 40) return undefined
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findElement(child, predicate, depth + 1)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  if (predicate(node)) return node
  return node.props === undefined ? undefined : findElement(node.props.children, predicate, depth + 1)
}

function submitOf(formComponent, draft) {
  resetHooks([draft])
  const submitted = []
  const rendered = formComponent({ ...formComponentProps, onSubmit: (request) => submitted.push(request) })
  const formNode = findElement(rendered, (element) => element.type === 'form' && typeof element.props?.onSubmit === 'function')
  assert.ok(formNode, 'the editor renders a submit form')
  formNode.props.onSubmit({ preventDefault() {} })
  return { submitted, rendered }
}

// Render the page once with an editor open, then reuse the form component and
// its real props so the submit handler is exercised in isolation.
resetHooks([0, [], null, true, null, null, null, false, null, {
  id: 'srv-1',
  isNew: false,
  name: 'db-01',
  host: '10.0.0.9',
  port: '22',
  user: 'root',
  auth: 'password',
  keyPath: '',
  note: '',
  password: '',
  hasPassword: true,
}, null, null, false, null, {}, null, {}, null])
const rawPage = main.component({})
const formElement = findElement(rawPage, (element) => typeof element.type === 'function' && element.type.name === 'ServerForm')
assert.ok(formElement, 'the editor form component is mounted')
const formComponentProps = formElement.props

const untouched = submitOf(formElement.type, { ...formComponentProps.draft, password: '', hasPassword: true })
assert.equal(untouched.submitted.length, 1, 'submit produced one request')
assert.ok(!('password' in untouched.submitted[0]), 'an untouched password field must omit the password, not clear it')

const typed = submitOf(formElement.type, { ...formComponentProps.draft, password: 'hunter2', hasPassword: true })
assert.equal(typed.submitted[0].password, 'hunter2', 'a typed password is submitted')

const sudoUntouched = submitOf(formElement.type, { ...formComponentProps.draft, sudoPassword: '', hasSudoPassword: true })
assert.equal(sudoUntouched.submitted.length, 1)
assert.ok(!('sudoPassword' in sudoUntouched.submitted[0]), 'an untouched sudo password field must not clear it')
const sudoTyped = submitOf(formElement.type, { ...formComponentProps.draft, sudoPassword: 'sudopw', hasSudoPassword: true })
assert.equal(sudoTyped.submitted[0].sudoPassword, 'sudopw', 'a typed sudo password is submitted')

const newServer = submitOf(formElement.type, { ...formComponentProps.draft, isNew: true, hasPassword: false, password: '' })
assert.equal(newServer.submitted.length, 0, 'a new password server without a password is refused before saving')

// The Test button beside Save checks the SSH login and, when a sudo password
// is provided, the sudo password too. Nothing is saved.
const formTestCalls = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
  formTestCalls.push({ url: String(url), body })
  return { ok: true, json: async () => ({ ok: true, value: { kind: body?.kind, ok: true } }) }
}
resetHooks([{ ...formComponentProps.draft, auth: 'password', password: 'pw', hasPassword: false, sudoPassword: 'sudo-pw', hasSudoPassword: false, note: '' }])
const renderedForm = formElement.type({ ...formComponentProps })
const actionRow = findElement(renderedForm, (element) => String(element.props?.className ?? '') === 'dsm-form-actions')
assert.ok(actionRow, 'the form renders its action row')
const actionButtons = Array.isArray(actionRow.props.children) ? actionRow.props.children : [actionRow.props.children]
const saveTestButton = actionButtons.find((element) => textOf(element) === '测试')
assert.ok(saveTestButton, 'a test button sits beside save')
saveTestButton.props.onClick()
await new Promise((resolve) => setTimeout(resolve, 200))
globalThis.fetch = originalFetch
const testPosts = formTestCalls.filter((call) => call.url.endsWith('/test'))
assert.deepEqual(testPosts.map((call) => call.body.kind), ['ssh', 'sudo'])
assert.equal(testPosts[0].body.password, 'pw')
assert.equal(testPosts[0].body.server.note, '', 'an empty note is sent as empty and is not required')
assert.equal(testPosts[1].body.sudoPassword, 'sudo-pw')

// Without a stored sudo password the same button still tries passwordless
// sudo (sudo -n) and reports the result.
const passwordlessCalls = []
globalThis.fetch = async (url, init) => {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
  passwordlessCalls.push({ url: String(url), body })
  const value = body?.kind === 'sudo' ? { kind: 'sudo', ok: true, passwordless: true } : { kind: 'ssh', ok: true }
  return { ok: true, json: async () => ({ ok: true, value }) }
}
resetHooks([{ ...formComponentProps.draft, auth: 'agent', password: '', hasPassword: false, keyPath: '~/.ssh/id_ed25519', sudoPassword: '', hasSudoPassword: false, note: '' }])
const passwordlessForm = formElement.type({ ...formComponentProps })
const passwordlessActions = findElement(passwordlessForm, (element) => String(element.props?.className ?? '') === 'dsm-form-actions')
const passwordlessButtons = Array.isArray(passwordlessActions.props.children) ? passwordlessActions.props.children : [passwordlessActions.props.children]
passwordlessButtons.find((element) => textOf(element) === '测试').props.onClick()
await new Promise((resolve) => setTimeout(resolve, 200))
globalThis.fetch = originalFetch
const passwordlessPosts = passwordlessCalls.filter((call) => call.url.endsWith('/test'))
assert.deepEqual(passwordlessPosts.map((call) => call.body.kind), ['ssh', 'sudo'])
assert.ok(!('sudoPassword' in passwordlessPosts[1].body), 'passwordless sudo sends no sudo password')
resetHooks([{ ...formComponentProps.draft, sudoPassword: '', hasSudoPassword: false }, null, null, null, { ssh: { kind: 'ssh', ok: true }, sshOk: true, sudo: { kind: 'sudo', ok: true, passwordless: true }, ok: true }])
assert.ok(textOf(formElement.type({ ...formComponentProps })).includes('sudo 免密可用'), 'the form reports passwordless sudo')
resetHooks([{ ...formComponentProps.draft, sudoPassword: '', hasSudoPassword: false }, null, null, null, { ssh: { kind: 'ssh', ok: true }, sshOk: true, sudo: { kind: 'sudo', ok: false, code: 'sudo-password-missing' }, ok: true, sudoOptional: true }])
assert.ok(textOf(formElement.type({ ...formComponentProps })).includes('sudo 需要密码'), 'a host without passwordless sudo still reports the SSH test as working')

// ------------------------------------------------------------ VT screen core
const region = /\/\/ #region vt-core([\s\S]*?)\/\/ #endregion vt-core/.exec(source)
assert.ok(region, 'the VT core region is marked in client.js')
const vt = new Function(`${region[1]}\nreturn { VtScreen, encodeKey, buildPalette, blankCell }`)()
const { VtScreen, encodeKey, buildPalette } = vt

const lineText = (screen, row) => (screen.grid[row] ?? []).map((cell) => cell.ch).join('').replace(/\s+$/, '')

check('vt: plain text lands on the first line', () => {
  const screen = new VtScreen(20, 5)
  screen.write('hello')
  assert.equal(lineText(screen, 0), 'hello')
  assert.equal(screen.col, 5)
})

check('vt: CR/LF and wrapping', () => {
  const screen = new VtScreen(5, 4)
  screen.write('abcdef')
  assert.equal(lineText(screen, 0), 'abcde', 'the sixth character waits at the right margin')
  assert.equal(lineText(screen, 1), 'f', 'then wraps to the next line')
  screen.write('\r\nX')
  assert.equal(lineText(screen, 2), 'X')
})

check('vt: SGR colors and attributes', () => {
  const screen = new VtScreen(10, 2)
  screen.write('\x1b[31mR\x1b[0m\x1b[1;44mB\x1b[0m\x1b[91mh\x1b[0m')
  assert.equal(screen.grid[0][0].fg, 1, 'red is palette index 1')
  assert.equal(screen.grid[0][1].bg, 4, 'blue background')
  assert.equal(screen.grid[0][1].fg, null, 'reset before B left no foreground')
  assert.equal(screen.grid[0][1].fl & 1, 1, 'bold flag')
  assert.equal(screen.grid[0][2].fg, 9, 'bright red is index 9')
})

check('vt: truecolor and 256-color SGR', () => {
  const screen = new VtScreen(10, 2)
  screen.write('\x1b[38;2;10;20;30mX\x1b[0m\x1b[48;5;196mY\x1b[0m')
  assert.equal(screen.grid[0][0].fg, 'rgb(10,20,30)')
  assert.equal(screen.grid[0][1].bg, 196)
  const palette = buildPalette(new Array(16).fill('#000000'))
  assert.equal(palette[196], 'rgb(255,0,0)', 'the 256-color cube resolves')
})

check('vt: cursor addressing and erase', () => {
  const screen = new VtScreen(10, 4)
  screen.write('aaaa\r\nbbbb\r\ncccc')
  screen.write('\x1b[2;3HX')
  assert.equal(lineText(screen, 1), 'bbXb')
  screen.write('\x1b[2J')
  assert.equal(lineText(screen, 1), '')
  screen.write('\x1b[1;1Hone\x1b[K')
  assert.equal(lineText(screen, 0), 'one')
})

check('vt: scrolling keeps scrollback', () => {
  const screen = new VtScreen(10, 3)
  screen.write('1\r\n2\r\n3\r\n4\r\n5')
  assert.deepEqual(screen.scrollback.map((line) => line.map((cell) => cell.ch).join('').trim()), ['1', '2'])
  const viewport = screen.viewport(0).map((line) => line.map((cell) => cell.ch).join('').trim())
  assert.deepEqual(viewport, ['3', '4', '5'])
  const scrolled = screen.viewport(2).map((line) => line.map((cell) => cell.ch).join('').trim())
  assert.deepEqual(scrolled, ['1', '2', '3'], 'a scroll offset shows earlier lines')
})

check('vt: alternate screen restores the primary one', () => {
  const screen = new VtScreen(10, 3)
  screen.write('shell$ ')
  screen.write('\x1b[?1049h')
  screen.write('full screen app')
  assert.match(lineText(screen, 0), /^full scree/)
  screen.write('\x1b[?1049l')
  assert.match(lineText(screen, 0), /^shell\$/)
})

check('vt: private modes are tracked for key encoding', () => {
  const screen = new VtScreen(20, 5)
  screen.write('\x1b[?1h\x1b[?2004h')
  assert.equal(screen.applicationCursor, true)
  assert.equal(screen.bracketedPaste, true)
  screen.write('\x1b[?25l')
  assert.equal(screen.cursorVisible, false)
  screen.write('\x1b[?1l\x1b[?2004l')
  assert.equal(screen.applicationCursor, false)
})

check('vt: OSC titles are swallowed, not printed', () => {
  const screen = new VtScreen(20, 3)
  screen.write('\x1b]0;my title\x07hi')
  assert.equal(lineText(screen, 0), 'hi')
  assert.equal(screen.title, 'my title')
})

check('vt: key encoding matches a shell', () => {
  assert.equal(encodeKey({ key: 'a' }, {}), 'a')
  assert.equal(encodeKey({ key: 'Enter' }, {}), '\r')
  assert.equal(encodeKey({ key: 'Backspace' }, {}), '\x7f')
  assert.equal(encodeKey({ key: 'Escape' }, {}), '\x1b')
  assert.equal(encodeKey({ key: 'Tab' }, {}), '\t')
  assert.equal(encodeKey({ key: 'Tab', shiftKey: true }, {}), '\x1b[Z')
  assert.equal(encodeKey({ key: 'ArrowUp' }, {}), '\x1b[A')
  assert.equal(encodeKey({ key: 'ArrowUp' }, { applicationCursor: true }), '\x1bOA')
  assert.equal(encodeKey({ key: 'c', ctrlKey: true }, {}), '\x03')
  assert.equal(encodeKey({ key: 'd', ctrlKey: true }, {}), '\x04')
  assert.equal(encodeKey({ key: '[', ctrlKey: true }, {}), '\x1b')
  assert.equal(encodeKey({ key: 'x', altKey: true }, {}), '\x1bx')
  assert.equal(encodeKey({ key: 'F5' }, {}), '\x1b[15~')
  assert.equal(encodeKey({ key: 'Shift' }, {}), null)
  assert.equal(encodeKey({ key: 'v', ctrlKey: true }, {}), '\x16', 'Ctrl+V stays a control byte')
})

// ---------------------------------------------------- terminal tab rendering
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null,
  { sessionId: 't1', cols: 80, rows: 24, serverId: 's1' }, false, null, {}, null, {}, null, null, null, true])
const terminalTree = invoke({ type: main.component, props: {} })
const terminalText = textOf(terminalTree)
assert.match(terminalText, /关闭终端/)
assert.match(terminalText, /终端/)
const terminalCanvas = findElement(terminalTree, (element) => element.type === 'canvas')
assert.ok(terminalCanvas, 'the terminal renders a canvas surface')
const terminalInput = findElement(terminalTree, (element) => element.type === 'textarea')
assert.ok(terminalInput, 'the terminal renders its key-capture textarea')
for (const handler of ['onKeyDown', 'onInput', 'onPaste', 'onCompositionEnd']) {
  assert.equal(typeof terminalInput.props[handler], 'function', `the textarea wires ${handler}`)
}

// ------------------------------------------- open a terminal, then type into it
// This drives the real client path: the open request, the keystroke encoding,
// and the upstream POST that writes bytes into the shell's stdin.
const calls = []
resetRefs()
globalThis.fetch = async (url, init) => {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
  calls.push({ url: String(url), body })
  const value = String(url).includes('terminal/open')
    ? { id: 't1', cols: 90, rows: 24, serverId: 's1' }
    : { accepted: 1 }
  return { ok: true, json: async () => ({ ok: true, value }) }
}

resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null, null, false, null, {}, null, {}, null, null, null, true])
const openTree = invoke({ type: main.component, props: {} })
const openButton = findElement(openTree, (element) => element.type === 'button' && compact(element) === '打开终端')
assert.ok(openButton, 'the empty terminal offers an open button')
openButton.props.onClick()
await new Promise((resolve) => setTimeout(resolve, 50))
const openCall = calls.find((call) => call.url.endsWith('terminal/open'))
assert.ok(openCall, `opening a terminal posts to terminal/open (calls: ${calls.map((call) => call.url).join(', ')})`)
assert.equal(openCall.body.serverId, 's1')
assert.equal(typeof openCall.body.cols, 'number')
assert.equal(typeof openCall.body.rows, 'number')

// The component re-renders with the session; the same keystroke handlers run.
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null,
  { sessionId: 't1', cols: 90, rows: 24, serverId: 's1' }, false, null, {}, null, {}, null, null, null, true])
const typedTree = invoke({ type: main.component, props: {} })
const typedInput = findElement(typedTree, (element) => element.type === 'textarea')
assert.ok(typedInput, 'the terminal renders its key capture element after opening')
const key = (patch) => ({
  key: 'a', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false,
  isComposing: false, preventDefault() { this.defaultPrevented = true }, ...patch,
})
for (const event of [key({}), key({ key: 'Enter' }), key({ key: 'ArrowUp' }), key({ key: 'c', ctrlKey: true })]) {
  typedInput.props.onKeyDown(event)
  assert.equal(event.defaultPrevented, true, `the terminal consumes ${event.key}`)
}
await new Promise((resolve) => setTimeout(resolve, 50))

const inputs = calls
  .filter((call) => call.url.endsWith('terminal/input'))
  .map((call) => call.body)
assert.equal(inputs.length, 4, `every keystroke became one upstream write (${inputs.length})`)

// IME composition: the capture element must keep its buffer while composing,
// otherwise the composed text never reaches `compositionend` and Chinese input
// silently produces nothing.
resetRefs()
const imeCalls = []
globalThis.fetch = async (url, init) => {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
  imeCalls.push({ url: String(url), body })
  const value = String(url).endsWith('terminal/open')
    ? { id: 't1', cols: 90, rows: 24, serverId: 's1' }
    : { accepted: 1 }
  return { ok: true, json: async () => ({ ok: true, value }) }
}
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null, null, false, null, {}, null, {}, null, null, null, true])
const imeOpenTree = invoke({ type: main.component, props: {} })
findElement(imeOpenTree, (element) => element.type === 'button' && compact(element) === '打开终端').props.onClick()
await new Promise((resolve) => setTimeout(resolve, 50))
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null,
  { sessionId: 't1', cols: 90, rows: 24, serverId: 's1' }, false, null, {}, null, {}, null, null, null, true])
const imeInput = findElement(invoke({ type: main.component, props: {} }), (element) => element.type === 'textarea')
// The key that opens a composition (keyCode 229) must not reach the shell.
imeInput.props.onKeyDown({
  key: 'n', keyCode: 229, isComposing: false, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false,
  preventDefault() {},
})
const composingTarget = { value: '中文' }
imeInput.props.onInput({ isComposing: true, target: composingTarget })
assert.equal(composingTarget.value, '中文', 'the composition buffer survives an input event')
imeInput.props.onCompositionEnd({ target: { value: '中文' }, data: '中文' })
const typedTarget = { value: 'a' }
imeInput.props.onInput({ isComposing: false, target: typedTarget })
assert.equal(typedTarget.value, '', 'a plain input is consumed')
await new Promise((resolve) => setTimeout(resolve, 50))
const imeWrites = imeCalls.filter((call) => call.url.endsWith('terminal/input')).map((call) => call.body.data)
assert.deepEqual(imeWrites, ['中文', 'a'], 'composed and typed text each reach the shell once')

// A refused write is reported inside the terminal card, where the typist looks.
resetHooks([0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null,
  { sessionId: 't1', cols: 90, rows: 24, serverId: 's1' }, false, { message: '终端写入失败', detail: 'terminal-unknown' },
  {}, null, {}, null, null, null, true])
const terminalErrorText = textOf(invoke({ type: main.component, props: {} }))
assert.ok(terminalErrorText.includes('终端写入失败'), 'a refused keystroke is reported inside the terminal card')
assert.deepEqual(inputs.map((entry) => entry.data), ['a', '\r', '\x1b[A', '\x03'], 'keys encode to shell bytes')
assert.ok(inputs.every((entry) => entry.sessionId === 't1'), 'every write names the session')

// The page scroll container is a flex column; a card that may shrink below its
// content clips silently (and the page then never scrolls).
assert.ok(
  source.includes('.dsm-body > * { flex-shrink: 0; }'),
  'the scroll container must not let cards shrink below their content',
)

// ------------------------------------------------------- inspection dashboard
const sampleReport = {
  serverId: 's1',
  startedAt: 1_767_000_000_000,
  finishedAt: 1_767_000_001_200,
  durationMs: 1200,
  status: 'critical',
  counts: { ok: 6, info: 4, warn: 3, critical: 1 },
  categories: [
    { id: 'system', status: 'warn', total: 2, problems: 1, passed: 1, counts: { ok: 0, info: 1, warn: 1, critical: 0 } },
    { id: 'application', status: 'warn', total: 1, problems: 1, passed: 0, counts: { ok: 0, info: 0, warn: 1, critical: 0 } },
    { id: 'storage', status: 'critical', total: 1, problems: 1, passed: 0, counts: { ok: 0, info: 0, warn: 0, critical: 1 } },
    { id: 'network', status: 'ok', total: 1, problems: 0, passed: 1, counts: { ok: 0, info: 1, warn: 0, critical: 0 } },
  ],
  checks: [
    { code: 'system.systemd', category: 'system', severity: 'warn', params: { state: 'degraded' }, detail: 'degraded' },
    { code: 'app.memory-high', category: 'application', severity: 'warn', params: { name: 'api', percent: 35, used: '1.2 GiB' } },
    { code: 'storage.usage', category: 'storage', severity: 'critical', params: { mount: '/data', percent: 96, used: '976.6 MiB', total: '1.0 GiB' } },
    { code: 'network.listen', category: 'network', severity: 'info', params: { count: 12 } },
    { code: 'storage.healthy', category: 'storage', severity: 'ok', params: { count: 2 } },
  ],
  apps: [
    {
      id: 'systemd:nginx.service',
      name: 'nginx',
      source: 'systemd',
      state: 'running',
      status: 'running',
      description: 'A high performance web server',
      version: '1.24.0-2ubuntu7',
      packageName: 'nginx',
      memoryBytes: 104_857_600,
      memoryPercent: 3.2,
      cpuPercent: 1.5,
      maintenance: {
        unit: 'nginx.service',
        unitPath: '/lib/systemd/system/nginx.service',
        since: 'Mon 2026-12-08 20:55:00 CST',
        exec: '/usr/sbin/nginx -g daemon on;',
        reload: '/usr/sbin/nginx -s reload',
        stop: '/usr/sbin/nginx -s stop',
        cron: ['0 4 * * * /usr/sbin/nginx -s reload'],
      },
      availableActions: ['stop', 'restart', 'reload', 'upgrade'],
      kind: 'user',
      kindReason: 'installed-package',
    },
    {
      id: 'docker:web',
      name: 'web',
      source: 'docker',
      state: 'running',
      status: 'Up 3 days (healthy)',
      description: 'nginx:1.27',
      version: '1.27',
      memoryBytes: 52_428_800,
      memoryPercent: 1.6,
      cpuPercent: 0.4,
      maintenance: {
        composeFile: '/srv/web/docker-compose.yml',
        composeDir: '/srv/web',
        command: 'docker-entrypoint.sh nginx',
        status: 'Up 3 days (healthy)',
        cron: [],
      },
      availableActions: ['stop', 'restart', 'upgrade'],
      kind: 'user',
      kindReason: 'container',
      ports: ['0.0.0.0:8080->80/tcp'],
    },
    {
      id: 'systemd:ssh.service',
      name: 'ssh',
      source: 'systemd',
      state: 'running',
      status: 'running',
      description: 'OpenBSD Secure Shell server',
      version: null,
      packageName: null,
      memoryBytes: null,
      memoryPercent: null,
      cpuPercent: null,
      kind: 'system',
      kindReason: 'core-unit',
      maintenance: { unit: 'ssh.service', unitPath: '/lib/systemd/system/ssh.service' },
      availableActions: ['stop', 'restart'],
    },
  ],
  ports: [
    { port: 22, exposed: true, bind: '0.0.0.0' },
    { port: 443, exposed: true, bind: '0.0.0.0' },
    { port: 8000, exposed: false, bind: '127.0.0.1' },
  ],
  firewall: {
    state: 'active',
    engines: ['ufw'],
    privileged: true,
    rules: ['Status: active', '22/tcp ALLOW Anywhere'],
    files: ['/etc/ufw/ufw.conf'],
  },
  appsSummary: { total: 3, system: 1, user: 2 },
  facts: { hostname: 'web-01', os: 'Ubuntu 24.04.1 LTS', kernel: 'Linux 6.8.0', cpuCount: 8, uptimeSeconds: 184_560, loadAverage: [0.42, 0.31, 0.25] },
}
const sampleAnalysis = { status: 'done', text: '总体结论：磁盘与 systemd 需要关注。\n- 清理 /data', model: 'deepseek-flash' }
const opsChatEmpty = { loaded: true, status: 'idle', messages: [], pending: null, draft: '', error: null }
const dashboardHooks = (viewPatch, appAction = null, chatState = {}, analysis = sampleAnalysis, opsChat = false, auditState = false, appOpsChat = opsChatEmpty, appAuditState = false) => {
  const selectedAppId = typeof viewPatch?.openApp === 'string' ? viewPatch.openApp : null
  const view = { ...(viewPatch ?? {}) }
  delete view.openApp
  return [0, [sampleServer], { ssh: true, passwordSupport: true }, true, null, null, null, false, 's1', null, null, null, false, null,
    { s1: sampleReport }, null, { s1: analysis }, null, appAction, selectedAppId, false, false, view, chatState, opsChat, auditState, appOpsChat, appAuditState]
}
const view = (patch) => ({ showAll: false, openApp: null, showRules: false, showApps: false, ...patch })

resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, { loaded: true, status: 'idle', messages: [], pending: null, draft: '' }, { loaded: true, refreshing: false, error: null, category: 'all', entries: [{ id: 'a1', time: '2026-12-15T13:00:00.000Z', source: 'subagent', kind: 'exec', command: 'hostname', outcome: 'ran', exitCode: 0, category: 'system' }] }))
const dashboardTree = invoke({ type: main.component, props: {} })
const dashboardText = textOf(dashboardTree)
for (const expected of ['巡检看板', '存在异常', '通过 6 · 提示 4 · 警告 3 · 异常 1', '系统', '存储', '网络', '应用', '1 项待处理', '警告', '异常']) {
  assert.ok(dashboardText.includes(expected), `dashboard shows ${expected}`)
}
assert.ok(dashboardText.includes('/data 使用率 96%'), 'the critical finding carries its mount and percentage')
assert.ok(dashboardText.includes('systemd 状态：degraded'), 'the warning finding is localized with its params')
assert.ok(dashboardText.includes('显示全部 5 项检查'), 'the dashboard offers the full check list')
assert.ok(!dashboardText.includes('监听端口 12 个'), 'info findings stay out of the problem list')
assert.ok(!dashboardText.includes('2 个挂载点使用率正常'), 'passing checks stay out of the problem list')

// Operations chat section (replaces the one-shot AI analysis)
assert.ok(dashboardText.includes('AI 运维对话'), 'the dashboard shows the operations chat')
assert.ok(dashboardText.includes('例如：'), 'the empty chat suggests example prompts')
assert.ok(dashboardText.includes('最近 40 条对话'), 'the chat states its retention')
assert.ok(!dashboardText.includes('重新分析') && !dashboardText.includes('AI 智能分析'), 'the one-shot analysis section is gone')
assert.ok(findElement(dashboardTree, (element) => String(element.props?.className ?? '').includes('dsm-ops-chat')), 'the chat block renders')
// The audit trail card lists recorded changes with their source and outcome.
assert.ok(dashboardText.includes('操作留痕'), 'the dashboard shows the audit trail card')
assert.ok(dashboardText.includes('子代理') && dashboardText.includes('hostname') && dashboardText.includes('已执行'), 'an audit entry shows its source, command, and outcome')
assert.ok(dashboardText.includes('退出码 0'), 'an audit entry shows its exit code')
// Audit records are grouped by application, firewall, and system, with filters.
assert.ok(findElement(dashboardTree, (element) => String(element.props?.className ?? '').includes('dsm-audit-filter')), 'the audit card offers category filters')
assert.ok(findElement(dashboardTree, (element) => String(element.props?.className ?? '').includes('dsm-audit-category') && textOf(element) === '系统'), 'an audit entry shows its category chip')
resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, false, {
  loaded: true, refreshing: false, error: null, category: 'firewall',
  entries: [
    { id: 'c1', time: '2026-12-15T13:00:00.000Z', source: 'server-chat', kind: 'exec', command: 'ufw status verbose', outcome: 'ran', exitCode: 0, category: 'firewall' },
    { id: 'c2', time: '2026-12-15T13:01:00.000Z', source: 'subagent', kind: 'exec', command: 'hostname', outcome: 'ran', exitCode: 0, category: 'system' },
    { id: 'c3', time: '2026-12-15T13:02:00.000Z', source: 'app-chat', kind: 'app_action', appName: 'nginx', appId: 'systemd:nginx.service', action: 'restart', command: "sudo -n systemctl restart 'nginx.service'", outcome: 'ran', exitCode: 0, category: 'application' },
  ],
}))
const auditFilterText = textOf(invoke({ type: main.component, props: {} }))
assert.ok(auditFilterText.includes('ufw status verbose'), 'the firewall filter shows firewall commands')
assert.ok(!auditFilterText.includes('$ hostname'), 'the firewall filter hides system commands')
assert.ok(!auditFilterText.includes("systemctl restart 'nginx.service'"), 'the firewall filter hides application commands')
// Application records belong in each application panel, not in the dashboard audit card.
resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, false, {
  loaded: true, refreshing: false, error: null, category: 'all',
  entries: [
    { id: 'c1', time: '2026-12-15T13:00:00.000Z', source: 'server-chat', kind: 'exec', command: 'ufw status verbose', outcome: 'ran', exitCode: 0, category: 'firewall' },
    { id: 'c2', time: '2026-12-15T13:01:00.000Z', source: 'subagent', kind: 'exec', command: 'hostname', outcome: 'ran', exitCode: 0, category: 'system' },
    { id: 'c3', time: '2026-12-15T13:02:00.000Z', source: 'app-chat', kind: 'app_action', appName: 'nginx', appId: 'systemd:nginx.service', action: 'restart', command: "sudo -n systemctl restart 'nginx.service'", outcome: 'ran', exitCode: 0, category: 'application' },
  ],
}))
const dashboardAuditTree = invoke({ type: main.component, props: {} })
const dashboardAuditText = textOf(dashboardAuditTree)
assert.ok(dashboardAuditText.includes('ufw status verbose') && dashboardAuditText.includes('$ hostname'), 'the dashboard audit card lists server-level records')
assert.ok(!dashboardAuditText.includes("systemctl restart 'nginx.service'") && !dashboardAuditText.includes('应用 · nginx'), 'application records are not shown in the dashboard audit card')
assert.equal(findElement(dashboardAuditTree, (element) => element.type === 'button' && textOf(element) === 'nginx'), undefined, 'the dashboard audit card has no per-application filter')

// The inventory is split into user applications and system services
assert.ok(dashboardText.includes('用户应用'), 'the inventory has a user-application group')
assert.ok(dashboardText.includes('系统自带'), 'the inventory has a system-service group')
assert.ok(dashboardText.includes('用户 2 · 组件 0 · 系统 1'), 'the header summarizes every group')
assert.ok(dashboardText.includes('共 2 个') && dashboardText.includes('共 1 个'), 'each group shows its own count')
assert.ok(!dashboardText.includes('/lib/systemd/system/ssh.service'), 'system rows stay collapsed until opened')

// Application inventory and its maintenance surface
assert.ok(dashboardText.includes('共 2 个'), 'the app list counts discovered applications')
assert.ok(dashboardText.includes('nginx'), 'a service application is listed')
assert.ok(dashboardText.includes('web'), 'a container application is listed')
assert.ok(dashboardText.includes('服务') && dashboardText.includes('容器'), 'application sources are labelled')
assert.ok(dashboardText.includes('内存 3.2% · 100 MiB'), 'application memory is rendered as a share and a size')
assert.ok(dashboardText.includes('CPU 1.5%'), 'application CPU is rendered')
assert.ok(!dashboardText.includes('/lib/systemd/system/nginx.service'), 'maintenance commands stay collapsed until a row is opened')

// The AI analysis is manual now: a fresh inspection only offers the start button.
resetHooks(dashboardHooks(view({}), null, {}, null))
const manualTree = invoke({ type: main.component, props: {} })
assert.ok(findElement(manualTree, (element) => String(element.props?.className ?? '') === 'dsm-workbench-list'), 'the inventory is its own workbench column')
resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' })))
const openedApp = textOf(invoke({ type: main.component, props: {} }))
assert.ok(openedApp.includes('/lib/systemd/system/nginx.service'), 'opening an application shows its unit file')
assert.ok(openedApp.includes('/usr/sbin/nginx -s reload'), 'opening an application shows its reload command')
assert.ok(openedApp.includes('0 4 * * * /usr/sbin/nginx -s reload'), 'opening an application shows its scheduled maintenance')

// Application about block and actions
assert.ok(dashboardText.includes('简介') === false, 'the about block stays collapsed')
resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' })))
const openedActions = invoke({ type: main.component, props: {} })
assert.ok(findElement(openedActions, (element) => String(element.props?.className ?? '') === 'dsm-workbench-app'), 'the application panel has its own column')
assert.ok(findElement(openedActions, (element) => String(element.props?.className ?? '') === 'dsm-workbench-list'), 'the inventory keeps its own column beside it')
const openedActionsText = textOf(openedActions)
for (const expected of ['简介', 'A high performance web server', 'v1.24.0-2ubuntu7', '自 Mon 2026-12-08 20:55:00 CST', '停止', '重启', '重载', '升级']) {
  assert.ok(openedActionsText.includes(expected), `the opened application shows ${expected}`)
}

resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service', confirmAction: 'systemd:nginx.service:stop' })))
const confirmText = textOf(invoke({ type: main.component, props: {} }))
assert.ok(confirmText.includes('确认停止'), 'a stop action asks for confirmation first')

// Per-application AI chat: the same operations chat, scoped to this application.
assert.ok(openedActionsText.includes('AI 应用对话'), 'the opened application shows its scoped chat section')
assert.ok(openedActionsText.includes('仅限 nginx'), 'the chat states that it is scoped to this application')
assert.ok(openedActionsText.includes('例如：「nginx 为什么慢？」'), 'an empty conversation suggests prompts for this application')
assert.ok(openedActionsText.includes('最近 40 条记录保存在内存中'), 'the chat states its retention')
assert.ok(openedActionsText.includes('这里不能执行 shell 命令或操作其他应用'), 'the scoped chat explains what it cannot do')
assert.ok(findElement(openedActions, (element) => element.props?.title === '由普通软件包安装。'), 'the opened application explains why it is a user application')
assert.ok(openedActionsText.includes('归类为系统'), 'a user application offers reclassification to system')
assert.ok(openedActionsText.includes('包 nginx'), 'the owning package is shown in the about block')

resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, {
  loaded: true,
  status: 'idle',
  draft: '',
  error: null,
  messages: [
    { role: 'user', text: '怎么升级 nginx？' },
    { role: 'assistant', text: '先备份配置，再执行升级。' },
  ],
  pending: null,
}))
const chatText = textOf(invoke({ type: main.component, props: {} }))
for (const expected of ['怎么升级 nginx？', '先备份配置，再执行升级。', '你', 'AI', '清空']) {
  assert.ok(chatText.includes(expected), `the stored conversation shows ${expected}`)
}

resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, {
  loaded: true, status: 'streaming', streamText: '正在分析日志', draft: '看看', messages: [], pending: null, error: null,
}))
const streamingChat = textOf(invoke({ type: main.component, props: {} }))
assert.ok(streamingChat.includes('正在分析日志') && streamingChat.includes('▌'), 'a streaming answer shows its progress')

resetHooks(dashboardHooks(view({ openApp: 'docker:web' }), null, {}, sampleAnalysis, false, false, {
  loaded: true, status: 'idle', draft: '', error: null, pending: null,
  messages: [{ role: 'user', text: 'web 专属问题' }],
}))
const otherAppChat = textOf(invoke({ type: main.component, props: {} }))
assert.ok(otherAppChat.includes('web 专属问题'), 'the open application shows its own conversation')
assert.ok(otherAppChat.includes('仅限 web'), 'the other application renders its own scoped chat')
assert.ok(!otherAppChat.includes('仅限 nginx'), 'one application never renders another application chat')



resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), {
  serverId: 's1',
  appId: 'systemd:nginx.service',
  action: 'restart',
  phase: 'done',
  result: { command: 'sudo -n systemctl restart nginx.service', exitCode: 0, stdout: '', stderr: '', durationMs: 1200 },
}))
const resultText = textOf(invoke({ type: main.component, props: {} }))
for (const expected of ['执行结果', '退出码 0', 'sudo -n systemctl restart nginx.service', '需要更新看板请再次巡检']) {
  assert.ok(resultText.includes(expected), `the action result shows ${expected}`)
}

// Sending a chat message drives the isolated conversation route: a panel-side
// scope bug once turned this into a generic "host internal error" banner.
const chatCalls = []
resetRefs()
globalThis.fetch = async (url, init) => {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
  chatCalls.push({ url: String(url), body, contentType: init?.headers?.['content-type'] })
  const target = String(url)
  if (target.endsWith('app/chat/history')) {
    return { ok: true, json: async () => ({ ok: true, value: { serverId: 's1', appId: 'systemd:nginx.service', messages: [] } }) }
  }
  if (target.endsWith('server/chat/action')) {
    const frames = [
      { type: 'result', entry: { role: 'tool', text: 'Command: x', id: 't1', result: { kind: 'app_action', ok: true, app: 'nginx', action: 'restart', command: 'sudo -n systemctl restart nginx.service', exitCode: 0, durationMs: 5, stdout: 'done', stderr: '', truncated: false } } },
      { type: 'done', text: '已重启。', model: 'm' },
    ]
    const payload = frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('')
    return new Response(payload, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
  }
  if (target.endsWith('app/chat/action')) {
    const frames = [
      { type: 'result', entry: { role: 'tool', text: 'Command: x', id: 't1', result: { kind: 'app_action', ok: true, app: 'nginx', action: 'restart', command: "sudo -n systemctl restart 'nginx.service'", exitCode: 0, durationMs: 5, stdout: 'done', stderr: '', truncated: false, inspection: { refreshed: true, apps: 42 } } } },
      { type: 'done', text: '已重启。', model: 'm' },
    ]
    const payload = frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('')
    return new Response(payload, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
  }
  if (target.endsWith('app/chat')) {
    const frames = [
      { type: 'display', text: '先备份配置，' },
      { type: 'display', text: '先备份配置，再升级。' },
      { type: 'done', text: '先备份配置，再升级。', model: 'deepseek-account/deepseek-flash' },
    ]
    const payload = frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('')
    return new Response(payload, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
  }
  return { ok: true, json: async () => ({ ok: true, value: {} }) }
}

resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, {
  loaded: true, status: 'idle', draft: '怎么升级 nginx？', messages: [], error: null, pending: null,
}))
const composeTree = invoke({ type: main.component, props: {} })
const appChatNode = findElement(composeTree, (element) => String(element.props?.className ?? '').includes('dsm-ops-chat-app'))
const composer = findElement(appChatNode, (element) => element.type === 'textarea' && String(element.props?.className ?? '').includes('dsm-app-chat-input'))
assert.ok(composer, 'the chat composer renders for the open application')
composer.props.onKeyDown({ key: 'Enter', shiftKey: false, preventDefault() {} })
await new Promise((resolve) => setTimeout(resolve, 200))
const chatPost = chatCalls.find((call) => call.url.endsWith('/app/chat'))
assert.ok(chatPost, `sending a message posts to app/chat (calls: ${chatCalls.map((call) => call.url).join(', ')})`)
assert.equal(chatPost.body.serverId, 's1')
assert.equal(chatPost.body.appId, 'systemd:nginx.service')
assert.equal(chatPost.body.message, '怎么升级 nginx？')
assert.equal(typeof chatPost.body.locale, 'string')
assert.ok(!chatCalls.some((call) => call.url.includes('undefined')), 'no request went to an undefined route')
// The scoped application chat shows a confirmation card and decides through app/chat/action.
chatCalls.length = 0
resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, {
  loaded: true, status: 'idle', draft: '', error: null, messages: [{ role: 'user', text: '重启 nginx' }],
  pending: { id: 'pa1', kind: 'app_action', app: 'nginx', action: 'restart', command: "sudo -n systemctl restart 'nginx.service'", reason: '配置变了', expiresAt: Date.now() + 60000 },
}))
const appProposalTree = invoke({ type: main.component, props: {} })
const appProposalText = textOf(appProposalTree)
assert.ok(appProposalText.includes('执行前确认') && appProposalText.includes('仅限 nginx'), 'the scoped chat shows its confirmation card')
const appAllow = findElement(appProposalTree, (element) => element.type === 'button' && textOf(element) === '允许执行')
assert.ok(appAllow, 'the scoped proposal offers an allow button')
appAllow.props.onClick()
await new Promise((resolve) => setTimeout(resolve, 200))
const appDecide = chatCalls.find((call) => call.url.endsWith('/app/chat/action'))
assert.ok(appDecide, `allowing posts to app/chat/action (calls: ${chatCalls.map((call) => call.url).join(', ')})`)
assert.equal(appDecide.body.appId, 'systemd:nginx.service')
assert.equal(appDecide.body.proposalId, 'pa1')
assert.equal(appDecide.body.decision, 'allow')
// The application panel shows the audit trail filtered to that application.
resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, opsChatEmpty, {
  loaded: true, refreshing: false, error: null,
  entries: [{ id: 'a2', time: '2026-12-15T13:52:00.000Z', source: 'app-chat', kind: 'app_action', appId: 'systemd:nginx.service', appName: 'nginx', action: 'restart', command: "sudo -n systemctl restart 'nginx.service'", outcome: 'ran', exitCode: 0, authorization: { mode: 'confirmation-card', proposalId: 'p9' } }],
}))
const appAuditTree = invoke({ type: main.component, props: {} })
const appAuditText = textOf(appAuditTree)
assert.ok(appAuditText.includes('操作留痕'), 'the application panel shows its own audit trail card')
assert.ok(appAuditText.includes('AI 与面板对此应用所做的修改都会记录在这里'), 'the application audit card explains its scope')
assert.ok(appAuditText.includes("systemctl restart 'nginx.service'"), 'the application audit card shows the executed command')
assert.ok(appAuditText.includes('应用对话') && appAuditText.includes('已执行'), 'the application audit card shows source and outcome')
assert.ok(appAuditText.includes('应用 · nginx'), 'the application audit card names the exact application')
assert.ok(!appAuditText.includes('暂无此应用的修改记录'), 'an absent app trail is not claimed when records exist')
// A scoped configuration lookup becomes a confirmation card with the built command.
resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, {
  loaded: true, status: 'idle', draft: '', error: null, messages: [],
  pending: { id: 'pl1', kind: 'app_lookup', app: 'nginx', target: 'env', command: "systemctl show 'nginx.service' -p Environment -p EnvironmentFiles", reason: '查找密码', expiresAt: Date.now() + 60000 },
}, false))
const lookupTree = invoke({ type: main.component, props: {} })
const lookupText = textOf(lookupTree)
assert.ok(lookupText.includes('查看 nginx 的配置'), 'the lookup proposal card names the lookup')
assert.ok(lookupText.includes("systemctl show 'nginx.service' -p Environment -p EnvironmentFiles"), 'the lookup proposal shows the panel-built command')
assert.ok(lookupText.includes('查找密码'), 'the lookup proposal shows the reason')
// The operations chat renders a confirmation card and posts the decision.
chatCalls.length = 0
resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, {
  loaded: true,
  status: 'idle',
  draft: '',
  error: null,
  messages: [{ role: 'user', text: '重启 nginx' }, { role: 'assistant', text: '需要重启 nginx。' }],
  pending: { id: 'p1', kind: 'app_action', app: 'nginx', action: 'restart', command: "sudo -n systemctl restart 'nginx.service'", reason: '配置变了', expiresAt: Date.now() + 60000 },
}))
const opsTree = invoke({ type: main.component, props: {} })
const opsText = textOf(opsTree)
for (const expected of ['执行前确认', '允许执行', '拒绝', '配置变了', "systemctl restart 'nginx.service'"]) {
  assert.ok(opsText.includes(expected), `the proposal card shows ${expected}`)
}
const allow = findElement(opsTree, (element) => element.type === 'button' && textOf(element) === '允许执行')
assert.ok(allow, 'the proposal card offers an allow button')
allow.props.onClick()
await new Promise((resolve) => setTimeout(resolve, 200))
const decidePost = chatCalls.find((call) => call.url.endsWith('/server/chat/action'))
assert.ok(decidePost, `allowing posts to server/chat/action (calls: ${chatCalls.map((call) => call.url).join(', ')})`)
assert.equal(decidePost.body.proposalId, 'p1')
assert.equal(decidePost.body.decision, 'allow')
// A result card notes the automatic inspection refresh after a change.
resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, {
  loaded: true,
  status: 'idle',
  draft: '',
  messages: [{ role: 'tool', text: 'Command: docker run ...', result: { kind: 'exec', ok: true, command: 'docker run ...', exitCode: 0, durationMs: 5, stdout: 'done', stderr: '', truncated: false, inspection: { refreshed: true, apps: 42 } } }],
  pending: null,
}))
const refreshedChatText = textOf(invoke({ type: main.component, props: {} }))
assert.ok(refreshedChatText.includes('已刷新巡检：共 42 个应用'), 'the result card notes the automatic inspection refresh')

// Model answers are Markdown: the panel must render structure, never markup.
const markdownText = [
  '## 结论',
  '',
  '- **磁盘** 需要清理：`/data`',
  '',
  '```bash',
  'rm -rf /tmp/x',
  '```',
  '',
  '| 项 | 值 |',
  '| --- | --- |',
  '| 磁盘 | 96% |',
].join('\n')
resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, { loaded: true, status: 'idle', messages: [{ role: 'assistant', text: markdownText }], pending: null, draft: '' }))
const mdTree = invoke({ type: main.component, props: {} })
assert.ok(findElement(mdTree, (element) => element.type === 'strong' && textOf(element) === '磁盘'), 'bold text renders')
assert.ok(findElement(mdTree, (element) => element.type === 'code' && textOf(element) === '/data'), 'inline code renders')
assert.ok(findElement(mdTree, (element) => element.type === 'pre' && textOf(element).includes('rm -rf /tmp/x')), 'fenced code renders as a block')
assert.ok(findElement(mdTree, (element) => element.type === 'table'), 'tables render')
assert.equal(findElement(mdTree, (element) => element.type === 'li') !== undefined, true, 'list items render')
assert.ok(!textOf(mdTree).includes('**'), 'bold markers do not leak into the text')
assert.ok(!textOf(mdTree).includes('##'), 'heading markers do not leak into the text')

// A conversation answer renders the same way.
resetHooks(dashboardHooks(view({ openApp: 'systemd:nginx.service' }), null, {}, sampleAnalysis, false, false, {
  loaded: true, status: 'idle', draft: '', error: null, pending: null,
  messages: [{ role: 'assistant', text: '先 **备份**，再执行 `systemctl restart nginx`。' }],
}))
const chatMarkdownTree = invoke({ type: main.component, props: {} })
const chatMarkdown = textOf(chatMarkdownTree)
assert.ok(chatMarkdown.includes('备份'), 'a chat answer renders bold text')
assert.ok(!chatMarkdown.includes('**'), 'a chat answer does not leak bold markers')
assert.ok(findElement(chatMarkdownTree, (element) => element.type === 'code' && textOf(element) === 'systemctl restart nginx'), 'a chat answer renders inline code')

// Raw HTML in model output stays text, and unsafe links stay unlinked.
resetHooks(dashboardHooks(view({}), null, {}, sampleAnalysis, {
  loaded: true,
  status: 'idle',
  messages: [{ role: 'assistant', text: '<img src="x" onerror="alert(1)"> [点我](javascript:alert(1))' }],
  pending: null,
  draft: '',
}))
const evilTree = invoke({ type: main.component, props: {} })
assert.equal(findElement(evilTree, (element) => element.type === 'img'), undefined, 'model HTML never becomes an element')
assert.equal(findElement(evilTree, (element) => element.type === 'a'), undefined, 'an unsafe link is not rendered as an anchor')
assert.ok(textOf(evilTree).includes('<img src="x" onerror="alert(1)">'), 'raw HTML stays visible text')
// Firewall and port surface
assert.ok(dashboardText.includes('防火墙与端口'), 'the dashboard shows the firewall section')
assert.ok(dashboardText.includes('已启用'), 'the firewall state is rendered')
assert.ok(dashboardText.includes('ufw'), 'the firewall engine is named')
assert.ok(dashboardText.includes('对外端口') && dashboardText.includes('443'), 'public ports are grouped')
assert.ok(dashboardText.includes('仅本机') && dashboardText.includes('8000'), 'local-only ports are grouped')
assert.ok(!dashboardText.includes('22/tcp ALLOW Anywhere'), 'firewall rules stay collapsed by default')

resetHooks(dashboardHooks(view({ showRules: true })))
const openedRules = textOf(invoke({ type: main.component, props: {} }))
assert.ok(openedRules.includes('22/tcp ALLOW Anywhere'), 'opening the rule list renders the rules')

resetHooks(dashboardHooks(view({ showAll: true })))
const expandedDashboard = textOf(invoke({ type: main.component, props: {} }))
assert.ok(expandedDashboard.includes('监听端口 12 个'), 'opening the list shows informational checks')
assert.ok(expandedDashboard.includes('2 个挂载点使用率正常'), 'opening the list shows passing checks')
assert.ok(expandedDashboard.includes('只看问题'), 'the expanded list can collapse again')
console.log(`rendered dashboard (zh): ${compact(findElement(dashboardTree, (element) => String(element.props?.className ?? '').includes('dsm-inspection')))}`)


console.log(results.join('\n'))
const failed = results.filter((line) => line.startsWith('FAIL'))
if (failed.length > 0) {
  console.error(`\n${failed.length} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('client smoke checks passed')
}
console.log(`sidebar id=${sidebar.options.id} label(zh)=${'(服务器管理)'} main key=${main.options.key}`)
