// After npm ci and npm run build:plugins, run from the project root.
// CHROMIUM=/path/to/chromium node tests/browser/extension.mjs
// built extension UI served only by test routes.
// No real accounts, network, extension installation or system clipboard writes.
import assert from 'node:assert/strict'
import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const screenshots = await mkdtemp(join(tmpdir(), 'xutu-extension-'))
console.log('Screenshots', screenshots)

const output = new URL('../../dist-extension/', import.meta.url)
const origin = 'http://127.0.0.1:43129'
const projectId = 'g-p-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const otherId = 'g-p-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const project = '社区书展'
const first = '展览动线',
  second = '展签文案',
  unrelated = '下月征稿计划'
const firstId = 'ac100001-0000-4000-8000-000000000001'
const secondId = 'ac100002-0000-4000-8000-000000000002'
const extraId = 'bc100003-0000-4000-8000-000000000003'
const original = ['观众从哪里开始参观？', '从街区旧地图入场，经过照片墙，再到口述史听音区。']
const more = ['出口处放什么？', '摆一张留言桌，邀请读者画出自己记忆中的街道。']
const unchanged = ['照片下面配多少文字？', '用一句居民回忆开头，末尾注明拍摄年份和街道。']
const privateText = '另一个项目的投稿清单'
function chat(title, id, lines) {
  const mapping = { start: { id: 'start', parent: null, message: null } }
  let parent = 'start'
  lines.forEach((content, i) => {
    const key = id + '-' + i
    mapping[key] = {
      id: key,
      parent,
      message: {
        id: key,
        author: { role: i % 2 ? 'assistant' : 'user' },
        create_time: 1751000000 + i,
        content: { content_type: 'text', parts: [content] },
      },
    }
    parent = key
  })
  return { title, conversation_id: id, current_node: parent, mapping }
}
const file = (name, data) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(data)),
})
function fixtures(updated) {
  // The unrelated project comes first. The two matching chats are split
  // across numbered files and the project names arrive in a separate file.
  return [
    file('conversations-001.json', [
      { ...chat(unrelated, extraId, [privateText]), project_id: otherId },
      {
        ...chat(first, firstId, updated ? [...original, ...more] : original),
        project_id: projectId,
      },
    ]),
    file('conversations-002.json', [{ ...chat(second, secondId, unchanged), gizmo_id: projectId }]),
    file('projects.json', [
      { id: otherId, name: '书店月刊' },
      { id: projectId, name: project },
    ]),
  ]
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || chromium.executablePath(),
  headless: true,
})
const context = await browser.newContext({
  viewport: { width: 1450, height: 960 },
  acceptDownloads: true,
  serviceWorkers: 'block',
})
const page = await context.newPage()
const problems = [],
  blocked = [],
  logs = []
page.setDefaultTimeout(8000)
page.on('pageerror', (err) => problems.push(err.stack || err.message))
page.on('console', (msg) => {
  if (msg.type() === 'error') logs.push(msg.text().slice(0, 360))
})
await page.route('**/*', async (route) => {
  const req = route.request()
  const url = new URL(req.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
  const path = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
  const types = {
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    svg: 'image/svg+xml',
    png: 'image/png',
    woff2: 'font/woff2',
  }
  const contentType = types[path.split('.').at(-1)]
  if (
    url.origin === origin &&
    req.method() === 'GET' &&
    contentType &&
    /^(assets\/)?[A-Za-z0-9_.-]+$/.test(path)
  ) {
    try {
      const body = await readFile(new URL(path, output))
      return route.fulfill({ contentType, body })
    } catch (err) {
      problems.push(err.message)
    }
  }
  blocked.push(req.method() + ' ' + req.url().slice(0, 140))
  return route.abort()
})
await page.routeWebSocket('**/*', (ws) => {
  blocked.push('WebSocket ' + ws.url())
  ws.close()
})
await page.addInitScript(() => {
  window.testCopies = []
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        window.testCopies.push(text)
      },
    },
  })
})
let phase = ''
const step = (label) => {
  phase = label
  console.log('→', phase)
}
const sheet = page.getByRole('dialog')
const title = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first()
const button = (name, scope = sheet) => scope.getByRole('button', { name, exact: true })
const card = (name) =>
  page.locator('[data-card]').filter({ has: page.getByRole('heading', { name, exact: true }) })
const shot = async (name) => {
  await page.mouse.move(1430, 895)
  await page.waitForTimeout(350)
  await page.screenshot({ path: join(screenshots, name + '.png') })
}
async function saved() {
  await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('.storage-error').count(), 0)
}
async function graph() {
  await saved()
  await title('导入、备份与设置').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button('导出整个画布', page.locator('.dropdown')).click(),
  ])
  const chunks = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  const backup = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  assert.equal(backup.type, 'xutu-canvas')
  return backup.data
}
async function importProject(updated) {
  await title('导入项目').click()
  await page.getByRole('tab', { name: '文件与备份' }).click()
  await sheet.locator('input[type=file]').setInputFiles(fixtures(updated))
  await sheet.locator('.import-plan strong').waitFor()
  const source = sheet.getByLabel('来源项目', { exact: true })
  assert.equal(await source.inputValue(), 'chatgpt/' + projectId)
  assert((await source.locator('option:checked').textContent()).includes(project))
  assert(
    (await source.locator('option').allTextContents()).some((text) => text.includes('书店月刊')),
  )
  assert((await sheet.locator('.import-source-note').innerText()).includes('当前页面'))
  assert.equal(await sheet.locator('input[type=checkbox]:checked').count(), 2)
  for (const name of [first, second]) {
    const row = sheet.locator('label').filter({ has: page.getByTitle(name, { exact: true }) })
    assert(await row.getByRole('checkbox').isChecked())
  }
  assert.equal(await sheet.getByTitle(unrelated, { exact: true }).count(), 0)
  assert.equal(
    await sheet.getByLabel('导入到', { exact: true }).inputValue(),
    updated ? 'current' : 'new',
  )
  const msg = await sheet.locator('.import-plan strong').innerText()
  if (!updated) {
    assert.match(msg, /新增 2 段 · 追加 0 段 · 跳过 0 段/)
    assert.equal(await sheet.getByPlaceholder('输入项目名称').inputValue(), project)
    await shot('project')
  } else {
    assert.match(msg, /新增 0 段 · 追加 1 段 · 跳过 1 段/)
    assert.deepEqual(await sheet.locator('.import-row-status').allTextContents(), [
      '追加',
      '已导入',
    ])
  }
  await button(updated ? '导入 1 段会话' : '导入 2 段会话').click()
  await sheet.waitFor({ state: 'hidden' })
  await card(first).waitFor()
  await card(second).waitFor()
  await saved()
}
function verify(data, updated) {
  const external = data.nodes.filter((n) => n.data.external?.provider === 'chatgpt')
  const root = external.find((n) => n.data.projectRoot)
  assert(root && root.data.topic === project && root.data.external.projectId === projectId)
  const group = data.nodes.filter((n) => n.data.projectId === root.data.projectId)
  assert.equal(group.length, 3)
  assert.equal(external.length, 3)
  const nodes = []
  for (const [key, name, texts] of [
    [firstId, first, updated ? [...original, ...more] : original],
    [secondId, second, unchanged],
  ]) {
    const found = group.filter((n) => n.data.external?.conversationId === key)
    assert.equal(found.length, 1)
    const n = found[0]
    assert.equal(n.data.topic, name)
    assert.equal(n.data.external.projectId, projectId)
    assert.equal(n.data.external.importedCount, texts.length)
    assert.equal(
      data.edges.filter((edge) => edge.source === root.id && edge.target === n.id).length,
      1,
    )
    assert.deepEqual(
      data.conversations[n.id].messages.map((m) => m.content),
      texts,
    )
    nodes.push(n)
  }
  const raw = JSON.stringify(data)
  for (const token of [unrelated, privateText, extraId, otherId])
    assert(!raw.includes(token), 'Unselected project data reached the graph')
  return nodes
}

try {
  step('Match only the selected ChatGPT project across export files')
  await page.goto(origin + '/index.html#p=' + projectId + '&tab=7')
  await page.locator('[data-card=walk]').waitFor()
  await importProject(false)
  const before = await graph()
  const ids = verify(before, false).map((n) => n.id)
  step('Reload and append one conversation while preserving existing IDs, layout and edges')
  await page.reload()
  await card(first).waitFor()
  await importProject(true)
  const after = await graph()
  assert.deepEqual(
    verify(after, true).map((n) => n.id),
    ids,
  )
  assert.deepEqual(after.edges, before.edges)
  assert.deepEqual(
    after.nodes.map((n) => n.position),
    before.nodes.map((n) => n.position),
  )
  for (const id of ids) {
    const old = before.conversations[id].messages
    assert.deepEqual(after.conversations[id].messages.slice(0, old.length), old)
  }
  step('Verify persistence, scope selection and mock clipboard against the exact handoff preview')
  await page.reload()
  await card(first).waitFor()
  assert.deepEqual(await graph(), after)
  await title('适应画布').click()
  await page.waitForTimeout(480)
  await shot('extension')
  await card(first).click({ button: 'right' })
  await page.getByRole('menuitem', { name: '带回 ChatGPT', exact: true }).click()
  const preview = sheet.getByLabel('交接内容预览', { exact: true })
  assert.equal(await button('仅上游').getAttribute('aria-pressed'), 'true')
  assert(!(await preview.inputValue()).includes(more[1]))
  assert.equal(await button('填入 ChatGPT 草稿').count(), 0)
  await button('含上游').click()
  const inherited = await preview.inputValue()
  assert(inherited.includes(project) && inherited.includes(more[1]))
  assert(!inherited.includes(unchanged[1]))
  await button('仅本段').click()
  assert(!(await preview.inputValue()).includes(project))
  await button('项目多选').click()
  assert.equal(await preview.inputValue(), '')
  assert(await button('复制文本').isDisabled())
  assert.equal(await sheet.getByRole('checkbox').count(), 2)
  await sheet.getByRole('checkbox', { name: first, exact: true }).check()
  assert(!(await preview.inputValue()).includes(unchanged[1]))
  await sheet.getByRole('checkbox', { name: second, exact: true }).check()
  const reviewed = await preview.inputValue()
  for (const text of [...original, ...more, ...unchanged]) assert(reviewed.includes(text))
  for (const secret of [
    privateText,
    unrelated,
    projectId,
    firstId,
    secondId,
    project,
    '对话工作台',
  ])
    assert(!reviewed.includes(secret))
  assert.equal(await button('附到当前对话').count(), 0)
  assert.deepEqual(await page.evaluate(() => window.testCopies), [])
  await shot('handoff')
  await button('复制文本').click()
  await page.waitForFunction(() => window.testCopies.length === 1)
  assert.deepEqual(await page.evaluate(() => window.testCopies), [reviewed])
  assert.deepEqual(blocked, [])
  assert.deepEqual(problems, [])
  console.log(
    'PASS: source project, import, incremental append, stable IDs, reload, multi-selection and isolated copy',
  )
} catch (err) {
  console.error('FAIL', phase, { pageerror: problems, blocked, logs })
  console.error(
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(-1450),
  )
  throw err
} finally {
  await context.close()
  await browser.close()
}
