// Run with `node tests/browser/flows.mjs` while the local app is serving its built assets.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:43127'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const context = await browser.newContext({
  viewport: { width: 1440, height: 920 },
  acceptDownloads: true,
  serviceWorkers: 'block',
})
const page = await context.newPage()
page.setDefaultTimeout(4500)
const problems = []
page.on('pageerror', (e) => {
  problems.push('Page error: ' + e.message)
})
await context.route('**/*', async (route) => {
  const r = route.request()
  const url = new URL(r.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
  if (url.origin === base && r.method() === 'GET' && url.pathname === '/api/status')
    return route.fulfill({ status: 200, json: { name: 'threadmap', codex: false } })
  if (url.origin !== base || r.method() !== 'GET' || url.pathname.startsWith('/api/')) {
    problems.push('Unexpected request blocked: ' + r.method() + ' ' + url.pathname)
    return route.abort()
  }
  return route.continue()
})

const card = (id) => page.locator('[data-card="' + id + '"]')
const roots = page.locator('[data-card][data-project-root=true]')
const projectRoot = (name) => roots.filter({ has: page.locator('h2[title="' + name + '"]') })
const cardsOf = (project) => page.locator('[data-card][data-owner="' + project + '"]')
const ids = () => page.locator('[data-card]').evaluateAll((cards) => cards.map((n) => n.dataset.card))
const wires = () => page.locator('.react-flow__edge').evaluateAll((es) => es.map((e) => e.dataset.id))
const plus = (id) => card(id).locator('.react-flow__handle-right')
const title = (text) => page.getByTitle(text, { exact: true }).filter({ visible: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const sheet = page.getByRole('dialog')
async function closeDrawer() {
  await page.locator('.drawer .history').waitFor()
  assert.equal(await page.locator('.react-flow__node').count(), 0)
  await button('返回画布').click()
  await roots.first().waitFor()
  await page.locator('.drawer').waitFor({ state: 'detached' })
  await page.waitForTimeout(130)
}
const note = 'QA-325 每一段笔记都要能找回。'
const restored = '临时恢复项目 QA-325'
const imported = '本地导入结果 QA-325'
let phase = ''
function step(text) {
  phase = text
  console.log('→', phase)
}

async function frame() {
  if (await page.locator('.inherit-panel').isVisible()) await title('取消选择').click()
  await title('适应画布').click()
  // Wait for the SVG viewport and its handles to settle before mouse gestures.
  await page.waitForTimeout(350)
}

async function importData(name, json) {
  await title('导入、备份与设置').click()
  await button('导入对话或项目').click()
  await sheet.locator('input[type=file]').setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(json)),
  })
}

async function saved() {
  await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('.storage-error').count(), 0)
}

async function exportFile(canvas = false) {
  await saved()
  await title('导入、备份与设置').click()
  const download = page.waitForEvent('download')
  await button(canvas ? '导出整个画布' : '导出项目备份').click()
  const file = await download
  const stream = await file.createReadStream()
  const parts = []
  for await (const chunk of stream) parts.push(chunk)
  const backup = JSON.parse(Buffer.concat(parts).toString('utf8'))
  assert.equal(backup.type, canvas ? 'xutu-canvas' : 'xutu-project')
  assert.equal(backup.version, 1)
  assert(!('apiKey' in backup.data))
  return backup
}

// Recovery keeps the first project and moves a full copy below it. Compare
// each local layout, conversation and link after the ID remap, never by title alone.
function verifyRestore(original, copy) {
  const map = new Map()
  const ids = (data) => data.nodes.map((n) => n.id)
  const messages = (data) =>
    Object.values(data.conversations).flatMap((c) => c.messages.map((m) => m.id))
  assert.equal(copy.nodes.length, original.nodes.length)
  assert.equal(copy.edges.length, original.edges.length)
  assert.equal(Object.keys(copy.conversations).length, Object.keys(original.conversations).length)
  const root = (data) => data.nodes.find((n) => n.id === 'root')
  assert.equal(root(copy).data.topic, restored)
  const relative = (n, data) => [
    n.position.x - root(data).position.x,
    n.position.y - root(data).position.y,
  ]
  const oldNodes = new Set(ids(original))
  const oldMessages = new Set(messages(original))
  assert(
    messages(copy).every((id) => !oldMessages.has(id)),
    'Copied messages reused original IDs',
  )
  for (const n of original.nodes) {
    const [x, y] = relative(n, original)
    const found = copy.nodes.filter((c) => {
      const [cx, cy] = relative(c, copy)
      return Math.abs(cx - x) < 0.001 && Math.abs(cy - y) < 0.001
    })
    assert.equal(found.length, 1, 'Incorrect relative position for ' + n.id)
    const c = found[0]
    if (n.id !== 'root') assert(!oldNodes.has(c.id), 'Copied session reused an original ID')
    map.set(n.id, c.id)
    assert.deepEqual(c.data, n.id === 'root' ? { ...n.data, topic: restored } : n.data)
    const source = original.conversations[n.id]
    const target = copy.conversations[c.id]
    assert.equal(target.nodeId, c.id)
    const body = (chat) => chat.messages.map(({ id, ...fields }) => fields)
    assert.deepEqual(body(target), body(source))
  }
  assert.equal(new Set(map.values()).size, original.nodes.length)
  const edges = new Map()
  const oldEdges = new Set(original.edges.map((e) => e.id))
  for (const edge of original.edges) {
    const found = copy.edges.find(
      (e) => e.source === map.get(edge.source) && e.target === map.get(edge.target),
    )
    assert(found && !oldEdges.has(found.id), 'Copied link was lost or reused an original ID')
    assert.deepEqual(found.data, edge.data)
    edges.set(edge.id, found.id)
  }
  return { nodes: map, edges }
}

async function verifyCanvas(data) {
  const unique = (ids) => assert.equal(new Set(ids).size, ids.length, 'Duplicate IDs in whole canvas')
  unique(data.nodes.map((n) => n.id))
  unique(data.edges.map((e) => e.id))
  unique(Object.values(data.conversations).flatMap((c) => c.messages.map((m) => m.id)))
  await page.waitForFunction(
    (n) => document.querySelectorAll('.react-flow__edge').length === n,
    data.edges.length,
  )
  assert.deepEqual(data.nodes.map((n) => n.id).sort(), (await ids()).sort())
  assert.deepEqual(data.edges.map((e) => e.id).sort(), (await wires()).sort())
  const projects = data.nodes.filter((n) => n.data.projectRoot)
  assert.equal(projects.length, 2)
  unique(projects.map((n) => n.data.projectId))
  const owners = new Map(data.nodes.map((n) => [n.id, n.data.projectId]))
  for (const e of data.edges)
    assert.equal(owners.get(e.source), owners.get(e.target), 'Unexpected cross-project link')
  for (const n of data.nodes) assert.equal(await card(n.id).getAttribute('data-owner'), n.data.projectId)
}

async function find(term) {
  await page.keyboard.press('Control+k')
  const query = page.getByLabel('搜索会话', { exact: true })
  await query.fill(term)
  await page.locator('.result').filter({ hasText: term }).first().waitFor()
  await query.press('Enter')
  await page.locator('.message.found').filter({ hasText: term }).waitFor()
}

async function center(locator) {
  const box = await locator.boundingBox()
  assert(box)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function clickWire(id) {
  const path = page.locator('.react-flow__edge[data-id="' + id + '"] .react-flow__edge-path')
  const point = await path.evaluate((p) => {
    for (const fraction of [0.5, 0.38, 0.62, 0.25, 0.75, 0.15, 0.85, 0.1, 0.9]) {
      const pt = p.getPointAtLength(p.getTotalLength() * fraction).matrixTransform(p.getScreenCTM())
      const edge = document.elementFromPoint(pt.x, pt.y)?.closest('.react-flow__edge')
      if (edge === p.closest('.react-flow__edge')) return { x: pt.x, y: pt.y }
    }
  })
  assert(point, 'Edge midpoint is not clickable')
  await page.mouse.click(point.x, point.y)
  await sheet.getByText('上下文继承', { exact: true }).waitFor()
}

try {
  step('Load demo and find text inside an existing conversation')
  await page.goto(base)
  await card('plan').waitFor()
  assert.equal(await roots.count(), 1)
  const originalRoot = await roots.getAttribute('data-card')
  const originalOwner = await roots.getAttribute('data-owner')
  const originalName = await roots.locator('h2').textContent()
  assert.deepEqual((await ids()).sort(), ['local', 'plan', originalRoot, 'stay', 'taste', 'walk'].sort())
  assert.match(await title('模型设置').innerText(), /本地笔记/)
  // Accept either demo while assets are rebuilt.
  const term = originalName.includes('京都') ? '水路阁' : '共同来源'
  await find(term)
  await closeDrawer()
  const current = await page.locator('.react-flow__node.current [data-card]').getAttribute('data-card')
  assert(['walk', 'plan'].includes(current))

  step('Click + on an existing session and enter a local note')
  await frame()
  const existing = await ids()
  await card('stay').hover()
  await plus('stay').click()
  await page.getByLabel('消息内容').waitFor()
  await page.getByLabel('消息内容').fill(note)
  await button('记录').click()
  await page.locator('.message').filter({ hasText: note }).waitFor()
  await title('预览实际发送的上下文').click()
  await sheet.getByText(/包含 2 个上游来源/).waitFor()
  assert((await sheet.innerText()).includes(note))
  await sheet.getByTitle('关闭', { exact: true }).click()
  await closeDrawer()
  const children = (await ids()).filter((id) => !existing.includes(id))
  assert.equal(children.length, 1)
  const child = children[0]

  step('Reload and verify browser storage and the new node')
  await saved()
  await page.reload()
  await card(child).waitFor()
  assert((await card(child).innerText()).includes('QA-325'))
  await find('QA-325')
  await closeDrawer()

  step('Shift-select two nodes to merge, and check shared root is counted once')
  await frame()
  const beforeMerge = await ids()
  await card('stay').click({ modifiers: ['Shift'] })
  await card('walk').click({ modifiers: ['Shift'] })
  await button('合并到新会话').click()
  await title('预览实际发送的上下文').click()
  await sheet.getByText(/包含 3 个上游来源/).waitFor()
  await sheet.getByTitle('关闭', { exact: true }).click()
  await closeDrawer()
  const merged = (await ids()).filter((id) => !beforeMerge.includes(id))
  assert.equal(merged.length, 1)

  step('Drag a source handle to an existing card body and edit the new edge')
  await frame()
  const originalEdges = await wires()
  await card('taste').hover()
  const source = await center(plus('taste'))
  const dest = await center(card('plan'))
  await page.mouse.move(source.x, source.y)
  await page.mouse.down()
  await page.mouse.move(dest.x, dest.y, { steps: 22 })
  await page.mouse.up()
  await page.waitForFunction(
    (n) => document.querySelectorAll('.react-flow__edge').length === n,
    originalEdges.length + 1,
  )
  const added = (await wires()).filter((id) => !originalEdges.includes(id))
  assert.equal(added.length, 1)
  assert.equal((await ids()).length, beforeMerge.length + 1)
  await clickWire(added[0])
  await button('仅关联').click()
  await button('保存').click()
  await button('仅关联').waitFor()
  await saved()

  step('Export JSON and verify node IDs, edges, mode and note payloads')
  const backup = await exportFile()
  assert.deepEqual(
    backup.data.nodes.map((n) => n.id).sort(),
    (await ids()).map((id) => (id === originalRoot ? 'root' : id)).sort(),
  )
  assert.deepEqual(backup.data.edges.map((e) => e.id).sort(), (await wires()).sort())
  assert(!('apiKey' in backup.data))
  assert.equal(backup.data.conversations[child].messages[0].content, note)
  assert(backup.data.edges.some((e) => e.source === 'stay' && e.target === child))
  assert.deepEqual(
    backup.data.edges
      .filter((e) => e.target === merged[0])
      .map((e) => e.source)
      .sort(),
    ['stay', 'walk'],
  )
  assert(
    backup.data.edges.some(
      (e) =>
        e.id === added[0] && e.data.mode === 'reference' && e.source === 'taste' && e.target === 'plan',
    ),
  )

  step('Restore as a new project, reload and check the stored edge')
  await importData('backup.json', backup)
  await sheet.getByPlaceholder('输入项目名称').fill(restored)
  await button('恢复为新项目').click()
  await projectRoot(restored).waitFor()
  const restoredRoot = await projectRoot(restored).getAttribute('data-card')
  const restoredOwner = await projectRoot(restored).getAttribute('data-owner')
  assert(restoredOwner && restoredOwner !== originalOwner)
  assert(restoredRoot && restoredRoot !== originalRoot)
  assert.equal(await roots.count(), 2)
  await saved()
  await page.reload()
  await projectRoot(restored).waitFor()
  await projectRoot(originalName).waitFor()
  await card(child).waitFor()
  assert.equal(await page.locator('header .title-btn span').textContent(), restored)
  const copy = (await exportFile()).data
  const remap = verifyRestore(backup.data, copy)
  const canvas = (await exportFile(true)).data
  await verifyCanvas(canvas)
  assert.equal(canvas.nodes.length, 2 * backup.data.nodes.length)
  assert.equal(canvas.edges.length, 2 * backup.data.edges.length)
  const copyChild = remap.nodes.get(child)
  assert.equal(await card(copyChild).getAttribute('data-owner'), restoredOwner)
  assert((await card(copyChild).textContent()).includes('QA-325'))
  await page.locator('header .title-btn').click()
  await page.locator('header .project-list').getByText(restored, { exact: true }).click()
  await page.waitForTimeout(400)
  const restoredEdge = remap.edges.get(added[0])
  await clickWire(restoredEdge)
  assert.equal(await sheet.locator('.modes .on').textContent(), '仅关联')
  await sheet.getByRole('button', { name: '断开连线', exact: true }).click()
  await page.waitForFunction(
    (n) => document.querySelectorAll('.react-flow__edge').length === n,
    canvas.edges.length - 1,
  )
  assert((await wires()).includes(added[0]), 'Original reference was deleted instead of its copy')
  assert(!(await wires()).includes(restoredEdge))
  const changed = (await exportFile()).data
  assert.deepEqual(
    changed.edges,
    copy.edges.filter((e) => e.id !== restoredEdge),
  )

  step('Import a synthetic ChatGPT JSON branch and find only its active reply')
  await importData('conversations.json', [
    {
      title: '外部导入测试',
      current_node: 'keep',
      mapping: {
        begin: {
          parent: null,
          message: { author: { role: 'user' }, content: { parts: ['这是一个测试问题'] } },
        },
        keep: {
          parent: 'begin',
          message: { author: { role: 'assistant' }, content: { parts: [imported] } },
        },
        exclude: {
          parent: 'begin',
          message: { author: { role: 'assistant' }, content: { parts: ['此分支应被排除'] } },
        },
      },
    },
  ])
  await button('导入 1 段会话').click()
  await sheet.waitFor({ state: 'detached' })
  await find(imported)
  assert(!(await page.locator('.history').innerText()).includes('此分支应被排除'))
  await closeDrawer()
  await saved()
  await page.reload()
  await projectRoot(restored).waitFor()
  assert.equal(await cardsOf(restoredOwner).count(), beforeMerge.length + 2)
  assert.equal(await cardsOf(originalOwner).count(), backup.data.nodes.length)
  assert.equal(await cardsOf(restoredOwner).filter({ hasText: '外部导入测试' }).count(), 1)
  await find(imported)
  step('Preview specific selected messages, a manual summary and a fixed snapshot')
  await title('创建分支').click()
  await page.getByLabel('消息内容').fill('QA-325 下游消息')
  await button('记录').click()
  const childSource = async () => {
    await page.locator('.context-panel').getByTitle('管理来源', { exact: true }).click()
    await sheet.locator('.source-menu button').filter({ hasText: '外部导入测试' }).click()
    await sheet.getByText('上下文继承', { exact: true }).waitFor()
  }
  const preview = async () => {
    await title('预览实际发送的上下文').click()
    const content = await sheet.innerText()
    await sheet.getByTitle('关闭', { exact: true }).click()
    return content
  }
  await childSource()
  await sheet.getByRole('button', { name: '指定消息', exact: true }).click()
  await sheet.locator('label').filter({ hasText: imported }).getByRole('checkbox').check()
  await sheet.getByRole('button', { name: '保存', exact: true }).click()
  const selected = await preview()
  assert(selected.includes(imported) && !selected.includes('这是一个测试问题'))
  await childSource()
  await sheet.getByRole('button', { name: '手写摘要', exact: true }).click()
  await sheet.locator('textarea').fill('QA-325 简要结论')
  await sheet.getByRole('button', { name: '保存', exact: true }).click()
  const summary = await preview()
  assert(summary.includes('QA-325 简要结论') && !summary.includes(imported))
  await childSource()
  await sheet.getByRole('button', { name: '固定快照', exact: true }).click()
  await sheet.getByRole('button', { name: '保存', exact: true }).click()
  const frozen = await preview()
  assert(frozen.includes(imported) && frozen.includes('这是一个测试问题'))
  await closeDrawer()
  await find(imported)
  await page.getByLabel('消息内容').fill('QA-325 快照之后')
  await button('记录').click()
  await closeDrawer()
  await find('QA-325 下游消息')
  assert.equal(await preview(), frozen)
  await closeDrawer()
  const finalCanvas = (await exportFile(true)).data
  await verifyCanvas(finalCanvas)
  await page.locator('header .title-btn').click()
  await page.locator('header .project-list').getByText(originalName, { exact: true }).click()
  assert.deepEqual(
    await exportFile(),
    backup,
    'Changes to the restored project also changed the original',
  )
  assert.deepEqual(problems, [])
  console.log(
    'PASS — search, local note, branch, merge, drag, all edge modes, persistence, backup restore and ChatGPT import',
  )
} catch (error) {
  console.error('FAILED:', phase, problems)
  console.error((await page.locator('body').innerText()).slice(-1200))
  throw error
} finally {
  await context.close()
  await browser.close()
}
