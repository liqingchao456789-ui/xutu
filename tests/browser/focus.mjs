// node tests/browser/focus.mjs — a clean, temporary Chromium profile, with no live model calls.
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
const card = (id) => page.locator('[data-card="' + id + '"]')
const edge = (from, to) =>
  page.locator('.react-flow__edge[aria-label="Edge from ' + from + ' to ' + to + '"]')
const strip = page.locator('.focus-strip')
const panel = page.locator('.inherit-panel')
const drawer = page.locator('.drawer')
const menu = page.getByRole('menu')
const sheet = page.getByRole('dialog')
const viewport = page.locator('.react-flow__viewport')
const transform = () => viewport.evaluate((el) => el.style.transform)
const title = (text) => page.getByTitle(text, { exact: true }).filter({ visible: true }).first()
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true }).first()
const control = (text) =>
  strip
    .getByRole('button', { name: new RegExp(text) })
    .or(strip.getByTitle(text, { exact: true }))
    .first()
const all = ['root', 'stay', 'walk', 'taste', 'plan', 'local']
const both = ['root', 'walk', 'plan', 'local']
const up = ['root', 'walk']
const down = ['walk', 'plan', 'local']
const links = [
  ['root', 'stay'],
  ['root', 'walk'],
  ['root', 'taste'],
  ['stay', 'plan'],
  ['walk', 'plan'],
  ['walk', 'local'],
  ['taste', 'local'],
]
const first = 'focusStart76',
  last = 'focusEnd76'
const projectName = 'QA-76 另一组对话'
let phase = ''
const step = (text) => {
  phase = text
  console.log('→', text)
}

async function graph(ids, edges = links) {
  await page.waitForFunction((n) => document.querySelectorAll('[data-card]').length === n, ids.length)
  const actual = await page
    .locator('[data-card]')
    .evaluateAll((nodes) => nodes.map((n) => n.dataset.card))
  assert.deepEqual(
    actual.sort(),
    [...ids].sort(),
    'Missing related nodes or unrelated nodes still present',
  )
  // Keep only edges with two visible endpoints. Neither a shared parent nor another
  // input to a merge should accidentally add siblings to the result.
  const expected = edges.filter(([a, b]) => ids.includes(a) && ids.includes(b))
  await page.waitForFunction(
    (n) => document.querySelectorAll('.react-flow__edge').length === n,
    expected.length,
  )
  for (const [from, to] of expected) await edge(from, to).waitFor({ state: 'attached' })
  assert(!(await drawer.isVisible()))
}
async function focused(ids, direction = '上下游') {
  await strip.waitFor()
  await graph(ids)
  for (const text of ['上下游', '仅上游', '仅下游', '退出聚焦']) await control(text).waitFor()
  const pressed = await control(direction).getAttribute('aria-pressed')
  if (pressed !== null) assert.equal(pressed, 'true', 'Wrong focus direction')
  await page.waitForTimeout(400)
}
async function mode(direction, ids) {
  await control(direction).click()
  await focused(ids, direction)
}
async function normal(ids, camera, edges = links) {
  await strip.waitFor({ state: 'hidden' })
  await graph(ids, edges)
  await page.waitForTimeout(440)
  assert.equal(await transform(), camera, 'Exiting focus should restore the original pan and zoom')
}
async function fit() {
  if (await panel.isVisible()) await panel.getByTitle('取消选择').click()
  await title('适应画布').click()
  await page.waitForTimeout(420)
}
async function customCamera() {
  // A distinct initial transform makes a reset-to-fit on exit detectable.
  await fit()
  const fitted = await transform()
  await title('缩小').click()
  await page.waitForTimeout(250)
  const before = await transform()
  assert.notEqual(before, fitted)
  const point = await page.locator('.react-flow__pane').evaluate((el) => {
    const box = el.getBoundingClientRect()
    for (let fy = 0.15; fy < 0.8; fy += 0.08)
      for (let fx = 0.12; fx < 0.8; fx += 0.08) {
        const x = Math.round(box.x + box.width * fx),
          y = Math.round(box.y + box.height * fy)
        if (document.elementFromPoint(x, y) === el) return { x, y }
      }
  })
  assert(point, 'No exposed canvas for the pan gesture')
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 38, point.y + 19, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(220)
  const after = await transform()
  assert.notEqual(after, before)
  return after
}
async function byMenu(id) {
  await card(id).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: /聚焦关联/ }).click()
  await menu.waitFor({ state: 'hidden' })
}
async function byKey(id) {
  await card(id).click()
  await panel.waitFor()
  await page.keyboard.press('f')
  await strip.waitFor()
}
async function savedCanvas() {
  await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('.storage-error').count(), 0)
  await title('导入、备份与设置').click()
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button('导出整个画布', page.locator('.dropdown')).click(),
  ])
  const chunks = []
  for await (const part of await file.createReadStream()) chunks.push(part)
  const backup = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  assert.equal(backup.type, 'xutu-canvas')
  return backup
}
async function addProject() {
  const fixture = {
    type: 'xutu-project',
    version: 1,
    data: {
      nodes: [
        { id: 'root', position: { x: 0, y: 0 }, data: { topic: projectName } },
        { id: first, position: { x: 360, y: 0 }, data: { topic: 'QA-76 接收' } },
        { id: last, position: { x: 720, y: 0 }, data: { topic: 'QA-76 后续' } },
      ],
      edges: [
        { id: 'focus76a', source: 'root', target: first, data: { mode: 'full' } },
        { id: 'focus76b', source: first, target: last, data: { mode: 'full' } },
      ],
      conversations: {
        [first]: { nodeId: first, messages: [] },
        [last]: { nodeId: last, messages: [] },
      },
    },
  }
  await title('导入、备份与设置').click()
  await page.locator('.dropdown button').filter({ hasText: /导入/ }).first().click()
  await sheet.locator('input[type=file]').setInputFiles({
    name: 'focus.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await button('恢复为新项目', sheet).click()
  await sheet.waitFor({ state: 'hidden' })
  await card(first).waitFor()
  await fit()
  const root = page.locator('[data-card][data-project-root="true"]').filter({ hasText: projectName })
  const id = await root.getAttribute('data-card')
  assert(id && id !== 'root')
  links.push([id, first], [first, last])
  return id
}
async function connect() {
  const point = async (locator) => {
    const box = await locator.boundingBox()
    assert(box)
    return [box.x + box.width / 2, box.y + box.height / 2]
  }
  await card('walk').hover()
  await page.mouse.move(...(await point(card('walk').locator('.react-flow__handle-right'))))
  await page.mouse.down()
  await page.mouse.move(...(await point(card(first))), { steps: 24 })
  await page.locator('.link-hint').filter({ hasText: '松开连接' }).waitFor()
  await page.mouse.up()
  await edge('walk', first).waitFor({ state: 'attached' })
  links.push(['walk', first])
}

try {
  step('Start with a custom camera and open focus on walk via its context menu')
  await page.goto(base)
  await graph(all)
  const original = await savedCanvas()
  const camera = await customCamera()
  await byMenu('walk')
  await focused(both)
  await mode('仅上游', up)
  await mode('仅下游', down)

  step(
    'Open a downstream chat, return with direction intact, then restore all cards and the exact camera',
  )
  await card('plan').dblclick()
  await drawer.locator('.history .message').first().waitFor()
  assert.equal(await page.locator('[data-card]').count(), 0)
  await button('返回画布').click()
  await focused(down, '仅下游')
  if (await panel.isVisible()) await panel.getByTitle('取消选择').click()
  await mode('上下游', both)
  await control('退出聚焦').click()
  await normal(all, camera)
  assert.deepEqual(await savedCanvas(), original, 'Focus changed the saved graph')

  step('Select stay, press F to focus, then Esc to exit')
  await byKey('stay')
  await focused(['root', 'stay', 'plan'])
  await page.keyboard.press('Escape')
  await normal(all, camera)

  step('Link walk to another project and fold the receiving group')
  const otherRoot = await addProject()
  const expanded = [...all, otherRoot, first, last]
  await graph(expanded)
  await connect()
  await graph(expanded)
  await fit()
  await card(otherRoot).locator('.fold-project[aria-expanded="true"]').click()
  const collapsed = [...all, otherRoot]
  const proxy = [...links, ['walk', otherRoot]]
  await graph(collapsed, proxy)
  const folded = await savedCanvas()
  assert.deepEqual(folded.folded, [await card(otherRoot).getAttribute('data-owner')])
  const beforeFocus = await customCamera()

  step('Traverse real cross-project descendants while focused, then restore the fold and its proxy edge')
  await byMenu('walk')
  await focused([...both, first, last])
  await mode('仅上游', up)
  await mode('仅下游', [...down, first, last])
  await control('退出聚焦').click()
  await normal(collapsed, beforeFocus, proxy)
  assert.equal(await card(otherRoot).locator('.fold-project').getAttribute('aria-expanded'), 'false')
  assert.deepEqual(
    await savedCanvas(),
    folded,
    'Focus should not change the fold preference or real edge endpoints',
  )

  step('Unfold and follow both upstream paths from the receiver without adding sibling sessions')
  await card(otherRoot).locator('.fold-project').click()
  await graph(expanded)
  await fit()
  const expandedCamera = await transform()
  await byKey(first)
  await focused(['root', 'walk', otherRoot, first, last])
  await mode('仅上游', ['root', 'walk', otherRoot, first])
  await page.keyboard.press('Escape')
  await normal(expanded, expandedCamera)
  assert.deepEqual(problems, [])
  console.log(
    'PASS: focus, direction filters, chat return, exact camera, F/Esc, cross-project paths and fold restoration',
  )
} catch (error) {
  console.error('FAIL: ' + phase, problems)
  console.error((await page.locator('body').innerText()).slice(-1200))
  throw error
} finally {
  await context.close()
  await browser.close()
}
