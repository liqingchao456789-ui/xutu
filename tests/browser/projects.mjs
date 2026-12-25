// Run with node tests/browser/projects.mjs against the shared-canvas build.
// Only synthetic projects and the example bundled with the app are used.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:43127'
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  serviceWorkers: 'block',
  acceptDownloads: true,
})
const problems = []
await context.route('**/*', (route) => {
  const request = route.request()
  const url = new URL(request.url())
  if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
  if (url.origin === base && request.method() === 'GET') {
    if (url.pathname === '/api/status')
      return route.fulfill({ json: { name: 'threadmap', codex: false } })
    if (!url.pathname.startsWith('/api/')) return route.continue()
  }
  problems.push('Blocked ' + request.method() + ' ' + url.pathname)
  return route.abort()
})
const page = await context.newPage()
page.on('pageerror', (e) => problems.push(e.message))
page.setDefaultTimeout(4500)
const card = (id) => page.locator('[data-card="' + id + '"]')
const pane = page.locator('.react-flow__pane')
const drawer = page.locator('.drawer')
const draft = drawer.getByLabel('消息内容', { exact: true })
const sheet = page.getByRole('dialog')
const menu = page.getByRole('menu')
const item = (text) => menu.getByRole('menuitem').filter({ hasText: text }).first()
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const title = (text) => page.getByTitle(text, { exact: true }).filter({ visible: true }).first()
const group = (name) =>
  page.locator('.project-group').filter({
    has: page.locator('[data-tree-project] .nav-folder b').filter({ hasText: name }),
  })
const project = (name) => group(name).locator('[data-tree-project] .nav-folder')
const arrow = (name) => group(name).locator('.project-row .fold-arrow')
const root = (name) =>
  page.locator('[data-card][data-project-root="true"]').filter({
    has: page.locator('h2').filter({ hasText: name }),
  })
const mapArrow = (name) => root(name).locator('.fold-project')
const cardsOf = (id) => page.locator('[data-card][data-owner="' + id + '"]')
const projectName = 'QA-762 独立项目'
const brief = 'QA-762 仅此项目可引用的项目说明'
const sampleDraft = 'QA-762 示例项目未发草稿'
const newDraft = 'QA-762 新建项目未发草稿'
const firstNote = 'QA-762 第一段记录'
const branchNote = 'QA-762 继承第一段'
const independentNote = 'QA-762 单独记录'
const otherNote = 'QA-762 从未激活目录进入'
let phase = '',
  sample = ''
function step(text) {
  phase = text
  console.log('→', text)
}

async function saved() {
  await page.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await page.locator('.storage-error').count(), 0)
}
async function expectMap(name, count, otherCount = 0) {
  await project(name).and(page.locator('[aria-current="true"]')).waitFor()
  assert(!(await drawer.isVisible()))
  // Project focus may pan the other group out of view. It stays mounted on the same canvas.
  const expected = [[name, count]]
  if (otherCount) expected.push([name === sample ? projectName : sample, otherCount])
  await page.waitForFunction(
    (n) => document.querySelectorAll('[data-card]').length === n,
    count + otherCount,
  )
  assert.equal(await page.locator('[data-project-root="true"]').count(), expected.length)
  for (const [title, total] of expected) {
    const id = await group(title).getAttribute('data-project-id')
    assert(id)
    assert.equal(await root(title).getAttribute('data-owner'), id)
    assert.equal(await cardsOf(id).count(), total, 'Wrong number of cards for ' + title)
    if (expected.length > 1) {
      const labels = await cardsOf(id).locator('.owner-label').allTextContents()
      assert.deepEqual(labels, Array(total - 1).fill(title))
    }
  }
}
async function settleMap() {
  if (await title('取消选择').isVisible()) await title('取消选择').click()
  await title('适应画布').click()
  await page.waitForTimeout(370)
}
async function rightClick(target) {
  if (target) await target.click({ button: 'right' })
  else {
    const point = await pane.evaluate((el) => {
      const box = el.getBoundingClientRect()
      for (const px of [0.83, 0.72, 0.17, 0.5, 0.33])
        for (const py of [0.5, 0.3, 0.7, 0.17, 0.82]) {
          const x = Math.round(box.x + box.width * px),
            y = Math.round(box.y + box.height * py)
          if (document.elementFromPoint(x, y) === el) return { x, y }
        }
    })
    assert(point, 'No blank pane exposed')
    await page.mouse.click(point.x, point.y, { button: 'right' })
  }
  await menu.waitFor()
  await item('新建对话').waitFor()
  await item('新建项目').waitFor()
  const rect = await menu.boundingBox()
  assert(
    rect &&
      rect.x >= 0 &&
      rect.y >= 0 &&
      rect.x + rect.width <= 1441 &&
      rect.y + rect.height <= 901,
    'Context menu extends offscreen',
  )
}
async function chooseItem(text) {
  await item(text).click()
  await menu.waitFor({ state: 'hidden' })
}
async function locateProject(name) {
  await rightClick(project(name))
  await chooseItem('在画布定位')
  await page.waitForTimeout(320)
}
async function record(text) {
  await draft.waitFor()
  assert.equal(await draft.inputValue(), '', 'A fresh session inherited a foreign draft')
  await draft.fill(text)
  await button('记录', drawer).click()
  await drawer.locator('.message').filter({ hasText: text }).waitFor()
}
async function preview() {
  await title('预览实际发送的上下文').click()
  await sheet.locator('.prompt pre').first().waitFor()
  const text = (await sheet.locator('.prompt pre').allTextContents()).join('\n')
  await sheet.getByTitle('关闭', { exact: true }).click()
  return text
}
async function returnMap() {
  await button('返回画布').click()
  await card('root').waitFor()
  await drawer.waitFor({ state: 'hidden' })
  await page.waitForTimeout(230)
  if (await title('取消选择').isVisible()) await title('取消选择').click()
}
async function backup(whole = false) {
  await saved()
  await title('导入、备份与设置').click()
  const wait = page.waitForEvent('download')
  await button(whole ? '导出整个画布' : '导出项目备份', page.locator('.dropdown')).click()
  const file = await wait
  const stream = await file.createReadStream(),
    parts = []
  for await (const chunk of stream) parts.push(chunk)
  const result = JSON.parse(Buffer.concat(parts).toString('utf8'))
  assert.equal(result.type, whole ? 'xutu-canvas' : 'xutu-project')
  return whole ? result : result.data
}
function noteId(data, note, source) {
  const matches = Object.values(data.conversations).filter((c) =>
    c.messages.some((m) => m.content === note),
  )
  assert.equal(matches.length, 1, 'Missing or duplicate note ' + note)
  const id = matches[0].nodeId
  assert.deepEqual(
    data.edges.filter((e) => e.target === id).map((e) => e.source),
    [source],
  )
  return id
}
async function assertTree(name, expanded, total) {
  await group(name)
    .locator('.project-row .fold-arrow[aria-expanded="' + expanded + '"]')
    .waitFor()
  assert.equal(await group(name).locator('.tree button').count(), expanded ? total : 0)
}
async function foldTree(name, expanded, total) {
  if ((await arrow(name).getAttribute('aria-expanded')) !== String(expanded))
    await arrow(name).click()
  await assertTree(name, expanded, total)
}
async function foldMap(name, expanded, total, otherCount) {
  await settleMap()
  await mapArrow(name).click()
  await root(name)
    .locator('.fold-project[aria-expanded="' + expanded + '"]')
    .waitFor()
  await expectMap(name, expanded ? total : 1, otherCount)
  await page.waitForTimeout(250)
}

async function dragFoldedGroup(name) {
  const pid = await root(name).getAttribute('data-owner')
  const rootId = await root(name).getAttribute('data-card')
  assert(pid && rootId && rootId !== 'root')
  assert.equal(await cardsOf(pid).count(), 1)
  const before = await backup(true)
  assert.deepEqual(before.folded, [pid])
  const old = before.data.nodes.find((n) => n.id === rootId)
  assert(old.data.projectRoot)
  const members = before.data.nodes.filter((n) => n.data.projectId === pid)
  const others = before.data.nodes.filter((n) => n.data.projectId !== pid)
  assert(members.length > 1 && others.length > 1)
  // Move toward open space, clear of toolbar controls and the other group's cards.
  const box = await root(name).boundingBox(),
    viewport = await pane.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2,
    zoom = box.width / 260
  const move = [
    [64, 54],
    [-64, 54],
    [64, -54],
    [-64, -54],
    [0, 44],
    [0, -44],
    [24, 0],
    [-24, 0],
  ].find(
    ([dx, dy]) =>
      x + dx > viewport.x + 36 &&
      x + dx < viewport.x + viewport.width - 36 &&
      y + dy > viewport.y + 36 &&
      y + dy < viewport.y + viewport.height - 36 &&
      members.every((m) =>
        others.every(
          (n) =>
            Math.abs(m.position.x + dx / zoom - n.position.x) > 265 ||
            Math.abs(m.position.y + dy / zoom - n.position.y) > 153,
        ),
      ),
  )
  assert(move, 'No free location for moving the folded group')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + move[0], y + move[1], { steps: 18 })
  await page.mouse.up()
  await page.waitForTimeout(210)
  assert(!(await sheet.isVisible()))
  const after = await backup(true)
  const moved = after.data.nodes.find((n) => n.id === rootId)
  const dx = moved.position.x - old.position.x,
    dy = moved.position.y - old.position.y
  assert(Math.hypot(dx, dy) > 10, 'Root was not moved')
  assert.equal(after.data.nodes.length, before.data.nodes.length)
  for (const prior of before.data.nodes) {
    const next = after.data.nodes.find((n) => n.id === prior.id)
    if (prior.data.projectId !== pid)
      assert.deepEqual(next, prior, 'Moving one group moved the other')
    else {
      assert.deepEqual(next.data, prior.data)
      assert(
        Math.abs(next.position.x - prior.position.x - dx) < 0.001,
        'Different x offset for ' + prior.id,
      )
      assert(
        Math.abs(next.position.y - prior.position.y - dy) < 0.001,
        'Different y offset for ' + prior.id,
      )
    }
  }
  assert.deepEqual(after.data.edges, before.data.edges)
  assert.deepEqual(after.data.conversations, before.data.conversations)
  assert.deepEqual(after.folded, before.folded)
  return after
}

try {
  step('Keep an unsent demo draft and verify Escape dismisses the canvas menu')
  await page.goto(base)
  await card('stay').waitFor()
  sample = (await card('root').locator('h2').textContent()).trim()
  const sampleBefore = await backup()
  const demoCount = sampleBefore.nodes.length
  await settleMap()
  await card('stay').dblclick()
  await draft.fill(sampleDraft)
  await returnMap()
  await rightClick()
  await page.keyboard.press('Home')
  assert(await item('新建对话').evaluate((el) => el === document.activeElement))
  await page.keyboard.press('ArrowDown')
  assert(await item('新建项目').evaluate((el) => el === document.activeElement))
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await expectMap(sample, sampleBefore.nodes.length)

  step('Right-click empty space to create an independent project, then a root conversation')
  await rightClick()
  await chooseItem('新建项目')
  await sheet.getByLabel('项目名称', { exact: true }).fill(projectName)
  await sheet.getByLabel('项目说明', { exact: true }).fill(brief)
  await button('创建项目', sheet).click()
  await expectMap(projectName, 1, demoCount)
  assert.equal(await page.locator('[data-tree-project]').count(), 2)
  await settleMap()
  await rightClick()
  await chooseItem('新建对话')
  await record(firstNote)
  await draft.fill(newDraft)
  await returnMap()
  await expectMap(projectName, 2, demoCount)
  await settleMap()
  const initial = await backup()
  const parent = noteId(initial, firstNote, 'root')
  const projectId = await root(projectName).getAttribute('data-owner')
  const projectRoot = await root(projectName).getAttribute('data-card')
  assert(projectRoot && projectRoot !== 'root')
  assert.equal(await card(parent).getAttribute('data-owner'), projectId)
  noteId((await backup(true)).data, firstNote, projectRoot)
  assert(!JSON.stringify(initial).includes(newDraft))

  step('Card menu distinguishes a branch from a top-level conversation')
  await rightClick(card(parent))
  await chooseItem('从这里创建分支')
  await record(branchNote)
  const branchContext = await preview()
  assert(branchContext.includes(firstNote) && branchContext.includes(brief))
  assert(!branchContext.includes(newDraft))
  await returnMap()
  await settleMap()
  await rightClick(card(parent))
  await item('从这里创建分支').waitFor()
  await chooseItem('新建对话')
  await record(independentNote)
  const own = await preview()
  assert(own.includes(brief) && !own.includes(firstNote) && !own.includes(branchNote))
  await returnMap()
  await settleMap()
  const full = await backup()
  assert.equal(full.nodes.length, 4)
  noteId(full, branchNote, parent)
  noteId(full, independentNote, 'root')
  const all = await backup(true)
  noteId(all.data, branchNote, parent)
  noteId(all.data, independentNote, projectRoot)
  assert.equal(all.data.edges.length, sampleBefore.edges.length + 3)
  for (const n of all.data.nodes.filter((n) => n.data.projectId === projectId)) {
    assert.equal(
      full.nodes.some((local) => local.id === (n.data.projectRoot ? 'root' : n.id)),
      true,
    )
  }

  step('Fold one project independently in the sidebar and canvas while leaving demo cards visible')
  await foldTree(projectName, false, 3)
  await expectMap(projectName, 4, demoCount)
  await foldMap(projectName, false, 4, demoCount)
  await assertTree(projectName, false, 3)
  await foldTree(projectName, true, 3)
  await expectMap(projectName, 1, demoCount)
  assert.deepEqual(await backup(), full)
  assert.deepEqual(await backup(true), { ...all, folded: [projectId] })
  await foldMap(projectName, true, 4, demoCount)
  await assertTree(projectName, true, 3)
  assert.deepEqual(await backup(), full)
  assert.deepEqual(await backup(true), all)
  await rightClick(project(projectName))
  await chooseItem('折叠项目')
  await assertTree(projectName, false, 3)
  await expectMap(projectName, 4, demoCount)
  await foldTree(projectName, true, 3)
  await settleMap()
  await rightClick(root(projectName))
  await chooseItem('折叠项目')
  await expectMap(projectName, 1, demoCount)
  await assertTree(projectName, true, 3)

  step(
    'Right-click the inactive demo project and add a chat there without leaking draft or background',
  )
  await rightClick(project(sample))
  await chooseItem('新建对话')
  await record(otherNote)
  const other = await preview()
  assert(!other.includes(brief) && !other.includes(newDraft) && !other.includes(firstNote))
  await returnMap()
  await expectMap(sample, demoCount + 1, 1)
  const sampleAfter = await backup()
  noteId(sampleAfter, otherNote, 'root')
  assert.deepEqual(sampleAfter.conversations.stay, sampleBefore.conversations.stay)
  await settleMap()
  await card('stay').dblclick()
  assert.equal(await draft.inputValue(), sampleDraft)
  await returnMap()

  step('Preserve folds and unsent drafts when moving the shared camera between projects')
  await project(projectName).click()
  await expectMap(projectName, 1, demoCount + 1)
  await foldMap(projectName, true, 4, demoCount + 1)
  await settleMap()
  await card(parent).dblclick()
  assert.equal(await draft.inputValue(), newDraft)
  await returnMap()
  await foldMap(projectName, false, 4, demoCount + 1)
  await foldTree(projectName, false, 3)
  const beforeReload = await backup(true)
  assert.deepEqual(beforeReload.folded, [projectId])
  assert(!JSON.stringify(beforeReload).includes(newDraft))
  assert(!JSON.stringify(beforeReload).includes(sampleDraft))
  await page.reload()
  await expectMap(projectName, 1, demoCount + 1)
  await assertTree(projectName, false, 3)
  assert.deepEqual(await backup(true), beforeReload)
  assert.deepEqual(await backup(), full)
  await foldMap(projectName, true, 4, demoCount + 1)
  await assertTree(projectName, false, 3)
  await foldTree(projectName, true, 3)

  step('Confirm the demo still opens expanded and with only its own new message after reload')
  await locateProject(sample)
  await expectMap(sample, demoCount + 1, 4)
  assert.deepEqual(await backup(), sampleAfter)
  step('Toggle the full project name, keeping counts and the other group intact')
  await project(sample).click()
  await expectMap(sample, 1, 4)
  await assertTree(sample, false, demoCount)
  assert.equal(await page.locator('.project-status .title-btn em').innerText(), '已折叠')
  assert.match(
    await page.locator('.project-status .title-btn small').innerText(),
    new RegExp(demoCount + ' 段对话'),
  )
  await project(sample).click()
  await expectMap(sample, demoCount + 1, 4)
  await assertTree(sample, true, demoCount)
  assert.deepEqual(await backup(), sampleAfter)

  step('Start a branch from the sidebar session of an inactive project')
  await foldTree(projectName, true, 3)
  await expectMap(sample, sampleAfter.nodes.length, 4)
  const inactiveParent = group(projectName).locator('.tree [data-tree-node="' + parent + '"]')
  await rightClick(inactiveParent)
  await chooseItem('从这里创建分支')
  await draft.waitFor()
  await page.locator('.current-project .nav-folder b').filter({ hasText: projectName }).waitFor()
  const inherited = await preview()
  for (const text of [projectName, brief, firstNote]) {
    assert(inherited.includes(text), 'Missing expected project or parent context: ' + text)
  }
  const sampleBrief = sampleAfter.nodes.find((n) => n.id === 'root').data.brief
  for (const text of [
    sample,
    sampleBrief,
    otherNote,
    branchNote,
    independentNote,
    sampleDraft,
    newDraft,
  ]) {
    if (text) assert(!inherited.includes(text), 'Unexpected context from another session: ' + text)
  }
  const viaTree = 'QA-762 从非活跃项目下的会话创建分支'
  await record(viaTree)
  await returnMap()
  await expectMap(projectName, full.nodes.length + 1, demoCount + 1)
  const branched = await backup()
  const added = noteId(branched, viaTree, parent)
  assert(!full.nodes.some((n) => n.id === added))
  assert.equal(branched.edges.length, full.edges.length + 1)
  assert.deepEqual(branched.conversations[parent], full.conversations[parent])
  const branchedCanvas = await backup(true)
  assert.equal(noteId(branchedCanvas.data, viaTree, parent), added)
  assert.equal(branchedCanvas.data.nodes.find((n) => n.id === added).data.projectId, projectId)
  assert.equal(await card(added).getAttribute('data-owner'), projectId)
  await locateProject(sample)
  await expectMap(sample, sampleAfter.nodes.length, 5)
  assert.deepEqual(
    await backup(),
    sampleAfter,
    'Branch creation mutated the previously active project',
  )

  step('Drag a folded project root and compare every stored position, including hidden sessions')
  await locateProject(projectName)
  await expectMap(projectName, 5, demoCount + 1)
  await foldMap(projectName, false, 5, demoCount + 1)
  await settleMap()
  const moved = await dragFoldedGroup(projectName)
  await page.reload()
  await expectMap(projectName, 1, demoCount + 1)
  assert.deepEqual(await backup(true), moved)
  await foldMap(projectName, true, 5, demoCount + 1)
  assert.deepEqual((await backup(true)).data, moved.data)
  await locateProject(sample)
  await expectMap(sample, demoCount + 1, 5)
  assert.deepEqual(await backup(), sampleAfter)

  step('Fold and expand in the dark canvas directory and restore the same camera')
  await title('切换界面').click()
  await button('深色画布').click()
  await title('项目目录').click()
  await rightClick(project(sample))
  await chooseItem('折叠项目')
  await assertTree(sample, false, sampleAfter.nodes.length - 1)
  await foldTree(sample, true, sampleAfter.nodes.length - 1)
  await title('项目目录').click()
  await title('适应画布').click()
  await page.waitForTimeout(390)
  const viewport = page.locator('.react-flow__viewport')
  const camera = await viewport.evaluate((el) => el.style.transform)
  await mapArrow(sample).click()
  await card('stay').waitFor({ state: 'hidden' })
  assert.equal(await cardsOf(projectId).count(), 5)
  await assertCameraRestored()
  async function assertCameraRestored() {
    await page.waitForTimeout(260)
    await mapArrow(sample).click()
    await card('stay').waitFor()
    await page.waitForTimeout(260)
    assert.equal(await viewport.evaluate((el) => el.style.transform), camera)
  }
  assert.deepEqual(problems, [])
  console.log(
    'PASS: shared canvas, context menus, root links, branch ownership, drafts, independent folds, group dragging and reload',
  )
} catch (error) {
  console.error('FAIL: ' + phase, problems)
  console.error((await page.locator('body').innerText()).slice(-1000))
  throw error
} finally {
  await context.close()
  await browser.close()
}
