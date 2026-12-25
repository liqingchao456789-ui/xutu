// Run manually with node tests/browser/insert.mjs. Only synthetic projects in a fresh browser context.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:43127'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})

function fixture(restricted = false) {
  // Keep the A-C gap smaller than a card, so the test exercises collision avoidance.
  // Stagger the endpoints so graph mode draws an actual curve.
  const coordinates = { root: [0, 163], A: [351, 0], B: [371, 369], C: [713, 135], D: [1060, 135] }
  const nodes = Object.entries(coordinates).map(([id, [x, y]]) => ({
    id,
    type: 'chat',
    position: { x, y },
    data:
      id === 'root'
        ? { topic: restricted ? '受限连线测试' : '插入测试', brief: 'ROOT_BACKGROUND' }
        : { topic: '单元' + id },
  }))
  const edges = [
    ['root', 'A'],
    ['root', 'B'],
    ['A', 'C'],
    ['C', 'D'],
  ].map(([source, target]) => ({
    id: source + '-' + target,
    source,
    target,
    type: 'topic',
    data:
      restricted && source === 'A'
        ? { label: '', mode: 'selected', messageIds: ['A_2'] }
        : { label: '', mode: 'full' },
  }))
  const conversations = Object.fromEntries(
    nodes.map(({ id }) => [
      id,
      {
        nodeId: id,
        messages:
          id === 'root'
            ? []
            : [
                { id: id + '_1', role: 'user', timestamp: 120, content: id + '_QUESTION' },
                { id: id + '_2', role: 'assistant', timestamp: 125, content: id + '_ANSWER' },
              ],
      },
    ]),
  )
  return { type: 'xutu-project', version: 1, data: { nodes, edges, conversations } }
}

async function check({ touch, dark }) {
  const context = await browser.newContext({
    viewport: touch ? { width: 760, height: 740 } : { width: 1440, height: 920 },
    hasTouch: touch,
    serviceWorkers: 'block',
    acceptDownloads: true,
  })
  const problems = []
  await context.route('**/*', (route) => {
    const request = route.request()
    const u = new URL(request.url())
    if (u.protocol === 'blob:' || u.protocol === 'data:') return route.continue()
    if (u.origin === base && request.method() === 'GET') {
      if (u.pathname === '/api/status')
        return route.fulfill({ json: { name: 'threadmap', codex: false } })
      if (!u.pathname.startsWith('/api/')) return route.continue()
    }
    problems.push('Blocked ' + request.method() + ' ' + u.pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => problems.push(e.message))
  page.setDefaultTimeout(4500)
  const cdp = touch && (await context.newCDPSession(page))
  const sheet = page.getByRole('dialog')
  const hint = page.locator('.splice-hint').filter({ visible: true })
  const roots = page.locator('[data-card][data-project-root=true]')
  let project, owner
  const aliases = new Map()
  let previousCards, previousEdges
  const actual = (id) => aliases.get(id) ?? id
  const card = (id) => page.locator('[data-card="' + actual(id) + '"]')
  const link = (from, to) =>
    page.locator('.react-flow__edge[aria-label="Edge from ' + actual(from) + ' to ' + actual(to) + '"]')
  const cards = () =>
    page.locator('[data-card]').evaluateAll((items) => items.map((el) => el.dataset.card))
  const edges = () =>
    page.locator('.react-flow__edge').evaluateAll((items) => items.map((el) => el.dataset.id))
  const title = (text) => page.getByTitle(text, { exact: true }).filter({ visible: true }).first()
  const button = (text) => page.getByRole('button', { name: text, exact: true }).first()
  const variant = (touch ? 'touch' : 'mouse') + ' · ' + (dark ? 'curves' : 'steps')
  let phase = ''
  const step = (text) => {
    phase = text
    console.log('[' + variant + '] ' + text)
  }

  async function settle() {
    await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
    assert.equal(await page.locator('.storage-error').count(), 0)
    await page.waitForTimeout(150)
  }
  async function fit() {
    if (await title('取消选择').isVisible()) await title('取消选择').click()
    // The full canvas includes other projects. Focus only this group for realistic touch targets.
    await page.locator('header .title-btn').click()
    await page.locator('header .project-list').getByText(project, { exact: true }).click()
    await page.waitForTimeout(400)
    assert.equal(await page.locator('header .title-btn span').textContent(), project)
  }
  async function load(restricted = false) {
    const source = fixture(restricted)
    project = source.data.nodes.find((n) => n.id === 'root').data.topic
    previousCards = await cards()
    previousEdges = await edges()
    const previousRoots = await roots.count()
    await title('导入、备份与设置').click()
    await button('导入对话或项目').click()
    await sheet.locator('input[type=file]').setInputFiles({
      name: 'test-graph.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(source)),
    })
    await button('恢复为新项目').click()
    const root = roots.filter({ has: page.locator('h2[title="' + project + '"]') })
    await root.waitFor()
    assert.equal(await roots.count(), previousRoots + 1)
    owner = await root.getAttribute('data-owner')
    assert(owner)
    aliases.clear()
    for (const { id, data } of source.data.nodes) {
      const match =
        id === 'root'
          ? root
          : page
              .locator('[data-card][data-owner="' + owner + '"]')
              .filter({ has: page.locator('h3[title="' + data.topic + '"]') })
      const mapped = await match.getAttribute('data-card')
      assert(mapped && !previousCards.includes(mapped), 'New project reused another project’s node ID')
      aliases.set(id, mapped)
    }
    assert.equal(new Set(aliases.values()).size, source.data.nodes.length)
    await link('A', 'C').waitFor()
    await page.waitForFunction(
      (n) => document.querySelectorAll('.react-flow__edge').length === n,
      previousEdges.length + 4,
    )
    assert.equal((await cards()).length, previousCards.length + 5)
    await page.waitForTimeout(300)
    await fit()
  }
  async function backup() {
    await settle()
    await title('导入、备份与设置').click()
    const download = page.waitForEvent('download')
    await button('导出项目备份').click()
    const file = await download
    const stream = await file.createReadStream()
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const saved = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    assert.equal(saved.type, 'xutu-project')
    assert.equal(saved.data.nodes.find((n) => n.id === 'root')?.data.topic, project)
    assert.deepEqual(
      saved.data.nodes.map((n) => n.id).sort(),
      ['root', ...['A', 'B', 'C', 'D'].map(actual)].sort(),
    )
    assert(saved.data.edges.every((e) => !previousEdges.includes(e.id)))
    return saved.data
  }
  async function center(id) {
    const b = await card(id).boundingBox()
    assert(b, 'Missing card ' + id)
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  async function midpoint() {
    const path = link('A', 'C').locator('.react-flow__edge-path')
    await path.waitFor()
    const point = await path.evaluate((p) => {
      const pt = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM())
      return { x: pt.x, y: pt.y, d: p.getAttribute('d') }
    })
    if (dark) assert.match(point.d, /[Cc]/, 'Expected a curved SVG edge in dark mode')
    return { x: point.x, y: point.y }
  }
  async function drag(id, point, action) {
    const start = await center(id)
    assert.equal(
      await page.evaluate(
        (p) => document.elementFromPoint(p.x, p.y)?.closest('[data-card]')?.dataset.card,
        start,
      ),
      actual(id),
    )
    if (touch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
      for (let i = 1; i <= 20; i++) {
        const p = {
          x: start.x + ((point.x - start.x) * i) / 20,
          y: start.y + ((point.y - start.y) * i) / 20,
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] })
      }
    } else {
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(point.x, point.y, { steps: 20 })
    }
    await page.waitForTimeout(140)
    const moved = await center(id)
    assert(Math.hypot(moved.x - start.x, moved.y - start.y) > 12, 'Gesture did not move the card')
    if (action === 'insert' || action === 'escape') {
      await hint.filter({ hasText: '松开插入' }).waitFor()
      assert.equal(await link('A', 'C').count(), 1, 'Connection was removed before release')
      if (action === 'escape') {
        await page.keyboard.down('Alt')
        await page.getByText('只移动卡片，保留所有连线').waitFor()
        await page.keyboard.up('Alt')
        await hint.filter({ hasText: '松开插入' }).waitFor()
        await page.keyboard.press('Escape')
      }
    } else if (action === 'blank') {
      assert.equal(await hint.count(), 0, 'False-positive splice on empty canvas')
    } else {
      assert.equal(await hint.filter({ hasText: '松开插入' }).count(), 0, 'Invalid splice offered')
    }
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    else await page.mouse.up()
    await hint.waitFor({ state: 'hidden' })
    assert(!(await sheet.isVisible()), 'Drop unexpectedly opened a dialog')
    assert.equal(await page.locator('.drawer').count(), 0, 'Drop unexpectedly opened a conversation')
  }
  async function checkDOM() {
    for (const [a, b] of [
      ['root', 'A'],
      ['root', 'B'],
      ['A', 'B'],
      ['B', 'C'],
      ['C', 'D'],
    ]) {
      await link(a, b).waitFor({ state: 'attached' })
    }
    assert.equal(await link('A', 'C').count(), 0)
    const drawEdges = await edges()
    assert.equal(drawEdges.length, previousEdges.length + 5)
    assert(
      previousEdges.every((e) => drawEdges.includes(e)),
      'A different project lost a wire',
    )
    assert.deepEqual((await cards()).sort(), [...previousCards, ...aliases.values()].sort())
    const bounds = await page.locator('[data-card]').evaluateAll((items) =>
      items.map((el) => {
        const { top, right, bottom, left } = el.getBoundingClientRect()
        return { id: el.dataset.card, top, right, bottom, left }
      }),
    )
    for (const [i, a] of bounds.entries())
      for (const b of bounds.slice(i + 1)) {
        const dx = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const dy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        assert(dx < 0.5 || dy < 0.5, 'Overlapping cards: ' + a.id + ' / ' + b.id)
      }
  }
  function checkData(data, before) {
    assert.deepEqual(data.conversations, before.conversations, 'Messages or their IDs were changed')
    const unchanged = before.edges.filter((e) => !(e.source === actual('A') && e.target === actual('C')))
    for (const e of unchanged)
      assert.deepEqual(
        data.edges.find((w) => e.id === w.id),
        e,
      )
    assert(!data.edges.some((e) => e.source === actual('A') && e.target === actual('C')))
    for (const [a, b] of [
      ['A', 'B'],
      ['B', 'C'],
    ]) {
      const edge = data.edges.find((e) => e.source === actual(a) && e.target === actual(b))
      assert.equal(edge?.data.mode, 'full')
      assert.notEqual(edge.data.enabled, false)
    }
    assert.equal(data.nodes.length, 5)
    assert.equal(data.edges.length, 5)
  }
  async function preview() {
    await fit()
    await card('C').click()
    const panel = page.locator('.inherit-panel')
    await panel.getByRole('button', { name: '预览', exact: true }).click()
    await sheet.locator('.prompt pre').first().waitFor()
    const text = (await sheet.locator('.prompt pre').allTextContents()).join('\n')
    const tokens = text.match(/ROOT_BACKGROUND|[ABCD]_(?:QUESTION|ANSWER)/g)
    assert.deepEqual(
      tokens,
      ['ROOT_BACKGROUND', 'A_QUESTION', 'A_ANSWER', 'B_QUESTION', 'B_ANSWER', 'C_QUESTION', 'C_ANSWER'],
      'C should inherit A and B in order, without duplicate root or downstream D',
    )
    await sheet.getByTitle('关闭', { exact: true }).click()
    await panel.getByTitle('取消选择').click()
  }

  try {
    step('Import synthetic graph and reject D → C cycle')
    await page.goto(base + '/?view=' + (dark ? 'graph' : 'studio'))
    await card('plan').waitFor()
    await page.locator('.react-flow__edge').first().waitFor()
    await settle()
    await load()
    const before = await backup()
    await drag('D', await midpoint(), 'reject')
    await page.waitForTimeout(350)
    assert.deepEqual(await backup(), before, 'Cycle rejection failed to restore graph or position')

    step('Insert B at path midpoint and undo immediately')
    await drag('B', await midpoint(), 'insert')
    await button('撤销插入').waitFor()
    await checkDOM()
    await button('撤销插入').click()
    await link('A', 'C').waitFor()
    await page.waitForTimeout(350)
    assert.deepEqual(
      await backup(),
      before,
      'Undo must restore all nodes, positions, messages and edges',
    )

    const blankY = (await center('B')).y
    if (!touch) {
      step('Cancel a highlighted insertion with Escape and move across the line using Alt')
      await drag('B', await midpoint(), 'escape')
      assert.deepEqual(await backup(), before, 'Escape must restore the entire graph')
      await page.keyboard.down('Alt')
      await drag('B', await midpoint(), 'blank')
      await page.keyboard.up('Alt')
      const alt = await backup()
      assert.deepEqual(alt.edges, before.edges)
      assert.notDeepEqual(
        alt.nodes.find((n) => n.id === actual('B')).position,
        before.nodes.find((n) => n.id === actual('B')).position,
      )
    }
    step('Move B onto empty canvas without editing the graph')
    await fit()
    const blank = { x: (await center('C')).x, y: blankY }
    assert(
      await page.evaluate(
        (p) => document.elementFromPoint(p.x, p.y)?.classList.contains('react-flow__pane'),
        blank,
      ),
    )
    await drag('B', blank, 'blank')
    const moved = await backup()
    const position = (data) => data.nodes.find((n) => n.id === actual('B')).position
    assert.notDeepEqual(position(moved), position(before))
    assert.deepEqual(moved.edges, before.edges)
    assert.deepEqual(moved.conversations, before.conversations)
    assert.deepEqual(
      moved.nodes.filter((n) => n.id !== actual('B')),
      before.nodes.filter((n) => n.id !== actual('B')),
    )

    step('Insert again, preview C, and verify persistence after reload')
    await drag('B', await midpoint(), 'insert')
    await checkDOM()
    const result = await backup()
    checkData(result, before)
    await preview()
    await settle()
    await page.reload()
    await card('C').waitFor()
    await fit()
    await checkDOM()
    assert.deepEqual(await backup(), result, 'Reload changed the saved splice')
    await preview()

    step('Refuse to relax a selected-message link into a full-context link')
    await load(true)
    const limited = await backup()
    const selected = limited.edges.find((e) => e.source === actual('A') && e.target === actual('C'))
    const answer = limited.conversations[actual('A')].messages.find((m) => m.content === 'A_ANSWER')
    assert(answer && answer.id !== 'A_2', 'Colliding message ID should be remapped')
    assert.equal(selected.data.mode, 'selected')
    assert.deepEqual(selected.data.messageIds, [answer.id], 'Selected link lost the remapped message')
    await drag('B', await midpoint(), 'reject')
    await page.waitForTimeout(350)
    assert.deepEqual(await backup(), limited, 'Limited link or card position changed on failed drop')
    assert.deepEqual(problems, [])
    step('PASS')
  } catch (e) {
    console.error('FAIL ' + variant + ' ' + phase, problems)
    console.error((await page.locator('body').innerText()).slice(-1000))
    throw e
  } finally {
    await context.close()
  }
}

try {
  const failures = []
  for (const mode of [
    { touch: false, dark: false },
    { touch: true, dark: false },
    { touch: false, dark: true },
  ]) {
    try {
      await check(mode)
    } catch (error) {
      failures.push(error)
      console.error(error.message)
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Drag-to-insert browser regression failed')
} finally {
  await browser.close()
}
