// Run after building with CHROMIUM pointing to Chrome for Testing.
// Every request is fulfilled from synthetic fixtures or local build files.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { exerciseViews } from './codexViews.mjs'
import { exerciseProjectLinks } from './projectLinks.mjs'

const dist = process.env.XUTU_DIST || fileURLToPath(new URL('../../dist/', import.meta.url))
const out = process.env.XUTU_BIG_OUT || (await mkdtemp(join(tmpdir(), 'xutu-desktop-')))
await mkdir(out, { recursive: true })
console.log('Screenshots', resolve(out))
const origin = 'http://127.0.0.1:58679'
const groups = [
  ['城市声景', 4, ['清晨的菜市场', '沿河录音路线', '听众地图交互', '街坊访谈提纲']],
  ['山野手册', 4, ['林间步道导览', '植物图鉴排版', '自然笔记插画', '四季配色方案']],
  ['南岸影展', 5, ['周末放映表', '露天场地布置', '映后访谈', '招募放映员', '入场指引']],
  ['深夜书店', 2, ['周五读书会', '橱窗选书清单']],
  ['海岛旅行', 14],
  ['沿江骑行', 18],
  ['旧城档案', 21],
  ['工作室改造', 26],
  ['风物季刊', 13],
  ['社区花园', 15],
  ['田野笔记', 19],
  ['播客剪辑', 14],
  ['山川字体', 12],
  ['蓝晒工坊', 16],
  ['咖啡年鉴', 22],
  ['候鸟观察', 12],
  ['小剧场', 17],
  ['木作课程', 17],
  ['最近', 16],
]
const topics = [
  '春季选题',
  '封面草图',
  '照片整理',
  '文字校改',
  '时间安排',
  '样本收集',
  '报名说明',
  '内容目录',
  '路线规划',
  '场地清单',
  '预算明细',
  '进度回顾',
  '拍摄计划',
  '色彩卡片',
  '采访对象',
  '活动海报',
  '场记整理',
  '合作方案',
  '一页简介',
  '参与反馈',
  '图文编排',
  '周末安排',
  '标题备选',
  '版本对照',
  '场景插画',
  '小组讨论',
]
const projects = groups.map(([name], i) => ({
  id: i === 18 ? 'codex-recent' : 'codex-' + (i + 1).toString(16).padStart(24, '0'),
  name,
}))
const thread = (i, project, title) => ({
  id: '019f9900-0000-7000-8000-' + String(i).padStart(12, '0'),
  projectId: project.id,
  projectName: project.name,
  title,
  updatedAt: Date.parse('2026-12-23T11:40:00+08:00') / 1000 - i * 67000,
})
const threads = []
for (const [p, [name, count, titles]] of groups.entries()) {
  for (let j = 0; j < count; j++) {
    threads.push(
      thread(
        threads.length + 1,
        projects[p],
        titles?.[j] ?? (p === 18 ? topics[j] : name + ' · ' + topics[j]),
      ),
    )
  }
}
assert.equal(threads.length, 267)
const extra = thread(0, projects[3], '冬夜朗读计划')
const projectLinks = process.argv.includes('--project-links')
if (projectLinks) {
  projects.splice(3)
  threads.splice(13)
}
const issues = []
const bodies = []
let catalogGate
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
})
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  serviceWorkers: 'block',
  deviceScaleFactor: 1,
  colorScheme: 'light',
})
const page = await context.newPage()
page.setDefaultTimeout(8000)
page.on('pageerror', (e) => issues.push(e.message))
await context.addInitScript(() => {
  window.hostCalls = []
  Object.defineProperty(window, 'webkit', {
    value: { messageHandlers: { xutu: { postMessage: (value) => window.hostCalls.push(value) } } },
  })
})
await context.route('**/*', async (route) => {
  const req = route.request()
  const { origin: host, pathname } = new URL(req.url())
  if (host === origin) {
    if (req.method() === 'POST' && pathname === '/api/codex/catalog') {
      if (catalogGate) await catalogGate.promise
      return route.fulfill({ json: { projects, threads, grouping: 'projects' } })
    }
    if (req.method() === 'POST' && pathname === '/api/codex/watch') {
      const { ids } = req.postDataJSON()
      if (ids.some((id) => !bodies.includes(id))) issues.push('watch without a prior open')
      return route.fulfill({
        json: {
          threads: threads
            .filter((t) => ids.includes(t.id))
            .map(({ id, updatedAt }) => ({ id, updatedAt })),
        },
      })
    }
    if (req.method() === 'POST' && pathname === '/api/codex/sync') {
      const { id } = req.postDataJSON()
      bodies.push(id)
      return route.fulfill({
        json: {
          thread: {
            ...threads.find((t) => t.id === id),
            busy: false,
            messages: [{ role: 'user', content: projectLinks ? '录音时间为早上七点。' : '只读取这一段' }],
          },
        },
      })
    }
    if (req.method() === 'GET') {
      if (pathname === '/api/status')
        return route.fulfill({ json: { name: 'threadmap', codex: true } })
      const file = pathname === '/' ? 'index.html' : pathname.slice(1)
      if (/^(?:index\.html|mark\.svg|themes\/(?:(?:pine|night|prism|lake-(?:day|night))\.png|(?:ink|silk)-(?:pine|night|prism|paper)\.webp)|assets\/[\w.-]+\.(?:js|css|woff2|svg|png))$/.test(file)) {
        const body = await readFile(join(dist, file))
        const type = {
          html: 'text/html; charset=utf-8',
          js: 'text/javascript',
          css: 'text/css',
          svg: 'image/svg+xml',
          png: 'image/png',
          webp: 'image/webp',
          woff2: 'font/woff2',
        }
        return route.fulfill({ body, contentType: type[file.split('.').at(-1)] })
      }
    }
  }
  issues.push('Blocked ' + req.method() + ' ' + req.url())
  return route.abort()
})
await context.routeWebSocket('**/*', (ws) => {
  issues.push('Blocked WebSocket ' + ws.url())
  ws.close()
})

const button = (name) => page.getByRole('button', { name, exact: true })
const card = (title) =>
  page.locator('[data-card]').filter({
    has: page.getByRole('heading', { name: title, exact: true }),
  })
const banner = page.getByLabel('Codex 会话目录', { exact: true })
const response = () => page.waitForResponse((r) => r.url() === origin + '/api/codex/catalog')
async function shot(name, ms = 550) {
  await page.mouse.move(1438, 956)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(ms)
  await page.screenshot({ path: join(out, name + '.png') })
  const summary = await page.locator('[data-card]').evaluateAll((nodes) => {
    const screen = document.querySelector('.react-flow__pane').getBoundingClientRect()
    const visible = []
    for (const node of nodes) {
      const { x, y, width, height } = node.getBoundingClientRect()
      if (
        x >= screen.left &&
        x + width <= screen.right &&
        y >= screen.top &&
        y + height <= screen.bottom
      )
        visible.push(node.querySelector('h2,h3').textContent)
    }
    return { zoom: Math.round(nodes[0].getBoundingClientRect().width / 2.6) + '%', visible }
  })
  console.log(name, summary.zoom, summary.visible.length, 'visible cards')
}
const back = button('返回 Codex')
const status = page.locator('header .project-status .title-btn')
const folder = (name) => page.locator('.nav-folder').filter({ hasText: name })
const projectRoot = (name) =>
  page.locator('[data-project-root="true"]').filter({
    has: page.getByRole('heading', { name, exact: true }),
  })
async function checkGroup(name, conversations, expanded) {
  const target = folder(name)
  await page.waitForFunction(
    ({ name, expanded }) => {
      const shown = document.querySelector('.current-project .nav-folder')
      return (
        shown?.querySelector('b').textContent === name && shown.ariaExpanded === String(expanded)
      )
    },
    { name, expanded },
  )
  assert.equal(await status.locator(':scope > span').textContent(), name)
  assert.equal(await status.locator('em').textContent(), expanded ? '已展开' : '已折叠')
  assert.match(await status.locator('small').innerText(), new RegExp(conversations + ' 段对话'))
  const id = await projectRoot(name).getAttribute('data-owner')
  assert.equal(
    await page.locator('[data-owner="' + id + '"][data-project-root="false"]').count(),
    expanded ? conversations : 0,
  )
  assert.equal(await target.getAttribute('aria-expanded'), String(expanded))
  assert.equal(await page.getByRole('dialog').count(), 0)
}
const marked = page.locator('[data-codex-current]')
const viewport = () => page.locator('.react-flow__viewport').evaluate((el) => el.style.transform)
async function enter(id) {
  const visit = await page.evaluate((threadId) => {
    const visit = crypto.randomUUID()
    window.dispatchEvent(new CustomEvent('xutu-entry', { detail: { threadId, visit } }))
    return visit
  }, id)
  await page.waitForFunction(
    (v) => document.querySelector('button.native-back')?.dataset.visit === v,
    visit,
  )
}
async function assertCentered(thread) {
  await page.waitForFunction((title) => {
    const el = document.querySelector('[data-codex-current]')
    const b = el?.getBoundingClientRect(),
      m = document.querySelector('.mapBox')?.getBoundingClientRect()
    return (
      !!b &&
      b.width >= 229 &&
      Math.abs(b.x + b.width / 2 - m.x - m.width / 2) < 3 &&
      Math.abs(b.y + b.height / 2 - m.y - m.height / 2) < 3 &&
      el.querySelector('h3')?.textContent === title &&
      (window.innerWidth <= 1040
        ? !document.querySelector('.project-tree')
        : document.querySelector('[data-tree-node].current')?.dataset.treeNode === el.dataset.card)
    )
  }, thread.title)
  assert.equal(await marked.count(), 1)
  assert.equal(await page.locator('.drawer').count(), 0)
}
async function graph() {
  return page.evaluate(async () => {
    const get = (req) =>
      new Promise((r, j) => {
        req.onsuccess = () => r(req.result)
        req.onerror = () => j(req.error)
      })
    const db = await get(indexedDB.open('xutu.db'))
    const entry = await get(db.transaction('canvas').objectStore('canvas').get('main'))
    db.close()
    return entry.data
  })
}
async function restoreLayout() {
  await button('撤销整理').click()
  await page.waitForTimeout(340)
}
function noOverlap(nodes) {
  for (const [i, a] of nodes.entries())
    for (const b of nodes.slice(0, i)) {
      assert(
        Math.abs(a.position.x - b.position.x) >= 260 ||
          Math.abs(a.position.y - b.position.y) >= 148,
        'overlap ' + a.data.topic + ' and ' + b.data.topic,
      )
    }
}
async function exerciseLibrary() {
  await banner.getByText(/18 个项目.*267 段会话/).waitFor()
  await button('整理画布').waitFor()
  await page.waitForTimeout(450)
  const selected = threads.filter((t) => t.projectId === projects[7].id).at(-3)
  const neighbor = threads[threads.indexOf(selected) - 1]
  assert.equal(await card(selected.title).count(), 0, 'starts folded')
  await enter(selected.id)
  await assertCentered(selected)
  await shot('entered')
  const initialGraph = await graph()
  await folder('工作室改造').click()
  await checkGroup('工作室改造', 26, false)
  await shot('folded')
  await folder('工作室改造').click()
  await checkGroup('工作室改造', 26, true)
  await shot('folder-click')
  const projectView = await viewport()
  await projectRoot('工作室改造').locator('h2').click()
  await checkGroup('工作室改造', 26, false)
  await projectRoot('工作室改造').locator('p').click()
  await checkGroup('工作室改造', 26, true)
  await folder('工作室改造').press('Enter')
  await checkGroup('工作室改造', 26, false)
  await projectRoot('工作室改造').locator('.project-toggle').press('Space')
  await checkGroup('工作室改造', 26, true)
  assert.equal(await viewport(), projectView)
  await status.click()
  await shot('project-status')
  assert(
    await page.locator('header .projects').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  )
  await page.locator('header .projects').getByText('26 段已启用 Codex 同步').waitFor()
  await page
    .locator('header .projects')
    .getByRole('button', { name: '折叠项目', exact: true })
    .click()
  await checkGroup('工作室改造', 26, false)
  await button('当前会话').click()
  await assertCentered(selected)
  await checkGroup('工作室改造', 26, true)
  assert.deepEqual(await graph(), initialGraph)
  const camera = await viewport()
  await card(neighbor.title).click()
  assert.equal(await back.getAttribute('data-thread'), neighbor.id)
  await Promise.all([response(), page.getByTitle('刷新 Codex 会话').click()])
  assert.equal(await back.getAttribute('data-thread'), neighbor.id)
  assert.equal(await viewport(), camera)
  await shot('selected')
  await back.click()
  assert.deepEqual(await page.evaluate(() => window.hostCalls), ['ready', 'close'])
  await enter(selected.id)
  await assertCentered(selected)
  assert.equal(await back.getAttribute('data-thread'), '')
  const initial = await graph()
  await button('整理选项').click()
  await shot('options', 230)
  await button('只整理当前项目').click()
  await button('撤销整理').waitFor()
  await assertCentered(selected)
  await shot('tidy-project')
  const scoped = await graph()
  const group = initial.nodes.find((n) => n.data.external?.conversationId === selected.id).data
    .projectId
  assert.deepEqual(
    scoped.nodes.filter((n) => n.data.projectId !== group),
    initial.nodes.filter((n) => n.data.projectId !== group),
  )
  assert.notDeepEqual(scoped.nodes, initial.nodes)
  assert.deepEqual(scoped.edges, initial.edges)
  assert.deepEqual(scoped.conversations, initial.conversations)
  noOverlap(scoped.nodes)
  await restoreLayout()
  assert.deepEqual((await graph()).nodes, initial.nodes)
  assert.equal(await viewport(), camera)
  await button('整理画布').click()
  await assertCentered(selected)
  await shot('tidy-all')
  const all = await graph()
  assert.deepEqual(all.edges, initial.edges)
  assert.deepEqual(all.conversations, initial.conversations)
  assert.notDeepEqual(all.nodes, initial.nodes)
  noOverlap(all.nodes)
  await button('查看全图').click()
  await shot('overview')
  assert.equal(await page.locator('[data-project-label]').count(), projects.length)
  const overview = await viewport()
  const labels = page.locator('.project-labels')
  await labels.getByRole('button', { name: '展开项目「海岛旅行」' }).click()
  await checkGroup('海岛旅行', 14, true)
  await labels.getByRole('button', { name: '折叠项目「海岛旅行」' }).click()
  await checkGroup('海岛旅行', 14, false)
  assert.equal(await viewport(), overview)
  await status.click()
  await page.locator('header .projects').getByRole('button', { name: '在画布定位' }).click()
  await page.waitForTimeout(400)
  await checkGroup('海岛旅行', 14, true)
  assert.equal(await page.locator('[data-project-label]').count(), 0)
  await button('当前会话').click()
  await assertCentered(selected)
  // A new session discovered after the layout operation must survive undo.
  threads.unshift(extra)
  await Promise.all([response(), page.getByTitle('刷新 Codex 会话').click()])
  await button('定位新会话').waitFor()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(500)
  const undone = await graph()
  assert.equal(undone.nodes.length, initial.nodes.length + 1)
  assert.deepEqual(undone.nodes.slice(0, initial.nodes.length), initial.nodes)
  await enter(extra.id)
  await assertCentered(extra)
  await shot('new')
  if (await button('全部展开').count()) await button('全部展开').click()
  assert.equal(await page.locator('.nav-folder[aria-expanded="true"]').count(), projects.length)
  await page.locator('.mapBox.dense').waitFor()
  await page.waitForTimeout(440)
  await enter(extra.id)
  await assertCentered(extra)
  // Paint containment on large maps must not clip the parts of the ports
  // outside the card. Test hit detection on both sides at reading scale.
  const reachable = await marked.evaluate((card) => {
    const bounds = card.getBoundingClientRect()
    return ['left', 'right'].map((side) => {
      const port = card.querySelector('.react-flow__handle-' + side)
      const r = port.getBoundingClientRect()
      const x = side === 'left' ? bounds.left - 3 : bounds.right + 3
      return port.contains(document.elementFromPoint(x, r.y + r.height / 2))
    })
  })
  assert.deepEqual(reachable, [true, true], 'both ports remain accessible on a dense canvas')
  console.log('PASS dense canvas, re-centering and both connection ports')
  await button('全部收起').click()
  assert.equal(await page.locator('.nav-folder[aria-expanded="true"]').count(), 0)
  await page.waitForTimeout(350)
  await enter(selected.id)
  await assertCentered(selected)
  const before = await viewport()
  await enter('not-a-thread')
  assert.equal(await marked.count(), 0)
  assert.equal(await viewport(), before)
  // A not-yet-cached target can be resolved after the catalog arrives.
  const delayed = thread(800, projects[6], '刚刚创建的街巷地图')
  threads.unshift(delayed)
  await enter(delayed.id)
  await assertCentered(delayed)
  await shot('just-created')
  // A click while discovery is pending takes precedence over the delayed target.
  const late = thread(801, projects[2], '海报试印')
  await enter(selected.id)
  await assertCentered(selected)
  await page.waitForFunction(() => !document.querySelector('[title="刷新 Codex 会话"]').disabled)
  const stable = await viewport()
  const arrives = response()
  catalogGate = Promise.withResolvers()
  threads.unshift(late)
  await enter(late.id)
  await card(neighbor.title).click()
  catalogGate.resolve()
  await arrives
  await button('当前会话').waitFor()
  assert.equal(await viewport(), stable)
  assert.equal(await back.getAttribute('data-thread'), neighbor.id)
  assert.equal(await marked.count(), 0)
  await button('当前会话').click()
  await assertCentered(late)
  // Context menu and persistent undo remain available after dismissing the toast.
  await page.locator('.current-project .project-row').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '整理此项目' }).click()
  await page.getByTitle('关闭整理提示').click()
  await button('整理选项').click()
  await button('撤销上次整理').click()
  await assertCentered(late)
  await page.setViewportSize({ width: 640, height: 740 })
  await enter(extra.id)
  await assertCentered(extra)
  await shot('narrow')
  await page.getByTitle('显示侧栏').click()
  await folder('深夜书店').click()
  await checkGroup('深夜书店', 3, false)
  await folder('深夜书店').click()
  await checkGroup('深夜书店', 3, true)
  await page.getByTitle('收起侧栏').click()
  await status.click()
  await shot('narrow-status')
  assert(
    await page.locator('header .projects').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  )
  assert(
    await page
      .locator('.react-flow__viewport')
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a > 0.4),
  )
  await status.click()
  for (const width of [480, 390, 320]) {
    await page.setViewportSize({ width, height: 630 })
    assert(
      await status.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const count = el.querySelector('small')
        return (
          r.right <= innerWidth &&
          r.left > 0 &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
          count.scrollWidth <= count.clientWidth + 1 &&
          el.querySelector('em').offsetWidth > 0
        )
      }),
    )
    await status.click()
    assert(
      await page.locator('header .projects').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    await status.click()
  }
  assert.deepEqual(bodies, [])
  await page.setViewportSize({ width: 1440, height: 960 })
  await enter(selected.id)
  await marked.getByRole('heading').waitFor()
  await button('当前会话').click()
  await page.waitForTimeout(340)
  await page.evaluate(() => {
    const probe = new MutationObserver(() => {
      const frame = document.querySelector('.conversation-reveal')
      if (!frame) return
      window.chatReveal =
        !document.querySelector('.mapBox,.fold-departures,[data-card]') &&
        getComputedStyle(frame).pointerEvents === 'none' &&
        frame.getAttribute('aria-hidden') === 'true' &&
        frame.getAnimations().length > 0
      probe.disconnect()
    })
    probe.observe(document.querySelector('main'), { childList: true })
  })
  const beforeJump = await page.evaluate(() => window.hostCalls.length)
  const directVisit = await back.getAttribute('data-visit')
  await card(neighbor.title).click()
  await page.locator('.inherit-panel').waitFor()
  assert.equal(await page.evaluate(() => window.hostCalls.length), beforeJump)
  await card(neighbor.title).dblclick()
  assert.deepEqual(await page.evaluate((n) => window.hostCalls.slice(n), beforeJump), [
    'open:' + directVisit + ':' + neighbor.id,
  ])
  assert.equal(await page.locator('.drawer').count(), 0)
  await button('画布内聊').click()
  await page.locator('.drawer').getByText('只读取这一段', { exact: true }).waitFor()
  assert(await page.evaluate(() => window.chatReveal))
  assert.equal(await back.getAttribute('data-thread'), neighbor.id)
  await page.locator('.drawer textarea').fill('还没写完的草稿')
  await folder('工作室改造').click()
  assert.equal(await folder('工作室改造').getAttribute('aria-expanded'), 'false')
  await folder('候鸟观察').click()
  assert.equal(await status.locator('span').textContent(), '工作室改造')
  assert.equal(await page.locator('.drawer textarea').inputValue(), '还没写完的草稿')
  assert.equal(await back.getAttribute('data-thread'), neighbor.id)
  await back.click()
  await enter(extra.id)
  await page.locator('.drawer').waitFor({ state: 'detached' })
  await page.waitForFunction(
    () => document.querySelector('[data-codex-current] h3')?.innerText === '冬夜朗读计划',
  )
  assert.equal(await back.getAttribute('data-thread'), '')
  await enter(neighbor.id)
  const previousCamera = await viewport()
  await card(neighbor.title).click()
  await button('画布内聊').click()
  await page.locator('.drawer textarea').waitFor()
  assert.equal(await page.locator('.drawer textarea').inputValue(), '还没写完的草稿')
  await button('返回画布').click()
  await card(neighbor.title).waitFor()
  await page.waitForFunction(
    () => !!document.querySelector('.current .locate-ring')?.getAnimations().length,
  )
  assert.equal(await page.locator('.drawer,.conversation-reveal,.fold-departures').count(), 0)
  assert.equal(await viewport(), previousCamera)
  console.log(
    'PASS conversation reveal without map controls, draft preserved, camera and card restored',
  )
  assert.deepEqual([...new Set(bodies)], [neighbor.id])
  await enter(selected.id)
  await page.getByTitle('切换界面').click()
  await button('深色画布').click()
  await button('当前会话').click()
  await button('整理画布').click()
  await button('撤销整理').waitFor()
  await shot('dark')
  assert.equal(await marked.locator('h3').innerText(), selected.title)
  await restoreLayout()
  await exerciseViews({
    page,
    button,
    folder,
    projectRoot,
    status,
    shot,
    graph,
    enter,
    selected,
    response,
    addSession: () => threads.unshift(thread(805, projects[7], '收纳尺寸和复测清单')),
  })
  assert.deepEqual([...new Set(bodies)], [neighbor.id])
  assert.deepEqual(issues, [])
  console.log(
    'PASS desktop matching, distinct selection, no refocus on polling, late entry, both arrangements and undo',
  )
}
try {
  await Promise.all([response(), page.goto(origin + '/?codex=1&overlay=1')])
  if (projectLinks) {
    await exerciseProjectLinks({ page, card, projectRoot, button, enter, shot, graph, threads, bodies, response })
    assert.deepEqual(issues, [])
  } else await exerciseLibrary()
} catch (e) {
  console.error('issues', issues)
  await shot('failure', 90).catch(() => {})
  throw e
} finally {
  await browser.close()
}
