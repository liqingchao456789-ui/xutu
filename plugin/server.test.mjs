import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import test from 'node:test'
import { createHttpServer, serveStdio } from './server.mjs'

const html = '<!doctype html>\n<title>叙图测试</title>\n<div>fixture</div>'
const uri = 'ui://xutu/canvas-v1.html'
const version = '2026-07-28'
const metadata = {
  'io.modelcontextprotocol/protocolVersion': version,
  'io.modelcontextprotocol/clientCapabilities': {},
}
const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params })
const legacyInit = rpc('init', 'initialize', {
  protocolVersion: '2025-11-25',
  clientInfo: { name: 'test', version: '1.0' },
  capabilities: {},
})
const notify = rpc(undefined, 'notifications/initialized')
const call = rpc('launch', 'tools/call', { name: 'open_xutu', arguments: {} })
const read = rpc('widget', 'resources/read', { uri })
const line = (obj) => (typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n'
const decode = (text) =>
  text
    .trim()
    .split('\n')
    .map((chunk) => JSON.parse(chunk))

async function transact(...messages) {
  let text = ''
  const output = new Writable({
    highWaterMark: 1,
    write(part, _, callback) {
      text += part.toString()
      setImmediate(callback)
    },
  })
  await serveStdio(html, Readable.from(messages.map(line)), output)
  return decode(text)
}

test('stdio entry point resolves bundled HTML relative to the script and reserves stdout for JSON-RPC', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'xutu-fixture-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const script = join(dir, 'server.mjs')
  await copyFile(new URL('server.mjs', import.meta.url), script)
  await writeFile(join(dir, 'widget.html'), html)
  const result = spawnSync(process.execPath, [script], {
    input: [legacyInit, notify, rpc(0, 'ping'), read].map(line).join(''),
    encoding: 'utf8',
    timeout: 5000,
  })
  assert.equal(result.status, 0, result.stderr)
  const replies = decode(result.stdout)
  assert.deepEqual(
    replies.map((r) => r.id),
    ['init', 0, 'widget'],
  )
  assert.equal(replies[0].result.protocolVersion, '2025-11-25')
  assert.equal(replies[2].result.contents[0].text, html)
})

test('one read-only tool opens a sandboxed, offline resource through both ChatGPT entrypoints', async () => {
  const [index, launch, list, widget] = await transact(
    rpc(0, 'tools/list'),
    call,
    rpc(1, 'resources/list'),
    read,
  )
  assert.equal(index.result.tools.length, 1)
  const [tool] = index.result.tools
  assert.equal(tool.name, 'open_xutu')
  assert.equal(tool.annotations.readOnlyHint, true)
  assert.equal(tool.annotations.openWorldHint, false)
  assert.equal(tool.inputSchema.additionalProperties, false)
  assert.equal(tool._meta.ui.resourceUri, uri)
  assert.equal(tool._meta['openai/outputTemplate'], uri)
  assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{ type: 'global' }, { type: 'thread' }])
  assert.equal(launch.result.content[0].type, 'text')
  assert.ok(!JSON.stringify(launch).includes('<!doctype'))
  assert.equal(list.result.resources.length, 1)
  const [item] = widget.result.contents
  assert.equal(item.uri, uri)
  assert.equal(item.mimeType, 'text/html;profile=mcp-app')
  assert.equal(item.text, html)
  assert.deepEqual(item._meta.ui.csp, { connectDomains: [], resourceDomains: [], frameDomains: [] })
  assert.deepEqual(item._meta['openai/ui'].availableDisplayModes, ['inline', 'fullscreen'])
})

test('modern clients can discover the server and issue standalone RPCs without a legacy session', async () => {
  const params = { _meta: metadata }
  const [discover, tools, run, missing, unknown] = await transact(
    rpc(1, 'server/discover', params),
    rpc(2, 'tools/list', params),
    rpc(3, 'tools/call', { ...params, name: 'open_xutu' }),
    rpc(4, 'resources/read', { ...params, uri: 'ui://xutu/other' }),
    rpc(5, 'server/discover', {
      _meta: { ...metadata, 'io.modelcontextprotocol/protocolVersion': 'future' },
    }),
  )
  for (const reply of [discover, tools, run]) assert.equal(reply.result.resultType, 'complete')
  for (const reply of [discover, tools]) {
    assert.equal(reply.result.ttlMs, 0)
    assert.equal(reply.result.cacheScope, 'private')
  }
  assert.ok(discover.result.supportedVersions.includes(version))
  assert.equal(discover.result._meta['io.modelcontextprotocol/serverInfo'].name, 'xutu')
  assert.equal(missing.error.code, -32602)
  assert.equal(unknown.error.code, -32022)
  assert.equal(unknown.error.data.requested, 'future')
})

test('reject malformed requests and never echo arbitrary file names or tool arguments', async () => {
  const secret = 'PRIVATE_FIXTURE_NAME_42'
  const replies = await transact(
    '{',
    [],
    rpc(1, 'unknown/method'),
    rpc(2, 'tools/call', { name: 'other' }),
    rpc(3, 'resources/read', { uri: 'file:///' + secret }),
    rpc(4, 'tools/call', { name: 'open_xutu', arguments: { secret } }),
    rpc(5, 'tools/call', { name: 'open_xutu', arguments: null }),
    notify,
    rpc(6, 'resources/templates/list'),
  )
  assert.deepEqual(
    replies.slice(0, 5).map((r) => r.error.code),
    [-32700, -32600, -32601, -32602, -32002],
  )
  assert.equal(replies[5].result.isError, true)
  assert.equal(replies[6].error.code, -32602)
  assert.deepEqual(replies[7].result.resourceTemplates, [])
  assert.ok(!JSON.stringify(replies).includes(secret))
})

test('loopback Streamable HTTP handles requests and notifications while checking origins, hosts and metadata', async (t) => {
  const server = createHttpServer(html)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const { port } = server.address()
  function send(body, headers = {}, method = 'POST', path = '/mcp') {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method,
          path,
          headers: {
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          let data = ''
          res
            .setEncoding('utf8')
            .on('data', (chunk) => {
              data += chunk
            })
            .on('end', () => {
              resolve({ status: res.statusCode, body: data && JSON.parse(data) })
            })
        },
      )
      req.on('error', reject)
      req.end(body && line(body))
    })
  }
  for (const message of [legacyInit, call, read]) {
    const response = await send(message)
    assert.equal(response.status, 200)
    assert.equal(response.body.id, message.id)
  }
  assert.deepEqual(await send(notify), { status: 202, body: '' })
  assert.equal((await send(call, { origin: 'https://unrelated.invalid' })).status, 403)
  assert.equal((await send(call, { host: 'unrelated.invalid' })).status, 403)
  assert.equal((await send(call, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await send(null, {}, 'GET')).status, 405)
  assert.equal((await send(call, {}, 'POST', '/other')).status, 404)
  assert.equal((await send('x'.repeat(300 * 1024))).status, 413)
  assert.equal((await send('{')).status, 400)
  const message = rpc(3, 'resources/read', { uri, _meta: metadata })
  const headers = { 'mcp-protocol-version': version, 'mcp-method': message.method, 'mcp-name': uri }
  assert.equal((await send(message, headers)).body.result.contents[0].text, html)
  assert.equal(
    (
      await send(message, {
        ...headers,
        'mcp-name': '=?base64?' + Buffer.from(uri).toString('base64') + '?=',
      })
    ).status,
    200,
  )
  for (const extra of [
    { 'mcp-name': 'other' },
    { 'mcp-method': 'tools/list' },
    { 'mcp-protocol-version': '2025-11-25' },
  ]) {
    const response = await send(message, { ...headers, ...extra })
    assert.equal(response.status, 400)
    assert.equal(response.body.error.code, -32020)
  }
})
