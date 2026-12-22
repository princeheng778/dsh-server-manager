/**
 * Smoke test for the terminal session registry: no SSH involved, the hub is
 * driven through an injected spawn function and a fake shell process.
 * Run with the DSH Electron runtime in Node mode:
 *   ELECTRON_RUN_AS_NODE=1 <DeepSeek Harness.exe> tests/terminal-smoke.mjs
 */
import assert from 'node:assert/strict'
import { TerminalHub, TERMINAL_LIMITS } from '../lib/terminal.js'

const results = []
function check(name, fn) {
  try {
    fn()
    results.push(`ok   ${name}`)
  } catch (error) {
    results.push(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** A stand-in for spawnRemoteShell: records writes and lets the test emit. */
function createSpawn() {
  const calls = []
  const spawn = async (request) => {
    const record = { request, writes: [], killed: 0, disposed: 0, transport: 'fake', emit: request.onData, finish: request.onExit }
    calls.push(record)
    return {
      transport: record.transport,
      write(data) {
        record.writes.push(data)
      },
      kill() {
        record.killed += 1
      },
      dispose() {
        record.disposed += 1
      },
    }
  }
  return { spawn, calls }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

async function run() {
  // ---------------------------------------------------------------- open/list
  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn })
    const opened = await hub.open({ serverId: 's1', cols: 120, rows: 40 })
    assert.equal(opened.cols, 120)
    assert.equal(opened.rows, 40)
    assert.equal(typeof opened.id, 'string')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].request.serverId, 's1')
    const listed = hub.list()
    assert.equal(listed.length, 1)
    assert.equal(listed[0].alive, true)
    hub.dispose()
    results.push('ok   open creates one session and reports its size')
  }

  // ------------------------------------------------------- replay at a cursor
  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn })
    const { id } = await hub.open({ serverId: 's1', cols: 80, rows: 24 })
    const first = []
    const detach = hub.subscribe(id, 0, (event) => first.push(event))
    calls[0].emit('hello ')
    calls[0].emit('world')
    assert.deepEqual(first, [
      { type: 'data', text: 'hello ' },
      { type: 'data', text: 'world' },
    ])

    // A reader that already has 6 characters replays only the rest.
    const late = []
    hub.subscribe(id, 6, (event) => late.push(event))
    assert.deepEqual(late, [{ type: 'data', text: 'world' }])

    // A fresh attach replays the whole buffer.
    const replay = []
    hub.subscribe(id, 0, (event) => replay.push(event))
    assert.deepEqual(replay, [
      { type: 'data', text: 'hello ' },
      { type: 'data', text: 'world' },
    ])

    detach()
    calls[0].emit('!')
    assert.equal(first.length, 2, 'a detached reader stops receiving')
    hub.dispose()
    results.push('ok   subscribe replays from a cursor and detaches')
  }

  // -------------------------------------------------------------------- input
  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn, limits: { maxInputChars: 8 } })
    const { id } = await hub.open({ serverId: 's1' })
    assert.deepEqual(hub.write(id, 'ls\n'), { accepted: 3 })
    assert.deepEqual(calls[0].writes, ['ls\n'])
    assert.throws(() => hub.write(id, 'x'.repeat(9)), (error) => error.code === 'terminal-input')
    assert.throws(() => hub.write('nope', 'x'), (error) => error.code === 'terminal-unknown')
    hub.dispose()
    results.push('ok   input is forwarded and bounded')
  }

  // ------------------------------------------------------ finish and close
  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn })
    const { id } = await hub.open({ serverId: 's1' })
    const events = []
    hub.subscribe(id, 0, (event) => events.push(event))
    calls[0].finish({ code: 0 })
    assert.deepEqual(events, [{ type: 'exit', code: 0 }])
    assert.equal(hub.list().length, 0, 'a finished session leaves the registry')
    assert.throws(() => hub.subscribe(id, 0, () => {}), (error) => error.code === 'terminal-unknown')
    hub.dispose()
    results.push('ok   process exit notifies readers exactly once')
  }

  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn })
    const { id } = await hub.open({ serverId: 's1' })
    const events = []
    hub.subscribe(id, 0, (event) => events.push(event))
    assert.deepEqual(hub.close(id), { closed: true })
    assert.equal(calls[0].disposed, 1, 'closing disposes the process')
    assert.deepEqual(events, [{ type: 'exit', code: -1 }])
    assert.deepEqual(hub.close(id), { closed: false })
    hub.dispose()
    results.push('ok   close disposes the process and is idempotent')
  }

  // ------------------------------------------------------------------- limits
  {
    const { spawn } = createSpawn()
    const hub = new TerminalHub({ spawn, limits: { maxSessions: 2 } })
    await hub.open({ serverId: 'a' })
    await hub.open({ serverId: 'b' })
    await assert.rejects(hub.open({ serverId: 'c' }), (error) => error.code === 'terminal-limit')
    hub.dispose()
    results.push('ok   the session count is capped')
  }

  {
    const { spawn } = createSpawn()
    const hub = new TerminalHub({ spawn, limits: { idleMs: 5 } })
    const { id } = await hub.open({ serverId: 's1' })
    await tick()
    assert.equal(hub.sweepIdle(Date.now() + 100), 1, 'an idle session is swept')
    assert.equal(hub.list().length, 0)
    assert.throws(() => hub.write(id, 'x'), (error) => error.code === 'terminal-unknown')
    hub.dispose()
    results.push('ok   idle sessions are swept')
  }

  // ---------------------------------------------------------- buffer trimming
  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn, limits: { maxBufferChars: 10 } })
    const { id } = await hub.open({ serverId: 's1' })
    calls[0].emit('0123456789')
    calls[0].emit('abcdefghij')
    const events = []
    hub.subscribe(id, 0, (event) => events.push(event))
    assert.deepEqual(events[0], { type: 'reset' }, 'a stale cursor is told to reset')
    assert.deepEqual(events.slice(1), [{ type: 'data', text: 'abcdefghij' }], 'only the retained window replays')
    hub.dispose()
    results.push('ok   the replay window is bounded and announces a reset')
  }

  // ------------------------------------------------------------------ dispose
  {
    const { spawn, calls } = createSpawn()
    const hub = new TerminalHub({ spawn })
    await hub.open({ serverId: 's1' })
    await hub.open({ serverId: 's2' })
    hub.dispose()
    assert.deepEqual(calls.map((call) => call.disposed), [1, 1], 'dispose stops every process')
    assert.equal(hub.list().length, 0)
    await assert.rejects(hub.open({ serverId: 's3' }), (error) => error.code === 'terminal-closed')
    results.push('ok   dispose stops every process and refuses new sessions')
  }

  assert.equal(TERMINAL_LIMITS.maxSessions > 0, true)
  console.log(results.join('\n'))
  const failed = results.filter((line) => line.startsWith('FAIL'))
  if (failed.length > 0) {
    console.error(`\n${failed.length} check(s) failed`)
    process.exitCode = 1
  } else {
    console.log(`\nall ${results.length} checks passed`)
  }
}

await run()
