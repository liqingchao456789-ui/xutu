import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { listThreads, readThreads } from '../codex-library.mjs'

// Runs in a separate Node process as a JSONL fixture, never invoking Codex.
async function mockServer() {
  const { appendFileSync } = await import('node:fs')
  const { createInterface } = await import('node:readline')
  const log = process.argv[1] + '.calls'
  const base = {
    id: 'one',
    name: '旅行安排',
    preview: 'PRIVATE preview',
    source: 'appServer',
    updatedAt: 12345,
    cwd: '/Users/PRIVATE/work/海报',
    path: '/Users/PRIVATE/logs/file',
    turns: [],
  }
  const second = { ...base, id: 'two', name: null, historyMode: 'paginated' }
  const third = { ...base, id: 'three', cwd: '/Users/PRIVATE/other/海报' }
  const blocked = { ...base, id: 'agent', parentThreadId: 'two' }
  const row = content => ({ type: 'userMessage', content: [{ type: 'text', text: content }] })
  const answer = text => ({ type: 'agentMessage', phase: 'final_answer', text })
  const items = [
    { type: 'userMessage', content: [
      { type: 'text', text: '第一段' },
      { type: 'localImage', path: '/users/PRIVATE' },
      { type: 'audio', fileId: 'PRIVATE' },
      { type: 'text', text: '第二段' },
    ] },
    { type: 'reasoning', content: ['PRIVATE'] },
    { type: 'commandExecution', aggregatedOutput: 'PRIVATE' },
    { type: 'hookPrompt', fragments: ['PRIVATE'] },
    { type: 'mcpToolCall', arguments: 'PRIVATE' },
    { type: 'systemMessage', text: 'PRIVATE' },
    { ...answer('PRIVATE'), moderation: { display: { mode: 'hide' } } },
    { ...answer('PRIVATE'), moderation: { moderated: true } },
    { ...answer('PRIVATE'), phase: 'commentary' },
    { ...answer('旧版回复'), phase: null, memoryCitation: { text: 'PRIVATE' } },
    answer('好的'),
  ]
  function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n') }
  for await (const line of createInterface({ input: process.stdin })) {
    const packet = JSON.parse(line)
    const { method, params, id } = packet
    appendFileSync(log, line + '\n')
    if (method === 'initialize') {
      if (!process.argv.includes('app-server') || !process.argv.includes('--stdio')) process.exit(2)
      send({ method: 'notice', params: { secret: 'PRIVATE' } })
      send({ id, result: { userAgent: 'mock' } })
    } else if (method === 'initialized') {
      continue
    } else if (method === 'thread/list') {
      if (params.cursor === 'hang') continue
      if (params.cursor === 'exit') process.exit(2)
      if (params.cursor === 'bad') {
        process.stdout.write('PRIVATE invalid json\n')
        continue
      }
      if (params.cursor === 'error') {
        send({ id, error: { message: 'PRIVATE internal errors' } })
        continue
      }
      // Simulate an older index which ignores the includedThreadIds filter.
      const page = params.cursor === 'next'
        ? { data: [third], nextCursor: null }
        : { data: [base, second, blocked], nextCursor: 'next' }
      send({ id, result: page })
    } else if (method === 'thread/read') {
      const thread = params.threadId === 'one'
        ? { ...base, turns: [{ items, itemsView: 'full' }] }
        : { ...third, turns: [{ items: [row('另一个问题')] }] }
      send({ id, result: { thread } })
    } else if (method === 'thread/turns/list') {
      const turn = { itemsView: 'full', items: params.cursor ? [answer('答复')] : [row('问题')] }
      send({ id, result: { data: [turn], nextCursor: params.cursor ? null : 'next-turn' } })
    } else process.exit(3)
  }
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'xutu-test-cli-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cli = join(dir, 'mock.mjs')
  await writeFile(cli, '#!/usr/bin/env node\n(' + mockServer.toString() + ')()\n', { mode: 0o700 })
  const calls = async () => (await readFile(cli + '.calls', 'utf8')).trim().split('\n')
    .map(line => JSON.parse(line))
  return { cli, calls }
}

test('index pages contain only titles, group identity and recency, never prompts or paths', async t => {
  const { cli, calls } = await fixture(t)
  const first = await listThreads(cli, {})
  const next = await listThreads(cli, { cursor: first.nextCursor })
  const [one, two] = first.threads
  assert.equal(first.threads.length, 2)
  assert.equal(one.title, '旅行安排')
  assert.equal(one.projectName, '海报')
  assert.equal(one.updatedAt, 12345)
  assert.match(two.title, /未命名/)
  assert.equal(one.projectId, two.projectId)
  assert.notEqual(next.threads[0].projectId, one.projectId)
  assert.equal(next.nextCursor, null)
  assert.doesNotMatch(JSON.stringify(first), /PRIVATE|preview|turns|cwd|path/)
  const sent = await calls()
  assert.deepEqual(sent.map(p => p.method), ['initialize', 'initialized', 'thread/list',
    'initialize', 'initialized', 'thread/list'])
  assert.equal(sent[2].params.useStateDbOnly, true)
  assert.equal(sent[2].params.currentAccountOnly, true)
  assert.equal(sent[5].params.cursor, 'next')
})

test('only selected IDs are read, in order, without hidden items, tools, images or prompts', async t => {
  const { cli, calls } = await fixture(t)
  const { threads } = await readThreads(cli, { ids: ['three', 'one', 'one'] })
  assert.deepEqual(threads.map(row => row.id), ['three', 'one'])
  assert.deepEqual(threads[1].messages, [
    { role: 'user', content: '第一段\n第二段' },
    { role: 'assistant', content: '旧版回复' },
    { role: 'assistant', content: '好的' },
  ])
  assert.doesNotMatch(JSON.stringify(threads), /PRIVATE/)
  const sent = await calls()
  assert.deepEqual(sent.map(p => p.method), ['initialize', 'initialized',
    'thread/list', 'thread/list', 'thread/read', 'thread/read'])
  assert.deepEqual(sent[2].params.includedThreadIds, ['three', 'one'])
  assert.deepEqual(sent.slice(-2).map(p => p.params), [
    { threadId: 'three', includeTurns: true },
    { threadId: 'one', includeTurns: true },
  ])
})

test('paginated histories request full items in chronological order', async t => {
  const { cli, calls } = await fixture(t)
  const { threads } = await readThreads(cli, { ids: ['two'] })
  assert.deepEqual(threads[0].messages, [
    { role: 'user', content: '问题' }, { role: 'assistant', content: '答复' },
  ])
  const sent = (await calls()).slice(3)
  assert.deepEqual(sent.map(p => p.method), ['thread/turns/list', 'thread/turns/list'])
  assert.deepEqual(sent.map(p => p.params.cursor), [null, 'next-turn'])
  assert(sent.every(p => p.params.itemsView === 'full' && p.params.sortDirection === 'asc'))
})

test('invalid input, unavailable entries and subagents cannot be used to read a body', async t => {
  const { cli, calls } = await fixture(t)
  for (const ids of [[], ['../file'], [null], 'one', new Array(21).fill('one')])
    await assert.rejects(readThreads(cli, { ids }), { status: 400 })
  for (const cursor of [{}, 'a\nb', 'x'.repeat(4100)])
    await assert.rejects(listThreads(cli, { cursor }), { status: 400 })
  await assert.rejects(listThreads(null, {}), { status: 503 })
  await assert.rejects(readThreads(cli, { ids: ['one', 'agent'] }), { status: 404 })
  assert(!(await calls()).some(p => p.method === 'thread/read'))
})

test('malformed, failed, missing and cancelled CLI responses have safe failures', async t => {
  const { cli } = await fixture(t)
  for (const cursor of ['exit', 'bad', 'error']) {
    await assert.rejects(listThreads(cli, { cursor }), e =>
      e.status === 502 && !e.message.includes('PRIVATE'))
  }
  await assert.rejects(listThreads(cli + '.missing', {}), { status: 502 })
  await assert.rejects(listThreads(cli, {}, AbortSignal.abort()), { status: 499 })
  await assert.rejects(listThreads(cli, { cursor: 'hang' }, AbortSignal.timeout(100)), { status: 499 })
})
