// Run manually with node tests/browser/multi.mjs. Only the app's local static files are loaded.
// The mock never reflects inherited data into an answer, so later negative checks are meaningful.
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
const requests = [],
  problems = []
await context.route('**/*', (route) => {
  const req = route.request()
  const u = new URL(req.url())
  if (u.protocol === 'blob:' || u.protocol === 'data:') return route.continue()
  if (u.origin === base && req.method() === 'POST' && u.pathname === '/api/chat') {
    requests.push(req.postDataJSON())
    return route.fulfill({ json: { content: '模拟答复编号 ' + requests.length + '。' } })
  }
  if (u.origin === base && req.method() === 'GET') {
    if (u.pathname === '/api/status') return route.fulfill({ json: { name: 'threadmap', codex: false } })
    if (!u.pathname.startsWith('/api/')) return route.continue()
  }
  problems.push('Blocked ' + req.method() + ' ' + u.pathname)
  return route.abort()
})
const page = await context.newPage()
page.setDefaultTimeout(5000)
page.on('pageerror', (err) => problems.push(err.message))
const importedName = 'QA-806 项目乙'
const receivingTitle = 'QA-806 接收会话'
const downstreamTitle = 'QA-806 末端会话'
const sourceToken = 'SOURCE_STAY_806'
const updateToken = 'SOURCE_UPDATE_806'
const siblingToken = 'UNRELATED_WALK_806'
const ownBrief = 'TARGET_PROJECT_806'
const ownHistory = 'LOCAL_AA_806'
const descendantHistory = 'LOCAL_BB_806'
const mockEndpoint = 'https://qa-only.invalid/v1'
const fixture = {
  type: 'xutu-project',
  version: 1,
  data: {
    nodes: [
      {
        id: 'root',
        type: 'chat',
        position: { x: 0, y: 0 },
        data: { topic: importedName, brief: ownBrief },
      },
      { id: 'AA', type: 'chat', position: { x: 360, y: 0 }, data: { topic: receivingTitle } },
      { id: 'BB', type: 'chat', position: { x: 720, y: 0 }, data: { topic: downstreamTitle } },
    ],
    edges: [
      {
        id: 'T806_root_AA',
        source: 'root',
        target: 'AA',
        type: 'topic',
        data: { label: '', mode: 'full' },
      },
      { id: 'T806_AA_BB', source: 'AA', target: 'BB', type: 'topic', data: { label: '', mode: 'full' } },
    ],
    conversations: {
      AA: {
        nodeId: 'AA',
        messages: [{ id: 'AA_806_01', timestamp: 123, role: 'user', content: ownHistory }],
      },
      BB: {
        nodeId: 'BB',
        messages: [{ id: 'BB_806_01', timestamp: 456, role: 'user', content: descendantHistory }],
      },
    },
  },
}
const card = (id) => page.locator('[data-card="' + id + '"]')
const roots = page.locator('[data-project-root="true"]')
const rootNamed = (name) => roots.filter({ has: page.locator('h2').filter({ hasText: name }) })
const sheet = page.getByRole('dialog')
const panel = page.locator('.inherit-panel')
const drawer = page.locator('.drawer')
const draft = drawer.getByLabel('消息内容', { exact: true })
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
const title = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first()
const edge = (source, target) =>
  page.locator('.react-flow__edge[aria-label="Edge from ' + source + ' to ' + target + '"]')
const edges = page.locator('.react-flow__edge')
let phase = '',
  firstName = '',
  stayTitle = '',
  firstBrief = '',
  aa = '',
  bb = '',
  secondRoot = ''
const log = (name) => {
  phase = name
  console.log('→', name)
}

async function settle() {
  await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('.storage-error').count(), 0)
}
async function closePanel() {
  if (await panel.isVisible()) await panel.getByTitle('取消选择').click()
}
async function fit() {
  await closePanel()
  await title('适应画布').click()
  await page.waitForTimeout(420)
}
async function select(id) {
  await closePanel()
  const name = await card(id).locator('h3').textContent()
  await card(id).click()
  await panel.locator('.inspect-head b').filter({ hasText: name }).waitFor()
}
async function back() {
  await button('返回画布').click()
  await drawer.waitFor({ state: 'detached' })
  await card('root').waitFor()
  await page.waitForTimeout(220)
  await closePanel()
  await settle()
}
async function addNote(id, text) {
  await select(id)
  await button('进入对话', panel).click()
  await draft.fill(text)
  await button('记录', drawer).click()
  await drawer.locator('.message').filter({ hasText: text }).waitFor()
  await back()
}
async function configureMock() {
  await page.locator('header').getByTitle('模型设置').click()
  await button('兼容 API', sheet).click()
  await sheet.locator('input[type=url]').fill(mockEndpoint)
  await sheet.locator('input[type=text]').fill('multi-test')
  await button('保存设置', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
}
async function importSecond() {
  await title('导入、备份与设置').click()
  await page.locator('.dropdown button').filter({ hasText: /导入/ }).first().click()
  await sheet.locator('input[type=file]').setInputFiles({
    name: 'qa-project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await sheet
    .getByRole('button')
    .filter({ hasText: /恢复为新项目|恢复项目|导入为新项目/ })
    .first()
    .click()
  await sheet.waitFor({ state: 'hidden' })
  await rootNamed(importedName).waitFor()
  await rootNamed(firstName).waitFor()
  assert.equal(await roots.count(), 2)
  await fit()
  const idFor = async (text) => {
    const node = page
      .locator('[data-card]')
      .filter({ has: page.locator('h3').filter({ hasText: text }) })
    await node.waitFor()
    return node.getAttribute('data-card')
  }
  aa = await idFor(receivingTitle)
  bb = await idFor(downstreamTitle)
  secondRoot = await rootNamed(importedName).getAttribute('data-card')
  assert(aa && bb && secondRoot && secondRoot !== 'root' && aa !== bb)
  await edge(secondRoot, aa).waitFor({ state: 'attached' })
  await edge(aa, bb).waitFor({ state: 'attached' })
  await edge('root', 'stay').waitFor({ state: 'attached' })
}
async function center(el) {
  const b = await el.boundingBox()
  assert(b)
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
async function drag(from, to, invalid = false) {
  await fit()
  const count = await edges.count()
  await card(from).hover()
  const src = await center(card(from).locator('.react-flow__handle-right'))
  const dst = await center(card(to))
  await page.mouse.move(src.x, src.y)
  await page.mouse.down()
  await page.mouse.move(dst.x, dst.y, { steps: 24 })
  const hint = page.locator('.link-hint')
  await hint.waitFor()
  assert.match(await hint.innerText(), invalid ? /循环/ : /松开连接/)
  await page.mouse.up()
  await hint.waitFor({ state: 'hidden' })
  if (invalid) {
    await page.waitForTimeout(160)
    assert.equal(await edge(from, to).count(), 0, 'Cross-project cycle was accepted')
  } else await edge(from, to).waitFor({ state: 'attached' })
  assert.equal(await edges.count(), count + (invalid ? 0 : 1))
  assert(!(await sheet.isVisible()))
  await settle()
}
async function toggleLink(expected) {
  await select(aa)
  const toggle = panel.getByRole('switch').filter({ visible: true })
  const wire = panel
    .locator('[role=switch]')
    .filter({ visible: true })
    .and(panel.getByRole('switch', { name: new RegExp(stayTitle) }))
  assert((await toggle.count()) >= 2)
  assert.equal(await wire.getAttribute('aria-checked'), String(expected))
  await wire.click()
  assert.equal(await wire.getAttribute('aria-checked'), String(!expected))
  await closePanel()
  await settle()
}
async function foldSource(folded) {
  await fit()
  const arrow = rootNamed(firstName).locator('.fold-project')
  assert.equal(await arrow.getAttribute('aria-expanded'), String(folded))
  await arrow.click()
  await card('stay').waitFor({ state: folded ? 'detached' : 'visible' })
  await rootNamed(firstName)
    .locator('.fold-project[aria-expanded="' + !folded + '"]')
    .waitFor()
  assert.equal(
    await rootNamed(importedName).locator('.fold-project').getAttribute('aria-expanded'),
    'true',
  )
  await card(aa).waitFor()
  await card(bb).waitFor()
  await fit()
}
async function reload() {
  await settle()
  await page.reload()
  await rootNamed(firstName).waitFor()
  await rootNamed(importedName).waitFor()
  await card(aa).waitFor()
  await fit()
}
async function submit(id, { linked, updated = false, localOnly = false, prompt }) {
  await select(id)
  await button('进入对话', panel).click()
  const number = requests.length + 1
  const text = prompt || '第 ' + number + ' 次模拟提问'
  await draft.fill(text)
  await title('预览实际发送的上下文').click()
  const pre = sheet.locator('.prompt pre')
  await pre.first().waitFor()
  const preview = await pre.allTextContents()
  await sheet.getByTitle('关闭', { exact: true }).click()
  await button('发送', drawer).click()
  await drawer
    .locator('.message')
    .filter({ hasText: '模拟答复编号 ' + number + '。' })
    .waitFor()
  assert.equal(requests.length, number)
  const body = requests.at(-1)
  assert.equal(body.endpoint, mockEndpoint)
  assert.equal(body.model, 'multi-test')
  assert.deepEqual(
    body.messages.map((m) => m.content),
    preview,
    'The preview and outgoing prompt differ',
  )
  assert.deepEqual(body.messages.at(-1), { role: 'user', content: text })
  const sent = preview.join('\n')
  const matches = (needle, shouldAppear) => {
    if (!needle) return
    assert.equal(
      sent.split(needle).length - 1,
      Number(shouldAppear),
      'Unexpected occurrences of ' + needle + ' in ' + sent,
    )
  }
  matches(sourceToken, linked || id === 'stay')
  matches(updateToken, updated && (linked || id === 'stay'))
  matches(siblingToken, false)
  matches(ownHistory, id !== 'stay')
  matches(descendantHistory, id === bb)
  matches(ownBrief, id !== 'stay' && !localOnly)
  if (firstBrief) matches(firstBrief, linked || id === 'stay')
  await back()
}

try {
  log(
    'Seed one upstream and one unrelated example note, then restore a second project on the same canvas',
  )
  await page.goto(base)
  await card('stay').waitFor()
  await fit()
  assert.equal(await roots.count(), 1)
  firstName = (await card('root').locator('h2').textContent()).trim()
  stayTitle = (await card('stay').locator('h3').textContent()).trim()
  firstBrief = (await card('root').locator('p').textContent()).trim()
  await addNote('stay', sourceToken)
  await addNote('walk', siblingToken)
  await importSecond()
  await configureMock()
  await submit(aa, { linked: false })

  log('Drag stay → AA, inherit in both AA and BB; reject BB → stay')
  await drag('stay', aa)
  assert.match(await page.locator('.project-status .title-btn').getAttribute('aria-label'), /1 条跨项目连线/)
  await submit(aa, { linked: true })
  await submit(bb, { linked: true })
  await drag(bb, 'stay', true)
  await edge('stay', aa).waitFor({ state: 'attached' })

  log('Pause the cross-project edge, check exclusion, and reload with the wire still paused')
  await toggleLink(true)
  await submit(aa, { linked: false })
  await reload()
  await edge('stay', aa).waitFor({ state: 'attached' })
  await submit(bb, { linked: false })
  await drag(bb, 'stay', true)
  await toggleLink(false)
  await submit(aa, { linked: true })

  log(
    'Check a later source message arrives dynamically; pausing all inputs on AA keeps only its history',
  )
  await submit('stay', { linked: false, updated: true, prompt: updateToken })
  await submit(aa, { linked: true, updated: true })
  await select(aa)
  await panel.getByRole('switch', { name: '自动继承', exact: true }).click()
  await submit(aa, { linked: false, localOnly: true })
  await select(aa)
  await panel.getByRole('switch', { name: '自动继承', exact: true }).click()

  log('Collapse the source project, verify context while hidden and after refresh, then expand')
  await foldSource(true)
  await submit(aa, { linked: true, updated: true })
  assert.equal(await card('stay').count(), 0)
  await reload()
  assert.equal(await card('stay').count(), 0)
  await submit(bb, { linked: true, updated: true })
  await foldSource(false)
  await edge('stay', aa).waitFor({ state: 'attached' })
  await edge(secondRoot, aa).waitFor({ state: 'attached' })
  await submit(aa, { linked: true, updated: true })

  log('Collapse both projects, inspect overlapping links, and jump to real endpoints')
  await drag('walk', bb)
  await button('全部收起').click()
  await card(aa).waitFor({ state: 'hidden' })
  await card('walk').waitFor({ state: 'hidden' })
  await page.waitForTimeout(390)
  assert.equal(await page.locator('.shared-wire').count(), 1)
  assert.match(await page.locator('.project-status .title-btn').getAttribute('aria-label'), /2 条跨项目连线/)
  await page.locator('.shared-wire').filter({ hasText: '跨项目 × 2' }).click()
  await sheet.locator('.bridge-route').first().waitFor()
  assert.equal(await sheet.locator('.bridge-route').count(), 2)
  await sheet.getByLabel('查找跨项目连线').fill(stayTitle)
  assert.equal(await sheet.locator('.bridge-route').count(), 1)
  await sheet.locator('.bridge-route').click()
  await sheet.getByText('上下文继承', { exact: true }).waitFor()
  await sheet.getByTitle('关闭', { exact: true }).click()
  await title('查看跨项目连线').click()
  await sheet.locator('.bridge-row').filter({ hasText: stayTitle }).getByTitle('定位到这条连线').click()
  await card('stay').waitFor()
  await card(aa).waitFor()
  await edge('stay', aa).waitFor({ state: 'attached' })
  assert.equal(await roots.count(), 2)
  assert.equal(await page.locator('.shared-wire').count(), 2)

  log('Export the entire canvas as a non-empty local file')
  await title('导入、备份与设置').click()
  const download = page.waitForEvent('download')
  await button('导出整个画布').click()
  const file = await download
  const stream = await file.createReadStream()
  let bytes = 0
  for await (const chunk of stream) bytes += chunk.length
  assert(bytes > 0)
  assert.deepEqual(problems, [])
  console.log(
    'PASS: two projects, cross-project DAG, pause, resume, update, collapse, reload, export; ' +
      requests.length +
      ' mock requests',
  )
} catch (error) {
  console.error('FAIL: ' + phase, problems)
  console.error((await page.locator('body').innerText()).slice(-1150))
  throw error
} finally {
  await context.close()
  await browser.close()
}
