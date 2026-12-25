import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { listCatalog, syncThread } from '../codex-library.mjs'

// Synthetic app-server speaking JSONL. No access to any Codex installation.
async function mock(mode) {
  const { createInterface } = await import('node:readline')
  const { appendFileSync } = await import('node:fs')
  const project = (id, name, ...paths) => ({
    id, name, roots: paths.map(path => ({ path })), metadata: { secret: 'PRIVATE' },
  })
  const base = {
    id: 'one', cwd: '/PRIVATE/work/', projectId: null, name: '任务', updatedAt: 100,
    source: 'appServer', preview: 'PRIVATE', path: '/PRIVATE/log', turns: ['PRIVATE'],
  }
  const created = { ...base, id: 'created', projectId: 'p_one' }
  let text
  for await (const line of createInterface({ input: process.stdin })) {
    appendFileSync(process.argv[1] + '.log', line + '\n')
    const { id, method, params } = JSON.parse(line)
    const send = data => process.stdout.write(JSON.stringify({ id, ...data }) + '\n')
    const result = result => send({ result })
    if (method === 'initialize') result({ userAgent: 'fixture' })
    else if (method === 'initialized') continue
    else if (method === 'project/list') {
      if (mode === 'old') send({ error: { code: -32600, message: 'PRIVATE' } })
      else if (mode === 'failed') send({ error: { code: -32603, message: 'PRIVATE' } })
      else if (mode === 'empty') result({ data: [], nextCursor: null })
      else if (!params.cursor) result({ data: [
        project('p_one', '设计', '/PRIVATE/work'),
        project('p-two', '计划', '/PRIVATE/work/sub', 'C:\\PRIVATE\\proj', '/PRIVATE/shared'),
        project('empty', '待定'),
        project('../bad', 'PRIVATE'),
        project('codex-recent', 'PRIVATE'),
      ], nextCursor: 'projects-2' })
      else result({ data: [
        project('p_one', 'PRIVATE'),
        project('other', '共享', '/PRIVATE/shared'),
        project('auto', '默认', '/PRIVATE/Documents/Codex'),
      ], nextCursor: mode === 'project-loop' ? params.cursor : null })
    } else if (method === 'thread/list') {
      if (mode === 'empty') result({ data: [], nextCursor: null })
      else if (!params.cursor) result({ data: [
        base,
        { ...base, id: 'two', projectId: 'p-two' },
        { ...base, id: 'three', cwd: '/PRIVATE/work/sub/nested' },
        { ...base, id: 'four', cwd: 'c:\\private\\PROJ\\child' },
        { ...base, id: 'gone', archived: true },
        { ...base, id: 'temporary', ephemeral: true },
        { ...base, id: 'child', parentThreadId: base.id },
        { ...base, id: 'hidden', attachedToThreadId: base.id },
        { ...base, id: 'nested', source: { subAgent: 'review' } },
        { ...base, id: 'agent', source: 'subAgentThreadSpawn' },
        { ...base, id: '../bad' },
      ], nextCursor: 'threads-2' })
      else result({ data: [
        { ...base, updatedAt: 1 },
        { ...base, id: 'five', cwd: '/PRIVATE/shared/sub' },
        { ...base, id: 'six', cwd: '/PRIVATE/worker', name: '请查看 /PRIVATE/log' },
        { ...base, id: 'seven', cwd: '/PRIVATE/Documents/Codex/2026-11-12/new', name: null },
        { ...base, id: 'eight', projectId: 'deleted' },
      ], nextCursor: mode === 'thread-loop' ? params.cursor : null })
    } else if (method === 'config/read') result({ config: { mcp_servers: { sample: {} } } })
    else if (method === 'thread/start') {
      if (mode === 'wrong-project') created.projectId = null
      if (mode === 'wrong-directory') created.cwd = '/PRIVATE/elsewhere'
      result({ thread: created, approvalPolicy: 'never', sandbox: { type: 'readOnly', networkAccess: false } })
    } else if (method === 'turn/start') {
      text = params.input[0].text
      result({ turn: { id: 'turn', status: 'completed' } })
    } else if (method === 'thread/read') result({ thread: { ...created, turns: [{ items: [
      { type: 'userMessage', content: [{ type: 'text', text }] },
      { type: 'agentMessage', phase: 'final_answer', text: '回答' },
    ] }] } })
    else process.exit(3)
  }
}

async function fixture(t, mode = 'normal') {
  const dir = await mkdtemp(join(tmpdir(), 'xutu-catalog-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cli = join(dir, 'mock.mjs')
  await writeFile(cli, '#!/usr/bin/env node\n(' + mock.toString() + ')(' + JSON.stringify(mode) + ')\n',
    { mode: 0o700 })
  const calls = async () => (await readFile(cli + '.log', 'utf8')).trim().split('\n').map(JSON.parse)
  return { cli, calls }
}

test('one server lists every page of visible threads and projects, including empty projects', async t => {
  const { cli, calls } = await fixture(t)
  const catalog = await listCatalog(cli, { currentAccountOnly: false, archived: true })
  assert.equal(catalog.grouping, 'projects')
  assert.deepEqual(catalog.projects, [
    { id: 'p_one', name: '设计' }, { id: 'p-two', name: '计划' },
    { id: 'empty', name: '待定' }, { id: 'other', name: '共享' }, { id: 'auto', name: '默认' },
    { id: 'codex-recent', name: '最近' },
  ])
  const { threads } = catalog
  assert.deepEqual(threads.map(t => t.id), ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'])
  assert.deepEqual(threads.map(t => t.projectId), [
    'p_one', 'p-two', 'p-two', 'p-two', ...Array(4).fill('codex-recent'),
  ])
  assert.deepEqual(threads[0], {
    id: 'one', title: '任务', projectId: 'p_one', projectName: '设计', updatedAt: 100,
    legacyProjectId: 'codex-' + createHash('sha256').update('/PRIVATE/work').digest('hex').slice(0, 24),
  })
  assert.deepEqual(threads.filter(t => t.assigned).map(t => t.id), ['two'])
  assert.equal(threads[1].projectName, '计划')
  assert.match(threads[6].title, /未命名/)
  assert.doesNotMatch(JSON.stringify(catalog), /PRIVATE|turns|preview|cwd|path|roots|metadata/)
  const sent = await calls()
  assert.deepEqual(sent.map(p => p.method), ['initialize', 'initialized', 'project/list',
    'project/list', 'thread/list', 'thread/list'])
  assert.equal(sent[0].params.capabilities.experimentalApi, true)
  assert.deepEqual(sent.slice(2).map(p => p.params.cursor), [null, 'projects-2', null, 'threads-2'])
  assert.equal(sent[2].params.sortKey, 'position')
  for (const { params } of sent.slice(4)) {
    assert.equal(params.archived, false)
    assert.equal(params.currentAccountOnly, true)
    assert.equal(params.useStateDbOnly, true)
    assert.deepEqual(params.sourceKinds, ['cli', 'vscode', 'appServer'])
  }
})

test('unsupported projects use a single recent bucket, empty indexes stay empty', async t => {
  const old = await listCatalog((await fixture(t, 'old')).cli)
  assert.equal(old.grouping, 'recent')
  assert.deepEqual(old.projects, [{ id: 'codex-recent', name: '最近' }])
  assert.equal(old.threads.length, 8)
  assert(old.threads.every(t => t.projectId === 'codex-recent' && !t.assigned))
  assert.deepEqual(await listCatalog((await fixture(t, 'empty')).cli),
    { projects: [], threads: [], grouping: 'projects' })
})

test('errors, cursor loops and cancellation do not produce a partial catalog', async t => {
  for (const mode of ['failed', 'project-loop', 'thread-loop']) {
    const { cli } = await fixture(t, mode)
    await assert.rejects(listCatalog(cli), e => e.status === 502 && !e.message.includes('PRIVATE'))
  }
  await assert.rejects(listCatalog('unreachable', {}, AbortSignal.abort()), { status: 499 })
})

test('native project creation uses the verified unique root and checks assignment before sending', async t => {
  const { cli, calls } = await fixture(t)
  const { thread } = await syncThread(cli, { projectId: 'p_one', prompt: '问题', cwd: '/untrusted' })
  assert.equal(thread.projectId, 'p_one')
  assert.equal(thread.projectName, '设计')
  assert.deepEqual(thread.messages, [{ role: 'user', content: '问题' }, { role: 'assistant', content: '回答' }])
  const sent = await calls()
  assert.deepEqual(sent.map(p => p.method), ['initialize', 'initialized', 'project/list', 'project/list',
    'config/read', 'thread/start', 'turn/start', 'thread/read'])
  assert.equal(sent[0].params.capabilities.experimentalApi, true)
  const start = sent[5].params
  assert.equal(start.projectId, 'p_one')
  assert.equal(start.cwd, '/PRIVATE/work')
  assert.equal(start.cwd, sent[4].params.cwd)
  assert.equal(start.ephemeral, false)
  assert.equal(start.sandbox, 'read-only')
  assert.deepEqual(start.config.mcp_servers, { sample: { enabled: false } })
  assert.doesNotMatch(JSON.stringify(thread), /PRIVATE/)
})

test('unsafe, missing, ambiguous and mismatched projects cannot receive a prompt', async t => {
  for (const [mode, projectId, status] of [
    ['old', 'p_one', 503], ['normal', 'absent', 404], ['normal', 'empty', 409],
    ['normal', 'p-two', 409], ['normal', 'other', 409],
    ['wrong-project', 'p_one', 409], ['wrong-directory', 'p_one', 409],
  ]) {
    const { cli, calls } = await fixture(t, mode)
    await assert.rejects(syncThread(cli, { projectId, prompt: '问题' }), { status })
    const sent = await calls()
    assert(!sent.some(p => p.method === 'turn/start'))
    assert.equal(sent.some(p => p.method === 'thread/start'), mode.startsWith('wrong-'))
  }
  for (const projectId of ['codex-recent', '/untrusted', null])
    await assert.rejects(syncThread(null, { projectId, prompt: '问题' }), { status: 400 })
  await assert.rejects(syncThread(null, { id: 'one', projectId: 'p_one' }), { status: 400 })
})
