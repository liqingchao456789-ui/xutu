import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createServer, get } from 'node:http'
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { applyMembership, createThreadmapServer, desktopCatalog } from '../server.mjs'

// Fixtures only: no account, actual CLI, external request or API key is required.
async function start(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  return 'http://127.0.0.1:' + server.address().port
}
async function temp(t) {
  const path = await mkdtemp(join(tmpdir(), 'threadmap-tests-'))
  t.after(() => rm(path, { force: true, recursive: true }))
  return path
}
const messages = [{ role: 'system', content: '背景' }, { role: 'user', content: '问题' }]
const post = (origin, data, options = {}) => fetch(origin + '/api/chat', {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Threadmap': '1' },
  body: JSON.stringify(data),
  ...options,
})

test('only loopback, same origin and built assets are served', async t => {
  const root = await temp(t)
  const dist = join(root, 'dist')
  await mkdir(dist)
  await writeFile(join(dist, 'index.html'), 'app')
  await writeFile(join(root, 'outside.txt'), 'private')
  await symlink(join(root, 'outside.txt'), join(dist, 'link.txt'))
  const origin = await start(t, createThreadmapServer({ dist, candidates: [] }))
  assert.equal(await (await fetch(origin + '/')).text(), 'app')
  for (const url of ['/link.txt', '/outside.txt', '/..%2foutside.txt', '/server.mjs']) {
    assert.equal((await fetch(origin + url)).status, 404)
  }
  const badHost = get(origin, { headers: { Host: 'foreign.example' } })
  const [res] = await once(badHost, 'response')
  res.resume()
  assert.equal(res.statusCode, 403)
  assert.deepEqual(await (await fetch(origin + '/api/status')).json(), { name: 'threadmap', codex: false })
  for (const headers of [
    { 'Content-Type': 'application/json', Origin: origin },
    { 'Content-Type': 'application/json', 'X-Threadmap': '1' },
    { 'Content-Type': 'application/json', 'X-Threadmap': '1', Origin: 'https://other.invalid' },
    { 'Content-Type': 'text/plain', 'X-Threadmap': '1', Origin: origin },
  ]) {
    assert.equal((await post(origin, {}, { headers })).status, 403)
  }
})

test('catalog capability probe is local, uncached and independent of CLI availability', async t => {
  const origin = await start(t, createThreadmapServer({ candidates: [] }))
  const url = origin + '/api/catalog/status'
  const response = await fetch(url)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { name: 'xutu', catalog: true, navigation: true })
  const head = await fetch(url, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  assert.equal((await fetch(url, { method: 'POST' })).status, 405)
  assert.equal((await fetch(url, { headers: { Origin: 'https://other.invalid' } })).status, 403)
  assert.equal((await fetch(origin + '/api/codex/catalog', {
    method: 'POST', body: '{}',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Threadmap': '1' },
  })).status, 503)
})

test('legacy membership only maps visible local IDs and preserves explicit native assignments', () => {
  const projects = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }, { id: 'empty', name: '空' }]
  const threads = ['direct', 'legacy', 'ambiguous', 'deleted', 'remote', 'native', 'loose'].map(id => ({
    id, title: id, projectId: 'a', projectName: '甲', legacyProjectId: 'codex-old', updatedAt: 11,
    ...(id === 'native' ? { assigned: true } : {}),
  }))
  const catalog = { grouping: 'projects', projects, threads }
  const original = structuredClone(catalog)
  const local = projectId => ({ projectKind: 'local', projectId })
  const result = applyMembership(catalog, {
    'thread-project-assignments': {
      direct: local('b'), legacy: local('old'), ambiguous: local('conflict'),
      deleted: local('missing'), remote: { projectKind: 'remote', projectId: 'b' },
      native: local('b'), PRIVATE: local('b'),
    },
    'projectless-thread-ids': ['native', 'loose', 'PRIVATE'],
    'app-server-project-id-by-legacy-project-id-by-host': {
      first: { old: 'b', conflict: 'a', missing: 'PRIVATE' },
      second: { old: 'b', conflict: 'b' },
    },
    unrelated: { path: '/PRIVATE' },
  })
  assert.deepEqual(result.projects, [...projects, { id: 'codex-recent', name: '最近' }])
  assert.deepEqual(result.threads.map(t => [t.id, t.projectId, t.projectName]), [
    ['direct', 'b', '乙'], ['legacy', 'b', '乙'], ['ambiguous', 'a', '甲'],
    ['deleted', 'a', '甲'], ['remote', 'a', '甲'], ['native', 'a', '甲'],
    ['loose', 'codex-recent', '最近'],
  ])
  assert.equal(result.threads[1].legacyProjectId, 'codex-old')
  assert.equal(result.threads[5].assigned, true)
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/)
  assert.deepEqual(catalog, original)
})

test('legacy membership removes only an empty recent bucket and tolerates missing preferences', () => {
  const project = { id: 'p', name: '项目' }
  const recent = { id: 'codex-recent', name: '最近' }
  const catalog = {
    grouping: 'projects', projects: [project, recent],
    threads: [{ id: 't', projectId: recent.id, projectName: recent.name, title: '讨论' }],
  }
  assert.deepEqual(applyMembership(catalog, null), catalog)
  const state = {
    'thread-project-assignments': { t: { projectKind: 'local', projectId: project.id } },
  }
  const result = applyMembership(catalog, state)
  assert.deepEqual(result, { grouping: 'projects', projects: [project],
    threads: [{ id: 't', projectId: 'p', projectName: '项目', title: '讨论' }] })
  assert.deepEqual(applyMembership(result, state), result)
})

test('desktop membership follows the current store and ignores stale JSON and other accounts', async t => {
  const { DatabaseSync } = await import('node:sqlite')
  const home = await temp(t)
  const json = join(home, '.codex-global-state.json')
  const sqlite = join(home, '.codex-global-state.sqlite')
  const base = {
    grouping: 'projects',
    projects: [{id:'a',name:'甲'},{id:'b',name:'乙'}],
    threads: ['a1','b1','c1'].map(id=>({ id, projectId:'a', projectName:'甲', title:'同名' })),
  }
  const groups = async () => (await desktopCatalog(base, home)).threads.map(t=>t.projectId)
  assert.deepEqual(await groups(), ['a','a','a'])
  await writeFile(json, JSON.stringify({'projectless-thread-ids':['a1','b1','c1']}))
  assert.deepEqual(await groups(), ['codex-recent','codex-recent','codex-recent'])
  const db = new DatabaseSync(sqlite)
  try {
    db.exec('CREATE TABLE settings(scope TEXT, key TEXT, value TEXT)')
    const insert = db.prepare('INSERT INTO settings VALUES(?, ?, ?)')
    insert.run('global','thread-project-assignments',JSON.stringify({a1:{projectKind:'local',projectId:'old'}}))
    insert.run('global','app-server-project-id-by-legacy-project-id-by-host',JSON.stringify({first:{old:'b'}}))
    insert.run('global','projectless-thread-ids','["b1"]')
    insert.run('other','projectless-thread-ids','["c1"]')
    insert.run('global','desktop-last-route-v1','not-json')
    assert.deepEqual(await groups(), ['b','codex-recent','a'])
    db.exec("UPDATE settings SET value = '[]' WHERE key = 'projectless-thread-ids'")
    assert.deepEqual(await groups(), ['b','a','a'])
    insert.run('global','projectless-thread-ids','[]')
    assert.deepEqual(await groups(), ['a','a','a'])
    db.exec('DROP TABLE settings')
    assert.deepEqual(await groups(), ['a','a','a'])
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0)
  } finally { db.close() }
  const recent = {...base,grouping:'recent'}
  assert.equal(await desktopCatalog(recent,home), recent)
})

test('rejects unrecognized, invalid and unsafe configuration', async t => {
  const origin = await start(t, createThreadmapServer({ candidates: [] }))
  const valid = { provider: 'compatible', model: 'mock', messages }
  for (const payload of [{}, { ...valid, messages: [] }, { ...valid, messages: [null] }, { ...valid, provider: 'bogus' },
    { ...valid, endpoint: 'file:///private' }, { ...valid, endpoint: 'http://example.org' },
    { ...valid, endpoint: 'https://user:pwd@example.org/v1' }]) {
    assert.equal((await post(origin, payload)).status, 400)
  }
  assert.equal((await post(origin, { provider: 'codex', messages })).status, 503)
  assert.equal((await post(origin, {}, { body: 'invalid-json' })).status, 400)
})

test('compatible API passes exact role/content pairs, recognizes URL forms and conceals errors', async t => {
  const requests = []
  const target = await start(t, createServer(async (req, res) => {
    let body = ''
    for await (const bytes of req) body += bytes
    requests.push([req.url, req.headers.authorization, JSON.parse(body)])
    if (req.url.includes('fail')) { res.writeHead(401); res.end('secret detail'); return }
    res.end(JSON.stringify({ choices: [{ message: { content: '回答' } }] }))
  }))
  const origin = await start(t, createThreadmapServer({ candidates: [] }))
  const data = { provider: 'compatible', messages: [...messages, { ...messages[1], title: 'ignored' }], model: 'mock', apiKey: 'fake' }
  for (const path of ['', '/', '/v1', '/v1/', '/v1/chat/completions', '/v1/chat/completions/']) {
    const response = await post(origin, { ...data, endpoint: target + path })
    assert.deepEqual(await response.json(), { content: '回答' })
    assert.deepEqual(requests.pop(), ['/v1/chat/completions', 'Bearer fake', { messages: [...messages, messages[1]], model: 'mock', stream: false }])
  }
  const response = await post(origin, { ...data, endpoint: target + '/fail', apiKey: '' })
  assert.equal(response.status, 502)
  assert.equal(requests.pop()[1], undefined)
  const { error } = await response.json()
  assert.match(error, /401/)
  assert.doesNotMatch(error, /secret/)
})

test('disconnecting from a pending chat aborts the upstream request', { timeout: 5000 }, async t => {
  let startRequest, finish
  const requested = new Promise(r => { startRequest = r })
  const closed = new Promise(r => { finish = r })
  const endpoint = await start(t, createServer((req, res) => {
    res.on('close', finish)
    req.resume()
    startRequest()
  }))
  const origin = await start(t, createThreadmapServer({ candidates: [] }))
  const controller = new AbortController()
  const pending = post(origin, { provider: 'compatible', messages, model: 'mock', endpoint }, { signal: controller.signal })
  await requested
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await closed
})

test('CLI probe and restricted single-turn prompt via stdin, using a mock binary', async t => {
  const directory = await temp(t)
  const mock = join(directory, 'fake-codex')
  await writeFile(mock, `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args.includes('--help')) {
  console.log('--ignore-user-config --ephemeral --no-read-memories --no-subagents --strict-config --web-search --sandbox')
} else if (args.includes('features')) {
  for (const [i, arg] of args.entries()) if (arg === '--disable') console.log(args[i + 1], 'stable', false)
} else {
  const prompt = fs.readFileSync(0,'utf8')
  fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify({ prompt, args, cwd:process.cwd() }))
}`, { mode: 0o700 })
  const origin = await start(t, createThreadmapServer({ candidates: [mock] }))
  assert.deepEqual(await (await fetch(origin + '/api/status')).json(), { name: 'threadmap', codex: true })
  const data = { provider: 'codex', messages, model: 'fixture' }
  assert.equal((await post(origin, { ...data, model: '--bad-argument' })).status, 400)
  const response = await post(origin, data)
  const { prompt, args, cwd } = JSON.parse((await response.json()).content)
  assert.equal(prompt.endsWith(JSON.stringify(messages)), true)
  assert.equal(args.includes('问题'), false)
  assert.equal(args.at(-1), '-')
  assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
  assert.equal(args[args.indexOf('--web-search') + 1], 'disabled')
  for (const flag of ['--ignore-user-config', '--ephemeral', '--no-read-memories', '--no-subagents',
    'skills.include_instructions=false', 'mcp_servers={}', 'view_image', 'shell_tool', 'apps', 'plugins']) {
    assert.ok(args.includes(flag), flag)
  }
  assert.match(cwd, /threadmap-chat-/)
})
