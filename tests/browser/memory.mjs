// node tests/browser/memory.mjs — local synthetic data, native mouse selection and drag.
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
})
const requests = [],
  problems = []
await context.route('**/*', (route) => {
  const req = route.request(),
    url = new URL(req.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
  if (url.origin === base && req.method() === 'GET') {
    if (url.pathname === '/api/status')
      return route.fulfill({ json: { name: 'threadmap', codex: false } })
    if (!url.pathname.startsWith('/api/')) return route.continue()
  }
  if (url.origin === base && req.method() === 'POST' && url.pathname === '/api/chat') {
    requests.push(req.postDataJSON())
    // Never echo the selected text. The next prompt must not see a stale copy in chat history.
    return route.fulfill({ json: { content: '本地模拟答复第' + requests.length + '次。' } })
  }
  problems.push('Blocked ' + req.method() + ' ' + url.pathname)
  return route.abort()
})
const page = await context.newPage()
page.setDefaultTimeout(6000)
page.on('pageerror', (err) => problems.push(err.message))
const endpoint = 'https://memory-qa.invalid/v1'
const sourceName = 'QA-913 原项目'
const sourceTitle = 'QA-913 保密资料'
const sourceBrief = 'ROOT_PRIVATE_913'
const sourceSummary = 'SESSION_PRIVATE_913'
const upstream = 'ANCESTOR_PRIVATE_913'
const neighbor = 'NEIGHBOR_PRIVATE_913'
const prefix = '前句甲九一三'
const suffix = '后句乙九一三'
const selected = '蓝色档案存放在第七层'
const revised = '绿色文档存放在第二层'
const original = prefix + '。' + selected + '。' + suffix + '。'
const forbidden = [
  prefix,
  suffix,
  sourceBrief,
  sourceSummary,
  upstream,
  neighbor,
  sourceName,
  sourceTitle,
]
const receiver = 'stay'
const source = 'memorySource913'
const fixture = {
  type: 'xutu-project',
  version: 1,
  data: {
    nodes: [
      { id: 'root', position: { x: 0, y: 0 }, data: { topic: sourceName, brief: sourceBrief } },
      { id: 'prior913', position: { x: 360, y: 0 }, data: { topic: 'QA-913 前序' } },
      { id: source, position: { x: 720, y: 0 }, data: { topic: sourceTitle, brief: sourceSummary } },
    ],
    edges: [
      { id: 'start913', source: 'root', target: 'prior913', data: { mode: 'full' } },
      { id: 'chain913', source: 'prior913', target: source, data: { mode: 'full' } },
    ],
    conversations: {
      prior913: {
        nodeId: 'prior913',
        messages: [{ id: 'earlier913', role: 'user', timestamp: 100, content: upstream }],
      },
      [source]: {
        nodeId: source,
        messages: [
          { id: 'ask913', role: 'user', timestamp: 200, content: neighbor },
          { id: 'answer913', role: 'assistant', timestamp: 300, content: original },
        ],
      },
    },
  },
}

const card = (id) => page.locator('[data-card="' + id + '"]')
const edge = (from, to) =>
  page.locator('.react-flow__edge[aria-label="Edge from ' + from + ' to ' + to + '"]')
const drawer = page.locator('.drawer')
const sheet = page.getByRole('dialog')
const draft = drawer.getByLabel('消息内容', { exact: true })
const message = drawer.locator('.history .message.assistant .prose').filter({ hasText: original })
const drop = page.locator('[data-memory-drop]').filter({ visible: true })
const memory = page.locator('[data-card][data-memory="true"]')
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
const title = (name) => page.getByTitle(name, { exact: true }).filter({ visible: true }).first()
let phase = '',
  memoryId = '',
  receiverBrief = ''
function step(name) {
  phase = name
  console.log('→', name)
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
async function back() {
  await button('返回画布').click()
  await drawer.waitFor({ state: 'hidden' })
  await card(receiver).waitFor()
  await page.waitForTimeout(200)
  await saved()
}
async function setup() {
  await page.goto(base)
  await card(receiver).waitFor()
  receiverBrief = (await card('root').locator('p').textContent()).trim()
  await title('导入、备份与设置').click()
  await page.locator('.dropdown button').filter({ hasText: /导入/ }).first().click()
  await sheet.locator('input[type=file]').setInputFiles({
    name: 'selection.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await button('恢复为新项目', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
  await card(source).waitFor()
  await fit()
  assert.equal(await page.locator('[data-project-root="true"]').count(), 2)
  assert.notEqual(
    await card(source).getAttribute('data-owner'),
    await card(receiver).getAttribute('data-owner'),
  )
  await edge('prior913', source).waitFor({ state: 'attached' })
  assert.equal(await memory.count(), 0)
  await page.locator('header').getByTitle('模型设置').click()
  await button('兼容 API', sheet).click()
  await sheet.locator('input[type=url]').fill(endpoint)
  await sheet.locator('input[type=text]').fill('memory-test')
  await button('保存设置', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
}
async function center(el) {
  const b = await el.boundingBox()
  assert(b, 'Element has no bounding box')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
async function extract() {
  await fit()
  await card(source).dblclick()
  await message.waitFor()
  await message.scrollIntoViewIfNeeded()
  await page.waitForTimeout(220)
  // Use Range only to measure glyphs. The browser creates the selection, DataTransfer
  // and drop events; no synthetic DOM events or writes to the clipboard are involved.
  const bounds = await message.evaluate((el, phrase) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode,
        start = node.textContent.indexOf(phrase)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + phrase.length)
      const rects = [...range.getClientRects()],
        first = rects[0],
        last = rects.at(-1)
      return {
        x1: first.left + 1.5,
        y1: first.top + first.height / 2,
        x2: last.right - 1.5,
        y2: last.top + last.height / 2,
      }
    }
  }, selected)
  assert(bounds, 'No text range for the middle sentence')
  await page.mouse.move(bounds.x1, bounds.y1)
  await page.mouse.down()
  await page.mouse.move(bounds.x2, bounds.y2, { steps: 20 })
  await page.mouse.up()
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), selected)
  await drop.waitFor()
  await page.waitForTimeout(280)
  // Account for any reflow when the drop zone appeared.
  const picked = await message.evaluate((el, phrase) => {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.toString() !== phrase) return null
    const rects = [...selection.getRangeAt(0).getClientRects()].sort((a, b) => b.width - a.width)
    for (const rect of rects)
      for (const fraction of [0.5, 0.25, 0.75]) {
        const x = rect.left + rect.width * fraction,
          y = rect.top + rect.height / 2
        if (el.contains(document.elementFromPoint(x, y))) return { x, y }
      }
  }, selected)
  assert(picked, 'Drop target hid or cleared the selection')
  const end = await center(drop)
  await page.mouse.move(picked.x, picked.y)
  await page.mouse.down()
  await page.waitForTimeout(280)
  await page.mouse.move(end.x, end.y, { steps: 32 })
  await page.mouse.move(end.x + 1, end.y)
  await page.mouse.up()
  await drawer.waitFor({ state: 'hidden' })
  assert(!(await sheet.isVisible()), 'Dropping a selection should create a memory directly')
  await memory.waitFor()
  memoryId = await memory.getAttribute('data-card')
  assert(memoryId && memoryId !== source && memoryId !== receiver)
  await checkCard(selected, false)
  assert.equal(requests.length, 0, 'Creating a memory should not call a model')
}
async function checkCard(text, linked) {
  await card(source).waitFor()
  await card(receiver).waitFor()
  await card(memoryId).waitFor()
  await fit()
  assert.equal(await memory.count(), 1)
  assert.equal(await memory.getAttribute('data-card'), memoryId)
  assert.equal((await memory.locator('.memory-text').textContent()).trim(), text)
  await edge('prior913', source).waitFor({ state: 'attached' })
  await edge('root', receiver).waitFor({ state: 'attached' })
  if (linked) await edge(memoryId, receiver).waitFor({ state: 'attached' })
  else assert.equal(await edge(memoryId, receiver).count(), 0)
  assert.equal(await edge(source, receiver).count(), 0)
  await saved()
}
async function link() {
  await fit()
  await memory.hover()
  const start = await center(memory.locator('.react-flow__handle-right'))
  const end = await center(card(receiver))
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 28 })
  await page.locator('.link-hint').filter({ hasText: '松开连接' }).waitFor()
  await page.mouse.up()
  await edge(memoryId, receiver).waitFor({ state: 'attached' })
  await saved()
}
async function submit(expected) {
  await fit()
  await card(receiver).dblclick()
  const n = requests.length + 1,
    prompt = '请核对当前可见内容，第' + n + '次。'
  await draft.fill(prompt)
  await title('预览实际发送的上下文').click()
  const entries = sheet.locator('.prompt pre')
  await entries.first().waitFor()
  const preview = await entries.allTextContents()
  await sheet.getByTitle('关闭', { exact: true }).click()
  await button('发送', drawer).click()
  await drawer
    .locator('.history .message')
    .filter({ hasText: '本地模拟答复第' + n + '次。' })
    .waitFor()
  assert.equal(requests.length, n)
  const body = requests.at(-1)
  assert.equal(body.endpoint, endpoint)
  assert.equal(body.model, 'memory-test')
  assert.deepEqual(
    body.messages.map((m) => m.content),
    preview,
    'Preview differs from the submitted messages',
  )
  assert.deepEqual(body.messages.at(-1), { role: 'user', content: prompt })
  const text = body.messages.map((m) => m.content).join('\n')
  assert(receiverBrief && text.includes(receiverBrief), 'Receiving project lost its own background')
  for (const excerpt of [selected, revised]) {
    assert.equal(text.includes(excerpt), excerpt === expected, 'Wrong memory version in prompt: ' + text)
  }
  for (const secret of forbidden) {
    assert(!JSON.stringify(body).includes(secret), 'Unselected source information leaked: ' + secret)
  }
  await back()
}

try {
  step('Select the middle of an assistant reply and drag the selection into a new memory')
  await setup()
  await extract()
  step('Check the disconnected memory is private, then drag its right handle to the other project')
  await submit(null)
  await link()
  await submit(selected)
  step('Reload the canvas and check the exact excerpt reaches the model mock')
  await page.reload()
  await checkCard(selected, true)
  await submit(selected)
  step('Edit the memory, reload and verify both the new prompt and the unchanged original message')
  await fit()
  await memory.locator('.memory-text').dblclick()
  const input = sheet.locator('textarea')
  await input.waitFor()
  assert.equal(await input.inputValue(), selected)
  await input.fill(revised)
  await button('保存记忆', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
  await checkCard(revised, true)
  await page.reload()
  await checkCard(revised, true)
  await submit(revised)
  await fit()
  await card(source).dblclick()
  await message.waitFor()
  assert.equal((await message.textContent()).trim(), original)
  assert.equal(await drawer.locator('.history').getByText(revised).count(), 0)
  await back()
  step('Inspect provenance, freeze the excerpt, then change the live memory')
  await fit()
  await memory.click()
  assert.match(await page.locator('.project-status .title-btn').getAttribute('aria-label'), /1 条记忆/)
  const panel = page.locator('.inherit-panel')
  await button('查看原消息', panel).click()
  await drawer.locator('.message.found').filter({ hasText: original }).waitFor()
  await back()
  await fit()
  await memory.click()
  await panel.locator('.memory-target').click()
  assert.equal(await sheet.getByRole('button', { name: '指定消息', exact: true }).count(), 0)
  assert.equal(await sheet.getByRole('button', { name: '手写摘要', exact: true }).count(), 0)
  await button('固定快照', sheet).click()
  await button('保存', sheet).click()
  await fit()
  await memory.dblclick()
  await sheet.locator('textarea').fill(selected)
  await button('保存记忆', sheet).click()
  await submit(revised)
  step('Delete original chat without losing its excerpt and verify search and right-click creation')
  await fit()
  await card(source).click({ button: 'right' })
  await page.getByRole('menuitem', { name: '编辑会话' }).click()
  await button('删除会话', sheet).click()
  await button('确认删除', sheet).click()
  await saved()
  await page.reload()
  await memory.waitFor()
  await fit()
  await memory.click()
  await panel.locator('.memory-copy').filter({ hasText: selected }).waitFor()
  assert.equal(await panel.getByText('查看原消息').count(), 0)
  await submit(revised)
  await page.keyboard.press('Control+k')
  await page.locator('.searchbox input').fill(selected)
  await page.locator('.result').filter({ hasText: selected }).click()
  assert.equal(await sheet.locator('textarea').inputValue(), selected)
  await button('取消', sheet).click()
  await fit()
  await card(receiver).click({ button: 'right' })
  await page.getByRole('menuitem', { name: '新建记忆块' }).click()
  await sheet.locator('input').fill('手动记忆')
  await sheet.locator('textarea').fill('独立约定')
  await button('保存记忆', sheet).click()
  const manual = memory.filter({ hasText: '手动记忆' })
  await manual.waitFor()
  assert.equal(await manual.getAttribute('data-owner'), await card(receiver).getAttribute('data-owner'))
  assert.equal(await manual.locator('.react-flow__handle-left').count(), 0)
  await manual.click()
  await button('聚焦关联', panel).click()
  await page.locator('.focus-strip').waitFor()
  assert.equal(await page.locator('[data-card]').count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(requests.length, 6)
  assert.deepEqual(problems, [])
  console.log(
    'PASS: native selection drag, standalone memory, cross-project link, privacy, edit and reload',
  )
} catch (error) {
  console.error('FAIL: ' + phase, problems)
  console.error((await page.locator('body').innerText()).slice(-1050))
  throw error
} finally {
  await context.close()
  await browser.close()
}
