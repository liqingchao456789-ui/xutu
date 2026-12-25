import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { createServer, get } from 'node:http'
import { createBridge } from '../bridge.mjs'

const extensionId = 'ab'.repeat(16)
const extensionOrigin = 'chrome-extension://' + extensionId
const secondOrigin = 'chrome-extension://' + 'b'.repeat(32)

async function fixture(t) {
  let time = 0
  const gate = createBridge({ now: () => time })
  const server = createServer(async (req, res) => {
    const scope = await gate(req, res)
    if (scope === 'handled') return
    let body = ''
    for await (const chunk of req) body += chunk.toString()
    res.end(JSON.stringify({ scope, body }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  const send = (
    path,
    { from = extensionOrigin, token, data, headers = {}, method = 'POST' } = {},
  ) =>
    fetch(origin + path, {
      method,
      headers: {
        ...(from && { Origin: from }),
        ...(token && { 'X-Xutu-Token': token }),
        'Content-Type': 'application/json',
        'X-Threadmap': '1',
        ...headers,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
  const start = async () => {
    const response = await send('/api/link/start')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), extensionOrigin)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const { id, token } = await response.json()
    assert.match(id, /^[a-f0-9]{32}$/)
    assert.notEqual(id, token)
    return { id, token }
  }
  const review = async (id) => {
    const response = await send('/api/link/review', { from: origin, data: { id } })
    assert.equal(response.status, 200)
    const result = await response.json()
    assert.deepEqual(Object.keys(result).sort(), ['extensionId', 'nonce'])
    assert.equal(result.extensionId, extensionId)
    assert(result.nonce)
    return result.nonce
  }
  const decide = (id, nonce, state = 'approved') =>
    send('/api/link/decision', { from: origin, data: { id, nonce, state } })
  return {
    origin,
    send,
    start,
    review,
    decide,
    advance: (ms) => {
      time += ms
    },
  }
}

test('only allowed extension routes receive targeted preflight headers', async (t) => {
  const { send, origin } = await fixture(t)
  const headers = {
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'Content-Type, X-ThreadMap, X-Xutu-Token',
    'Access-Control-Request-Private-Network': 'true',
  }
  const response = await send('/api/chat', { method: 'OPTIONS', headers })
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), extensionOrigin)
  assert.equal(response.headers.get('access-control-allow-methods'), 'POST')
  assert.equal(response.headers.get('access-control-allow-private-network'), 'true')
  assert.equal(response.headers.get('access-control-allow-credentials'), null)
  for (const from of [
    null,
    origin,
    'null',
    'https://chatgpt.com',
    'https://example.org',
    extensionOrigin + '.invalid',
    extensionOrigin + '/',
    'chrome-extension://' + 'q'.repeat(32),
  ]) {
    const attempt = await send('/api/link/start', { from })
    assert.equal(attempt.status, 403)
    assert.equal(attempt.headers.get('access-control-allow-origin'), null)
  }
  for (const path of ['/api/status', '/api/link/decision', '/connect', '/api/chat?x=1'])
    assert.equal((await send(path, { method: 'OPTIONS', headers })).status, 403)
  for (const extra of [
    { 'Access-Control-Request-Headers': 'X-Other' },
    { 'Access-Control-Request-Method': 'DELETE' },
  ])
    assert.equal(
      (await send('/api/chat', { method: 'OPTIONS', headers: { ...headers, ...extra } })).status,
      403,
    )
  const badHost = get(origin + '/connect', { headers: { Host: 'wrong.example' } })
  const [rejected] = await once(badHost, 'response')
  rejected.resume()
  assert.equal(rejected.statusCode, 403)
})

test('only one local decision can unlock the requested extension and intended APIs', async (t) => {
  const { start, send, review, decide, origin } = await fixture(t)
  const { id, token } = await start()
  assert.deepEqual(await (await send('/api/link/status', { token })).json(), { state: 'pending' })
  for (const path of ['/api/chat', '/api/codex/list', '/api/codex/read', '/api/codex/watch', '/api/codex/sync', '/api/codex/turn', '/api/bridge/status'])
    assert.equal((await send(path, { token })).status, 403)
  assert.equal((await send('/api/link/review', { data: { id } })).status, 403)
  const nonce = await review(id)
  const data = { id, nonce, state: 'approved' }
  for (const from of [extensionOrigin, null, 'https://chatgpt.com']) {
    assert.equal((await send('/api/link/decision', { from, data })).status, 403)
  }
  for (const headers of [
    { 'X-Threadmap': '0' },
    { 'Content-Type': 'text/plain' },
    { 'Sec-Fetch-Site': 'cross-site' },
  ])
    assert.equal((await send('/api/link/decision', { from: origin, data, headers })).status, 403)
  assert.equal((await decide(id, token)).status, 403)
  assert.equal((await decide(id, nonce, 'invalid')).status, 403)
  assert.equal((await decide(id, nonce)).status, 200)
  assert.equal((await decide(id, nonce, 'denied')).status, 401)
  assert.deepEqual(await (await send('/api/link/status', { token })).json(), { state: 'approved' })
  for (const path of ['/api/chat', '/api/codex/list', '/api/codex/read', '/api/codex/watch', '/api/codex/sync', '/api/codex/turn', '/api/bridge/status']) {
    const res = await send(path, { token, data: { payload: 'fixture' } })
    assert.equal(res.headers.get('access-control-allow-origin'), extensionOrigin)
    assert.deepEqual(await res.json(), { scope: 'extension', body: '{"payload":"fixture"}' })
    assert.equal((await send(path, { token, from: secondOrigin })).status, 401)
    assert.equal((await send(path, { token: id })).status, 401)
    assert.equal((await send(path, { method: 'GET', token })).status, 403)
  }
  for (const headers of [{ 'Content-Type': 'text/plain' }, { 'X-Threadmap': 'false' }])
    assert.equal((await send('/api/chat', { token, headers })).status, 403)
  const revoked = await send('/api/link/revoke', { token })
  assert.equal(revoked.status, 200)
  assert.equal((await send('/api/chat', { token })).status, 401)
  assert.equal((await send('/api/link/status', { token })).status, 401)
})

test('local approval page uses external script, strict origin, no token and no frame ancestors', async (t) => {
  const { origin, send, start } = await fixture(t)
  const { id, token } = await start()
  const page = await fetch(origin + '/connect#' + id)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  const html = await page.text()
  assert(html.includes('允许连接') && html.includes('拒绝'))
  assert(!html.includes(token) && !html.includes(extensionId))
  assert(html.includes('src="/connect.js"'))
  const js = await fetch(origin + '/connect.js')
  assert.match(js.headers.get('content-type'), /javascript/)
  assert(!(await js.text()).includes(token))
  assert.equal(
    (await send('/api/link/decision', { from: origin, data: 'a'.repeat(2000) })).status,
    403,
  )
  assert.deepEqual(await (await send('/api/chat', { from: origin })).json(), {
    scope: 'local',
    body: '',
  })
  assert.deepEqual(await (await fetch(origin + '/api/status')).json(), { scope: 'local', body: '' })
})

test('requests are independent, denial and timeouts fail closed', async (t) => {
  const { start, send, review, decide, advance } = await fixture(t)
  const a = await start(),
    b = await start(),
    c = await start()
  const first = await review(a.id),
    second = await review(b.id),
    third = await review(c.id)
  assert.equal((await decide(a.id, second)).status, 403)
  assert.equal((await decide(a.id, first, 'denied')).status, 200)
  assert.deepEqual(await (await send('/api/link/status', { token: a.token })).json(), {
    state: 'denied',
  })
  assert.equal((await decide(a.id, first)).status, 401)
  assert.equal((await send('/api/codex/list', { token: a.token })).status, 403)
  assert.equal((await decide(b.id, second)).status, 200)
  advance(120000)
  assert.equal((await decide(c.id, third)).status, 401)
  assert.equal((await send('/api/link/status', { token: c.token })).status, 401)
  assert.equal((await send('/api/chat', { token: b.token })).status, 200)
  advance(24 * 60 * 60000)
  assert.equal((await send('/api/chat', { token: b.token })).status, 401)
})

test('pairing requests are rate-limited and authorization does not survive a restart', async (t) => {
  const { start, send, advance, decide, review } = await fixture(t)
  const { id, token } = await start()
  await decide(id, await review(id))
  const other = await fixture(t)
  assert.equal((await other.send('/api/codex/list', { token })).status, 401)
  for (let i = 0; i < 4; i++) await start()
  assert.equal((await send('/api/link/start')).status, 429)
  advance(60000)
  await start()
})
