import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { syncThread, watchThreads } from '../codex-library.mjs'

// A fixture process with synthetic history and no network or account access.
async function runFixture(mode) {
  const { createInterface } = await import('node:readline')
  const { appendFileSync } = await import('node:fs')
  const { dirname } = await import('node:path')
  const home = dirname(process.argv[1])
  const log = entry => appendFileSync(process.argv[1] + '.log', JSON.stringify(entry) + '\n')
  const send = entry => process.stdout.write(JSON.stringify(entry) + '\n')
  log({ argv: process.argv.slice(2) })
  const thread = {
    id: 'existing', name: '旧会话', cwd: home, updatedAt: 100,
    status: { type: mode === 'busy' ? 'active' : 'idle' },
    historyMode: mode === 'paged' ? 'paginated' : 'legacy',
  }
  const turn = (q, a) => ({
    status: 'completed', itemsView: 'full', items: [
      { type: 'userMessage', content: [{ type: 'text', text: q }] },
      { type: 'reasoning', content: ['PRIVATE'] },
      { type: 'commandExecution', aggregatedOutput: 'PRIVATE' },
      { type: 'agentMessage', phase: 'final_answer', text: a },
    ],
  })
  const turns = [turn('首问', '首答')]
  if (mode === 'inProgress') turns[0].status = 'inProgress'
  for await (const line of createInterface({ input: process.stdin })) {
    const p = JSON.parse(line)
    const { method, id, params } = p
    log(p)
    const respond = result => send({ id, result })
    if (method === 'initialize') respond({ codexHome: home })
    else if (method === 'initialized') continue
    else if (method === 'thread/list') {
      respond({ data: [thread, { ...thread, id: 'not-requested' }], nextCursor: null })
    } else if (method === 'thread/read') respond({ thread: { ...thread, turns } })
    else if (method === 'thread/turns/list') respond({ data: turns })
    else if (method === 'config/read') {
      respond({ config: { mcp_servers: { sample: { command: 'PRIVATE', enabled: true } } } })
    } else if (method === 'thread/start' || method === 'thread/resume') {
      if (method === 'thread/start') {
        thread.id = 'created'
        thread.name = '新会话'
        thread.cwd = params.cwd
        turns.length = 0
      }
      if (mode === 'race') turns.push(turn('别处的新消息', '已更新'))
      respond({ thread, approvalPolicy: 'never', sandbox: {
        type: mode === 'write' ? 'workspaceWrite' : 'readOnly', networkAccess: false,
      } })
    } else if (method === 'turn/start') {
      const notify = (threadId, turnId, status) =>
        send({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status } } })
      notify(thread.id, 'other-turn', 'failed')
      notify('other-thread', 'sent', 'failed')
      if (mode === 'early') notify(thread.id, 'sent', 'completed')
      respond({ turn: { id: 'sent', status: 'inProgress' } })
      if (mode === 'hang') continue
      if (mode === 'stop') process.exit(1)
      if (mode === 'approval') {
        send({ id: 'req', method: 'item/commandExecution/requestApproval', params: {} })
        continue
      }
      turns.push(turn(params.input[0].text, '原生回答'))
      thread.updatedAt++
      if (mode !== 'early') notify(thread.id, 'sent', mode === 'fail' ? 'failed' : 'completed')
    } else if (method === 'turn/interrupt') break
    else if (!p.error) process.exit(3)
  }
}

async function fixture(t, mode = 'ok') {
  const dir = await mkdtemp(join(tmpdir(), 'xutu-sync-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cli = join(dir, 'mock.mjs')
  await writeFile(cli, '#!/usr/bin/env node\n(' + runFixture.toString() + ')(' +
    JSON.stringify(mode) + ')\n', { mode: 0o700 })
  const events = async () => (await readFile(cli + '.log', 'utf8').catch(() => ''))
    .split('\n').filter(Boolean).map(line => JSON.parse(line))
  return { cli, events }
}
const expected = [{ role: 'user', content: '首问' }, { role: 'assistant', content: '首答' }]
const follow = { id: 'existing', expected, prompt: '追问' }
const replies = [{ role: 'user', content: '追问' }, { role: 'assistant', content: '原生回答' }]

test('watch reports only requested recency and skips missing IDs without reading turns', async t => {
  const { cli, events } = await fixture(t)
  assert.deepEqual(await watchThreads(cli, { ids: ['removed', 'existing', 'existing'] }),
    { threads: [{ id: 'existing', updatedAt: 100 }] })
  assert.deepEqual((await events()).slice(1).map(e => e.method),
    ['initialize', 'initialized', 'thread/list'])
  await assert.rejects(watchThreads(cli, { ids: Array(51).fill('x') }), { status: 400 })
  assert.deepEqual(await watchThreads(cli, { ids: [] }), { threads: [] })
})

test('refresh is read-only and reports both runtime activity and ongoing persisted turns', async t => {
  for (const mode of ['busy', 'inProgress', 'ok']) {
    const { cli, events } = await fixture(t, mode)
    const { thread } = await syncThread(cli, { id: 'existing' })
    assert.deepEqual(thread.messages, expected)
    assert.equal(thread.busy, mode !== 'ok')
    assert.deepEqual((await events()).slice(1).map(e => e.method),
      ['initialize', 'initialized', 'thread/list', 'thread/read'])
  }
})

test('new prompt creates a persistent thread in its own directory and does not enable tools', async t => {
  const { cli, events } = await fixture(t, 'early')
  const { thread } = await syncThread(cli, { prompt: '追问' })
  assert.equal(thread.id, 'created')
  assert.equal(thread.busy, false)
  assert.equal(thread.projectName, '叙图')
  assert.deepEqual(thread.messages, replies)
  const records = await events()
  for (const name of ['apps', 'plugins', 'hooks', 'shell_tool', 'multi_agent', 'code_mode'])
    assert.equal(records[0].argv[records[0].argv.indexOf(name) - 1], '--disable')
  const start = records.find(p => p.method === 'thread/start').params
  assert.equal(start.ephemeral, false)
  assert.equal(start.sandbox, 'read-only')
  assert.equal(start.approvalPolicy, 'never')
  assert.deepEqual(start.config.mcp_servers, { sample: { enabled: false } })
  assert.doesNotMatch(JSON.stringify(records), /PRIVATE/)
  const sends = records.filter(p => p.method === 'turn/start')
  assert.equal(sends.length, 1)
  assert.equal(sends[0].params.threadId, thread.id)
  assert.deepEqual(sends[0].params.sandboxPolicy, { type: 'readOnly', networkAccess: false })
})

test('legacy and paginated histories resume the same ID exactly once without replaying context', async t => {
  for (const mode of ['ok', 'paged']) {
    const { cli, events } = await fixture(t, mode)
    const { thread } = await syncThread(cli, follow)
    assert.equal(thread.id, 'existing')
    assert.deepEqual(thread.messages, [...expected, ...replies])
    const records = await events()
    assert.equal(records.filter(p => p.method === 'thread/resume').length, 1)
    const sends = records.filter(p => p.method === 'turn/start')
    assert.equal(sends.length, 1)
    assert.deepEqual(sends[0].params.input, [{ type: 'text', text: '追问', text_elements: [] }])
  }
})

test('ineligible, active, stale, changed-during-resume and unsafe threads cannot receive a prompt', async t => {
  for (const [mode, opts, status] of [
    ['ok', { ...follow, id: 'absent' }, 404],
    ['ok', { ...follow, expected: [{ role: 'user', content: '首问' }] }, 409],
    ['busy', follow, 409], ['inProgress', follow, 409], ['race', follow, 409],
    ['write', follow, 403],
  ]) {
    const { cli, events } = await fixture(t, mode)
    await assert.rejects(syncThread(cli, opts), { status })
    assert(!(await events()).some(p => p.method === 'turn/start'))
  }
  for (const opts of [{}, { id: '../x' }, { prompt: ' ' }, { prompt: 'a', id: 'existing' },
    { prompt: 'a', expected: [] }, { ...follow, expected: [{ role: 'system', content: 'x' }] }])
    await assert.rejects(syncThread(null, opts), { status: 400 })
})

test('no automatic retry when a turn fails, disconnects or asks for approval', async t => {
  for (const mode of ['fail', 'stop', 'approval']) {
    const { cli, events } = await fixture(t, mode)
    await assert.rejects(syncThread(cli, follow), { status: 502 })
    assert.equal((await events()).filter(p => p.method === 'turn/start').length, 1)
  }
})

test('simultaneous prompts conflict and cancellation interrupts only the pending turn', async t => {
  const { cli, events } = await fixture(t, 'hang')
  const controller = new AbortController()
  const pending = syncThread(cli, follow, controller.signal)
  t.after(() => controller.abort())
  await assert.rejects(syncThread(cli, follow), { status: 409 })
  for (let i = 0; i < 100; i++) {
    if ((await events()).some(p => p.method === 'turn/start')) break
    await delay(30)
  }
  await delay(60)
  controller.abort()
  await assert.rejects(pending, { status: 499 })
  for (let i = 0; i < 50; i++) {
    if ((await events()).some(p => p.method === 'turn/interrupt')) break
    await delay(20)
  }
  const records = await events()
  assert.equal(records.filter(p => p.method === 'turn/start').length, 1)
  assert.deepEqual(records.find(p => p.method === 'turn/interrupt')?.params,
    { threadId: 'existing', turnId: 'sent' })
})
