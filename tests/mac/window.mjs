// node tests/mac/window.mjs — native WKWebView smoke test. No Codex process, account, profile or real server.
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const tmp = await mkdtemp(join(tmpdir(), 'xutu-wk-fixture-'))
const dist = new URL('../../dist/', import.meta.url)
const mac = new URL('../../mac/', import.meta.url)
const project = { id: 'codex-' + 'a'.repeat(24), name: '虚构书展' }
const thread = {
  id: '00000000-0000-7000-8000-000000000001',
  title: '示例招贴',
  projectId: project.id,
  projectName: project.name,
  updatedAt: 1760000000,
}
const second = { id: 'fixture-b', name: '社区书屋' }
const other = {
  ...thread,
  id: '00000000-0000-7000-8000-000000000002',
  projectId: second.id,
  projectName: second.name,
  updatedAt: thread.updatedAt + 10,
}
const calls = []
const blocked = []
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname
  const send = (data) =>
    res
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(data))
  if (path.startsWith('/api/')) calls.push(path)
  if (req.method === 'GET' && path === '/api/status')
    return send({ name: 'threadmap', codex: true })
  if (req.method === 'POST' && path === '/api/codex/catalog') {
    req.resume()
    return send({ projects: [second, project], threads: [other, thread], grouping: 'projects' })
  }
  const file = path === '/' ? 'index.html' : path.slice(1)
  if (
    req.method === 'GET' &&
    /^(?:index\.html|mark\.svg|themes\/(?:(?:pine|night|prism|lake-(?:day|night))\.png|(?:ink|silk)-(?:pine|night|prism|paper)\.webp)|assets\/[\w.-]+\.(?:js|css|woff2|svg|png))$/.test(file)
  ) {
    const type = {
      html: 'text/html; charset=utf-8',
      js: 'text/javascript',
      css: 'text/css',
      svg: 'image/svg+xml',
      woff2: 'font/woff2',
      png: 'image/png',
      webp: 'image/webp',
    }[file.split('.').at(-1)]
    const body = await readFile(new URL(file, dist))
    return res
      .writeHead(200, {
        'Content-Type': type,
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      })
      .end(body)
  }
  if (path !== '/favicon.ico') blocked.push(path)
  res.writeHead(404).end('{}')
})
async function run(exe, args, env) {
  const cp = spawn(exe, args, { stdio: 'inherit', cwd: tmp, env, timeout: 60000 })
  const [status, signal] = await once(cp, 'close')
  assert.equal(status, 0, 'fixture failed with ' + status + ' ' + signal)
}
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const code = await readFile(new URL('Rules.swift', mac), 'utf8')
  assert(code.includes('http://127.0.0.1:43127'))
  // Compile the production window at a random loopback port. Omit main.swift and LocalServer.swift entirely.
  await writeFile(join(tmp, 'Rules.swift'), code.replace('http://127.0.0.1:43127', origin))
  const binary = join(tmp, 'WKSmoke')
  const home = join(tmp, 'home')
  await mkdir(home)
  const env = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: home,
    USERPROFILE: home,
    TMPDIR: tmp + '/',
    LANG: 'en_US.UTF-8',
    CFFIXED_USER_HOME: home,
  }
  await run(
    '/usr/bin/xcrun',
    [
      'swiftc',
      '-swift-version',
      '5',
      '-target',
      'arm64-apple-macosx13.0',
      '-module-cache-path',
      join(tmpdir(), 'xutu-swift-cache'),
      '-parse-as-library',
      'Rules.swift',
      new URL('Canvas.swift', mac).pathname,
      join(import.meta.dirname, 'Navigation.swift'),
      '-o',
      binary,
    ],
    env,
  )
  await run(binary, [], env)
  assert(calls.filter((route) => route === '/api/codex/catalog').length >= 2)
  assert.deepEqual(blocked, [])
  console.log('PASS mock HTTP only. No transcript requests.')
} finally {
  console.log('Local calls', calls, 'blocked', blocked)
  server.close()
  server.closeAllConnections()
  await rm(tmp, { recursive: true, force: true, maxRetries: 3 })
}
