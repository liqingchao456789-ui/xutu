// After npm run build: CHROMIUM=/path/to/chromium node tests/browser/catalog.mjs
// A temporary HTTP server supplies the built standalone UI and a synthetic
// catalog only. No production server, CLI, user profile or model is involved.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const dist = new URL('../../dist/', import.meta.url)
const output = await mkdtemp(join(tmpdir(), 'xutu-catalog-'))
const profile = join(output, 'profile')
console.log('Screenshots', output)

const projects = [
  { id: 'codex-' + 'a'.repeat(24), name: '社区书展' },
  { id: 'codex-' + 'b'.repeat(24), name: '社区书展' },
  { id: 'codex-' + 'c'.repeat(24), name: '新建空项目' },
  { id: 'codex-recent', name: '最近' },
]
const thread = (n, project, title) => ({
  id: '019f9400-0000-7000-8000-00000000000' + n,
  title,
  projectId: project.id,
  projectName: project.name,
  updatedAt: 1760000000 + n,
})
const first = thread(1, projects[0], '展签文案')
const second = thread(2, projects[1], '展签文案')
const recent = thread(3, projects[3], '夜校招募')
const later = thread(4, projects[0], '新增的街区地图')
const threads = [first, second, recent]
const calls = []
const bodies = []
const problems = []
let catalogGate
function transcript(id) {
  bodies.push(id)
  const entry = threads.find((t) => t.id === id)
  assert(entry, 'Unknown transcript requested')
  return {
    ...entry,
    busy: false,
    messages: [
      { role: 'user', content: '问题 ' + id },
      { role: 'assistant', content: '仅打开后可见 ' + id },
    ],
  }
}

async function serve(req, res) {
  const path = new URL(req.url, 'http://127.0.0.1').pathname
  const send = (data) =>
    res
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(data))
  if (req.method === 'GET') {
    if (path === '/api/status') return send({ name: 'threadmap', codex: true })
    const file = path === '/' ? 'index.html' : path.slice(1)
    assert(/^(?:index\.html|mark\.svg|themes\/(?:(?:pine|night|prism|lake-(?:day|night))\.png|(?:ink|silk)-(?:pine|night|prism|paper)\.webp)|assets\/[\w.-]+\.(?:js|css|woff2|svg|png))$/.test(file))
    const types = {
      html: 'text/html; charset=utf-8',
      js: 'text/javascript',
      css: 'text/css',
      svg: 'image/svg+xml',
      png: 'image/png',
      webp: 'image/webp',
      woff2: 'font/woff2',
    }
    const content = await readFile(new URL(file, dist))
    return res.writeHead(200, { 'Content-Type': types[file.split('.').at(-1)] }).end(content)
  }
  assert.equal(req.method, 'POST')
  const raw = []
  for await (const chunk of req) raw.push(chunk)
  const data = JSON.parse(Buffer.concat(raw).toString() || '{}')
  calls.push(path)
  if (path === '/api/codex/catalog') {
    if (catalogGate) await catalogGate.promise
    return send({ projects, threads, grouping: 'projects' })
  }
  if (path === '/api/codex/watch')
    return send({ threads: threads.filter((t) => data.ids.includes(t.id)) })
  if (path === '/api/codex/sync') return send({ thread: transcript(data.id) })
  if (path === '/api/codex/read') return send({ threads: data.ids.map(transcript) })
  throw Error('Unexpected API call ' + path)
}
const server = createServer((req, res) => {
  serve(req, res).catch((error) => {
    problems.push(req.url + ': ' + error.message)
    res.writeHead(404).end('{}')
  })
})
let context, page
const shot = (name) => page.screenshot({ path: join(output, name + '.png') })
const title = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first()
const card = (name) =>
  page.locator('[data-card]').filter({ has: page.getByRole('heading', { name, exact: true }) })
const catalogResponse = (timeout = 10000) =>
  page.waitForResponse((r) => r.url().endsWith('/api/codex/catalog') && r.status() === 200, {
    timeout,
  })

async function checkCanvas() {
  await card('夜校招募').waitFor()
  await card('新建空项目').waitFor()
  await card('展签文案').nth(1).waitFor()
  if (threads.includes(later)) await card(later.title).waitFor()
  assert.equal(await page.locator('[data-card][data-project-root=true]').count(), projects.length)
  assert.equal(await page.locator('[data-card]').count(), projects.length + threads.length)
  assert.equal(await card('展签文案').count(), 2)
  const empty = await card('新建空项目').getAttribute('data-owner')
  assert.equal(await page.locator('[data-card][data-owner="' + empty + '"]').count(), 1)
  const owners = await card('展签文案').evaluateAll((els) => els.map((n) => n.dataset.owner))
  assert.equal(new Set(owners).size, 2)
  const exhibitProjects = page.locator('[data-card][data-project-root=true]').filter({
    has: page.getByRole('heading', { name: /社区书展/ }),
  })
  const projectIds = await exhibitProjects.evaluateAll((els) => els.map((el) => el.dataset.owner))
  assert.deepEqual(projectIds.sort(), owners.sort())
  assert.equal(
    await card('最近').getAttribute('data-owner'),
    await card('夜校招募').getAttribute('data-owner'),
  )
  return page.locator('[data-card]').evaluateAll((els) => els.map((n) => n.dataset.card).sort())
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM,
    headless: true,
    viewport: { width: 1540, height: 970 },
    serviceWorkers: 'block',
    args: [
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ],
  })
  await context.route('**/*', (route) => {
    const url = route.request().url()
    if (new URL(url).origin === origin) return route.continue()
    problems.push('External request ' + url)
    return route.abort()
  })
  await context.routeWebSocket('**/*', (socket) => {
    problems.push('WebSocket ' + socket.url())
    socket.close()
  })
  page = context.pages()[0] || (await context.newPage())
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => problems.push(error.message))
  console.log('→ Discover same-name projects and chats, an empty project and recent chats')
  const url = origin + '/?codex=1&overlay=1'
  await Promise.all([catalogResponse(), page.goto(url)])
  const refresh = title('刷新 Codex 会话')
  const pause = page.getByText('暂停自动发现', { exact: true })
  await refresh.waitFor()
  await pause.waitFor()
  const initial = await checkCanvas()
  assert.deepEqual(bodies, [])
  await page.waitForTimeout(420)
  await shot('catalog')

  console.log('→ Discover one new chat by polling without reading transcripts')
  threads.push(later)
  await catalogResponse(35000)
  const updated = await checkCanvas()
  assert.deepEqual(
    updated.filter((id) => initial.includes(id)),
    initial,
  )
  await Promise.all([catalogResponse(), refresh.click()])
  assert.deepEqual(await checkCanvas(), updated)
  assert.deepEqual(bodies, [])
  await title('适应画布').click()
  await page.waitForTimeout(420)
  await shot('after-poll')

  console.log('→ Open only the matching thread of two identically named conversations')
  const owner = await card(later.title).getAttribute('data-owner')
  const target = page.locator('[data-owner="' + owner + '"]').filter({
    has: page.getByRole('heading', { name: first.title, exact: true }),
  })
  await target.dblclick()
  await page
    .locator('.drawer')
    .getByText('仅打开后可见 ' + first.id, { exact: true })
    .waitFor()
  assert.deepEqual([...new Set(bodies)], [first.id])
  await shot('opened')
  await title('关闭会话').click()
  await page.locator('.drawer').waitFor({ state: 'hidden' })

  console.log('→ Restore the saved canvas before the next catalog response is available')
  catalogGate = Promise.withResolvers()
  await page.reload({ waitUntil: 'domcontentloaded' })
  assert.deepEqual(await checkCanvas(), updated)
  assert.equal(
    await card(first.title)
      .filter({ hasText: '仅打开后可见 ' + first.id })
      .count(),
    1,
  )
  assert.equal(await card(second.title).filter({ hasText: '双击查看 Codex 原会话' }).count(), 1)
  await Promise.all([catalogResponse(), catalogGate.resolve()])
  assert.deepEqual(await checkCanvas(), updated)
  await pause.click()
  await pause.waitFor({ state: 'hidden' })
  await shot('restored')
  assert.deepEqual([...new Set(bodies)], [first.id])
  assert.deepEqual(problems, [])
  console.log('PASS: automatic catalog, stable identities, deferred transcript and cached restore')
} catch (error) {
  console.error('Calls, reads and problems', calls, bodies, problems)
  if (page) {
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(0, 1100),
    )
    await shot('failure').catch(() => {})
  }
  throw error
} finally {
  catalogGate?.resolve()
  await context?.close()
  server.closeAllConnections()
  server.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
