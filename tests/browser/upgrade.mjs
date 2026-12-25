// node tests/browser/upgrade.mjs — seed a clean temporary browser before loading the app.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:43127'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const context = await browser.newContext({
  viewport: { width: 1536, height: 950 },
  serviceWorkers: 'block',
  acceptDownloads: true,
})
const problems = []
await context.route('**/*', (route) => {
  const req = route.request(),
    url = new URL(req.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
  if (url.origin === base && req.method() === 'GET') {
    if (url.pathname === '/seed-v1')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>QA</title>' })
    if (url.pathname === '/api/status')
      return route.fulfill({ json: { name: 'threadmap', codex: false } })
    if (!url.pathname.startsWith('/api/')) return route.continue()
  }
  problems.push('Blocked ' + req.method() + ' ' + url.pathname)
  return route.abort()
})
const page = await context.newPage()
page.setDefaultTimeout(6000)
page.on('pageerror', (error) => problems.push(error.message))
const sheet = page.getByRole('dialog')
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
const title = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first()
const card = (id) => page.locator('[data-card="' + id + '"]')
const row = (id) => page.locator('[data-tree-project="' + id + '"]')
const wire = (from, to) =>
  page.locator('.react-flow__edge[aria-label="Edge from ' + from + ' to ' + to + '"]')
let phase = ''
const step = (s) => {
  phase = s
  console.log('→', s)
}

// Only the project key, text, and updated time differ. Each legacy project had
// its own namespace for node IDs, edge IDs, and IDs referenced by selected edges.
function legacy(tag, updated) {
  const name = '迁移测试 ' + tag
  const node = (id, x, topic) => ({
    id,
    type: 'chat',
    position: { x, y: 0 },
    style: { width: 260, height: 148 },
    data: { topic, created: 100, ...(id === 'root' ? { icon: 'root', brief: 'BRIEF_' + tag } : {}) },
  })
  const edge = (id, source, target, data) => ({
    id,
    source,
    target,
    type: 'topic',
    sourceHandle: 'right',
    targetHandle: 'left',
    data: { label: '', ...data },
  })
  const chat = (nodeId, messages) => ({ nodeId, messages, isStreaming: false })
  return {
    id: 'old-' + tag,
    name,
    example: false,
    updated,
    data: {
      nodes: [
        node('root', 0, name),
        node('source', 360, '资料 ' + tag),
        node('target', 720, '结论 ' + tag),
      ],
      edges: [
        edge('base', 'root', 'source', { mode: 'full' }),
        edge('excerpt', 'source', 'target', { mode: 'selected', messageIds: ['m2'] }),
      ],
      conversations: {
        root: chat('root', []),
        source: chat('source', [
          { id: 'm1', role: 'user', content: 'OMITTED_' + tag, timestamp: 101 },
          { id: 'm2', role: 'assistant', content: 'CHOSEN_' + tag, timestamp: 102 },
        ]),
        target: chat('target', [{ id: 'm3', role: 'user', content: 'HISTORY_' + tag, timestamp: 103 }]),
      },
    },
  }
}
const a = legacy('ALPHA', 300),
  b = legacy('BETA', 400)
async function seed() {
  // A synthetic same-origin document keeps IndexedDB setup separate from app boot.
  await page.goto(base + '/seed-v1')
  await page.evaluate(
    (rows) =>
      new Promise((resolve, reject) => {
        localStorage.setItem('xutu.active', rows[0].id)
        const req = indexedDB.open('xutu.db', 1)
        req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' })
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('projects', 'readwrite')
          tx.onabort = () => reject(tx.error)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          for (const project of rows) tx.objectStore('projects').add(project)
        }
      }),
    [a, b],
  )
}
async function saved() {
  await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('.storage-error').count(), 0)
}
async function fit() {
  if (await title('取消选择').isVisible()) await title('取消选择').click()
  await title('适应画布').click()
  await page.waitForTimeout(420)
}
async function ready(count) {
  await page.waitForFunction(
    (n) => document.querySelectorAll('[data-project-root="true"]').length === n,
    count,
  )
  await fit()
  await saved()
}
async function backup(single = false) {
  await saved()
  await title('导入、备份与设置').click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button(single ? '导出项目备份' : '导出整个画布', page.locator('.dropdown')).click(),
  ])
  const chunks = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk)
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  assert.equal(result.type, single ? 'xutu-project' : 'xutu-canvas')
  assert.equal(result.version, 1)
  if (await page.locator('.dropdown').isVisible()) await title('导入、备份与设置').click()
  return result
}
async function activate(id) {
  if (await title('取消选择').isVisible()) await title('取消选择').click()
  const folder = row(id).locator('.nav-folder')
  if ((await folder.getAttribute('aria-current')) !== 'true') await folder.click()
  await row(id).locator('.nav-folder[aria-current="true"]').waitFor()
  await page.waitForTimeout(340)
}
function unique(rows, kind) {
  assert(
    rows.every((item) => item.id),
    kind + ' without ID',
  )
  assert.equal(new Set(rows.map((item) => item.id)).size, rows.length, 'Duplicate ' + kind + ' ID')
}
// Compare semantic relationships while allowing every ID in a restored copy to change.
function checkProject(data, fixture, id) {
  const nodes = data.nodes.filter((n) => id === undefined || n.data.projectId === id)
  assert.equal(nodes.length, 3)
  const [root, source, target] = fixture.data.nodes.map((original) => {
    const matches = nodes.filter((n) => n.data.topic === original.data.topic)
    assert.equal(matches.length, 1, 'Unexpected project member: ' + original.data.topic)
    const node = matches[0]
    assert.equal(id === undefined ? node.id === 'root' : !!node.data.projectRoot, original.id === 'root')
    const chat = data.conversations[node.id]
    if (!chat && original.id === 'root') return node
    assert.equal(chat?.nodeId, node.id)
    const omitId = ({ id, ...m }) => m
    assert.deepEqual(
      chat.messages.map(omitId),
      fixture.data.conversations[original.id].messages.map(omitId),
    )
    return node
  })
  const inside = data.edges.filter(
    (e) => nodes.some((n) => n.id === e.source) && nodes.some((n) => n.id === e.target),
  )
  assert.equal(inside.length, 2)
  assert(inside.some((e) => e.source === root.id && e.target === source.id && e.data.mode === 'full'))
  const selected = inside.find((e) => e.source === source.id && e.target === target.id)
  assert.equal(selected?.data.mode, 'selected')
  assert.deepEqual(selected.data.messageIds, [data.conversations[source.id].messages[1].id])
  return { root: root.id, source: source.id, target: target.id }
}
function checkCanvas({ data, folded }, projects, cross) {
  const { nodes, edges, conversations } = data
  unique(nodes, 'node')
  unique(edges, 'edge')
  unique(
    Object.values(conversations).flatMap((c) => c.messages),
    'message',
  )
  assert.equal(nodes.length, projects.length * 3)
  assert.equal(edges.length, projects.length * 2 + cross.length)
  assert(
    Object.keys(conversations).every((key) => nodes.some((n) => n.id === key)),
    'Orphan chat',
  )
  const roots = nodes.filter((n) => n.data.projectRoot)
  assert.deepEqual(roots.map((n) => n.data.projectId).sort(), projects.map(([id]) => id).sort())
  for (const [id, fixture] of projects) checkProject(data, fixture, id)
  for (const [from, to] of cross)
    assert(
      edges.some((e) => e.source === from && e.target === to),
      'Lost cross-project edge',
    )
  assert(folded.every((id) => projects.some(([p]) => p === id)))
}
async function preview(id, tag, linked = false) {
  await fit()
  await card(id).dblclick()
  await page.locator('.drawer').waitFor()
  await title('预览实际发送的上下文').click()
  const prompts = sheet.locator('.prompt pre')
  await prompts.first().waitFor()
  const text = (await prompts.allTextContents()).join('\n')
  for (const value of ['ALPHA', 'BETA']) {
    const foreignSource = linked && value === 'BETA'
    assert.equal(text.includes('CHOSEN_' + value), value === tag || foreignSource, text)
    assert.equal(text.includes('OMITTED_' + value), foreignSource, text)
    assert.equal(text.includes('HISTORY_' + value), value === tag, text)
  }
  await sheet.getByTitle('关闭', { exact: true }).click()
  await button('返回画布').click()
  await card(id).waitFor()
}
async function connect(from, to) {
  await fit()
  const point = async (locator) => {
    const box = await locator.boundingBox()
    assert(box)
    return [box.x + box.width / 2, box.y + box.height / 2]
  }
  await card(from).hover()
  await page.mouse.move(...(await point(card(from).locator('.react-flow__handle-right'))))
  await page.mouse.down()
  await page.mouse.move(...(await point(card(to))), { steps: 26 })
  await page.locator('.link-hint').filter({ hasText: '松开连接' }).waitFor()
  await page.mouse.up()
  await wire(from, to).waitFor({ state: 'attached' })
  await saved()
}

try {
  step('Migrate two v1 projects with colliding node, edge and message IDs')
  await seed()
  await page.goto(base)
  await ready(2)
  await row(a.id).locator('.nav-folder[aria-current="true"]').waitFor()
  assert.equal(
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const r = indexedDB.open('xutu.db')
          r.onerror = () => reject(r.error)
          r.onsuccess = () => {
            const db = r.result
            resolve(db.version)
            db.close()
          }
        }),
    ),
    2,
  )
  const initial = await backup()
  const originals = [
    [a.id, a],
    [b.id, b],
  ]
  checkCanvas(initial, originals, [])
  assert.deepEqual(initial.folded, [])
  const A = checkProject(initial.data, a, a.id),
    B = checkProject(initial.data, b, b.id)
  await page.waitForFunction(() => document.querySelectorAll('[data-card]').length === 6)
  for (const n of initial.data.nodes) {
    const heading = n.data.projectRoot ? 'h2' : 'h3'
    assert.equal((await card(n.id).locator(heading).textContent()).trim(), n.data.topic)
  }
  await preview(A.target, 'ALPHA')
  await preview(B.target, 'BETA')
  await saved()
  await page.reload()
  await ready(2)
  assert.deepEqual(await backup(), initial, 'Reopening v2 ran the migration twice or changed IDs')

  step('Connect B to A, check isolated project export and preserve the folded source')
  await connect(B.source, A.target)
  await preview(A.target, 'ALPHA', true)
  await activate(b.id)
  const single = await backup(true)
  checkProject(single.data, b)
  assert.equal(single.data.edges.length, 2)
  assert(!JSON.stringify(single).includes('ALPHA'))
  await fit()
  await card(B.root).locator('.fold-project[aria-expanded="true"]').click()
  await card(B.source).waitFor({ state: 'detached' })
  const full = await backup()
  const originalLink = [B.source, A.target]
  checkCanvas(full, originals, [originalLink])
  assert.deepEqual(full.folded, [b.id])

  step('Import the entire backup into the same canvas, forcing every identifier to collide again')
  await title('导入、备份与设置').click()
  await page.locator('.dropdown button').filter({ hasText: /导入/ }).first().click()
  await sheet.locator('input[type=file]').setInputFiles({
    name: 'legacy-canvas.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(full)),
  })
  await button('添加到画布', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
  await ready(4)
  const merged = await backup()
  const cloneId = (fixture) => {
    const copies = merged.data.nodes.filter(
      (n) => n.data.projectRoot && n.data.topic === fixture.name && n.data.projectId !== fixture.id,
    )
    assert.equal(copies.length, 1)
    return copies[0].data.projectId
  }
  const copyA = cloneId(a),
    copyB = cloneId(b)
  const A2 = checkProject(merged.data, a, copyA),
    B2 = checkProject(merged.data, b, copyB)
  const copiedLink = [B2.source, A2.target]
  const copies = [
    [copyA, a],
    [copyB, b],
  ]
  checkCanvas(merged, [...originals, ...copies], [originalLink, copiedLink])
  assert.deepEqual([...merged.folded].sort(), [b.id, copyB].sort())
  for (const group of [B, B2]) {
    await card(group.root).locator('.fold-project[aria-expanded="false"]').waitFor()
    assert.equal(await card(group.source).count(), 0)
  }
  await preview(A2.target, 'ALPHA', true)

  step('Delete only the original B even though a same-name copy exists')
  await activate(b.id)
  await title('切换项目').click()
  await button('编辑当前项目').click()
  assert.equal(await sheet.locator('input[type=text]').first().inputValue(), b.name)
  await button('删除项目', sheet).click()
  await button('确认删除', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
  await row(b.id).waitFor({ state: 'detached' })
  await ready(3)
  const remaining = await backup()
  checkCanvas(remaining, [[a.id, a], ...copies], [copiedLink])
  assert.deepEqual(remaining.folded, [copyB])
  const deleted = new Set(Object.values(B))
  assert.deepEqual(
    remaining.data.nodes,
    merged.data.nodes.filter((n) => !deleted.has(n.id)),
  )
  assert.deepEqual(
    remaining.data.edges,
    merged.data.edges.filter((e) => !deleted.has(e.source) && !deleted.has(e.target)),
  )
  assert.deepEqual(
    remaining.data.conversations,
    Object.fromEntries(Object.entries(merged.data.conversations).filter(([key]) => !deleted.has(key))),
  )
  await page.reload()
  await ready(3)
  assert.deepEqual(
    await backup(),
    remaining,
    'Deleted project or obsolete links reappeared after reload',
  )
  await preview(A.target, 'ALPHA')
  await preview(A2.target, 'ALPHA', true)
  assert.deepEqual(problems, [])
  console.log(
    'PASS: v1 → v2 migration, selected messages, full and single backups, reimport, isolated deletion and reload',
  )
} catch (error) {
  console.error('FAIL: ' + phase, problems)
  console.error((await page.locator('body').innerText()).slice(-1100))
  throw error
} finally {
  await context.close()
  await browser.close()
}
