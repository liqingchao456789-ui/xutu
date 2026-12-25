// Exercised inside desktop.mjs on the same synthetic Codex catalog.
import assert from 'node:assert/strict'

export async function exerciseViews({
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
  addSession,
}) {
  const target = '工作室改造'
  const root = projectRoot(target)
  const neighbour = projectRoot('风物季刊')
  const pos = async (locator) => {
    const r = await locator.boundingBox()
    assert(r)
    return [r.x, r.y, r.width]
  }
  function near(a, b, tolerance = 2) {
    assert(
      a.every((x, i) => Math.abs(x - b[i]) < tolerance),
      'wanted ' + b + ' got ' + a,
    )
  }
  const distance = async () => {
    const [x, y, w] = await pos(root)
    const [a, b] = await pos(neighbour)
    return (260 * Math.hypot(a - x, b - y)) / w
  }
  const settle = () => page.waitForTimeout(410)
  const opened = () =>
    page.locator('[data-project-root="true"][data-project-collapsed="false"]').count()
  const otherCards = () => page.locator('[data-project-root="false"]').count()
  const viewMenu = button('视图书签')
  const board = page.locator('.app')
  assert.equal(await board.getAttribute('data-codex-motion'), 'full')
  const toggle = () => root.locator('h2').click()
  const options = button('整理选项')
  const auto = button('折叠时自动靠拢')
  const arrangeSwitch = async (expected) => {
    await options.click()
    assert.equal(await auto.getAttribute('aria-pressed'), String(expected))
    await auto.click()
    await settle()
  }
  await page.getByTitle('切换界面').click()
  await page.locator('.layout-switch .dropdown').getByText('浅色画布', { exact: true }).click()
  await enter(selected.id)
  if (!(await folder(target).count())) await page.getByTitle('显示侧栏').click()
  await settle()
  await folder(target).click()
  await settle()
  await folder(target).click()
  await settle()
  const before = await graph()
  const original = await pos(root)
  const far = await distance()
  // Sample real Web Animations before they finish, independently of the
  // speed of the test runner. Do not extend motion timings for the test.
  await page.evaluate(() => {
    const seen = new Set()
    let frame
    function sample() {
      const layer = document.querySelector('.fold-departures')
      if (
        layer &&
        layer.inert &&
        layer.getAttribute('aria-hidden') === 'true' &&
        getComputedStyle(layer).pointerEvents === 'none' &&
        !layer.querySelector('[data-card],[data-owner],.react-flow__handle,button,[id]')
      )
        seen.add('inert')
      for (const a of document.getAnimations()) {
        const el = a.effect?.target
        if (!el || a.constructor !== Animation) continue
        const frames = a.effect.getKeyframes()
        if (el.matches('.fold-departures > div') && frames.at(-1).opacity === '0') seen.add('exit')
        if (el.matches('.react-flow__node') && frames[0].translate && frames[0].opacity === '0')
          seen.add('entry')
        if (el.matches('.react-flow__edge-path') && frames[0].opacity === '0') seen.add('wire')
        if (el.matches('.project-tree .tree') && frames[0].maxHeight) seen.add('tree')
      }
      frame = requestAnimationFrame(sample)
    }
    sample()
    window.finishDisclosureTest = () => {
      cancelAnimationFrame(frame)
      delete window.finishDisclosureTest
      return [...seen].sort()
    }
  })
  await toggle()
  await settle()
  const close = await distance()
  assert(close < far - 170, JSON.stringify({ close, far }))
  near(await pos(root), original)
  await shot('compact', 30)
  await toggle()
  await settle()
  assert.deepEqual(await page.evaluate(() => window.finishDisclosureTest()), [
    'entry',
    'exit',
    'inert',
    'tree',
    'wire',
  ])
  assert.equal(await page.locator('.fold-departures, .project-tree [inert]').count(), 0)
  near(await pos(root), original)
  assert(Math.abs((await distance()) - far) < 1)
  // Rapid open/close cycles, including a viewport gesture during exit.
  const clean = await root.evaluate(async (el) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const toggle = () => el.querySelector('.project-toggle').click()
    toggle()
    await frame()
    window.dispatchEvent(new WheelEvent('wheel'))
    const interrupted = !document.querySelector('.fold-departures')
    for (let i = 0; i < 7; i++) {
      toggle()
      await frame()
    }
    return interrupted
  })
  assert(clean)
  await settle()
  assert.equal(await root.getAttribute('data-project-collapsed'), 'false')
  assert.equal(await page.locator('.fold-departures, .project-tree [inert]').count(), 0)
  near(await pos(root), original)
  assert.deepEqual(await graph(), before)
  console.log(
    'PASS directional card and tree disclosure, inert departures, wheel cancellation and repeated toggles',
  )
  console.log(
    'PASS neighbour distance',
    Math.round(far),
    '→',
    Math.round(close),
    '→',
    Math.round(await distance()),
  )
  await page.keyboard.press('b')
  await button('保存当前视图').click()
  const name = page.getByLabel('视图名称', { exact: true })
  await name.fill('工作室 · 春季筹备')
  await name.press('Enter')
  await viewMenu.click()
  await page.getByTitle('重命名「工作室 · 春季筹备」').click()
  await name.fill('工作室与周边项目')
  await button('保存').click()
  await viewMenu.click()
  const saved = page.getByTitle('打开视图「工作室与周边项目」')
  await saved.waitFor()
  assert.equal(await saved.locator('.place-preview').count(), 1)
  await page.waitForFunction(() => !document.querySelector('.toast'))
  await shot('views', 240)
  const count = await opened()
  const cards = await otherCards()
  await button('只展开当前项目').click()
  await settle()
  assert.equal(await opened(), 1)
  assert.equal(await otherCards(), 26)
  assert.equal(await page.locator('.nav-folder[aria-expanded="true"]').count(), 1)
  await shot('only-one', 30)
  await button('返回上个视图').click()
  await settle()
  assert.equal(await opened(), count)
  assert.equal(await otherCards(), cards)
  near(await pos(root), original)
  await status.click()
  await button('只展开此项目').click()
  await settle()
  assert.equal(await opened(), 1)
  await viewMenu.click()
  await saved.click()
  await settle()
  near(await pos(root), original)
  assert.equal(await opened(), count)
  assert.deepEqual(await graph(), before)
  console.log(
    'PASS save, rename, single-project isolation, previous view, bookmark and unchanged raw graph',
  )
  await arrangeSwitch(true)
  near(await pos(root), original)
  const fixed = await distance()
  await folder(target).click()
  await settle()
  assert(Math.abs((await distance()) - fixed) < 1)
  await folder(target).click()
  await settle()
  await arrangeSwitch(false)
  await page.getByTitle('切换界面').click()
  await page.getByRole('switch', { name: '减少动效', exact: true }).click()
  assert.equal(await board.getAttribute('data-codex-motion'), 'reduced')
  await page.keyboard.press('Escape')
  await folder(target).click()
  await settle()
  assert.equal(
    await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === 'running').length,
    ),
    0,
  )
  addSession?.()
  await Promise.all([response(), page.reload()])
  await viewMenu.waitFor()
  assert.equal(await board.getAttribute('data-codex-motion'), 'reduced')
  await viewMenu.click()
  await saved.click()
  await settle()
  near(await pos(root), original)
  if (addSession) {
    assert.equal(await otherCards(), cards + 1)
    assert.equal(
      await page.locator('[data-card] h3').getByText('收纳尺寸和复测清单', { exact: true }).count(),
      1,
    )
    console.log('PASS restore saved view after rediscovery without losing the new card')
  }
  await page.getByTitle('切换界面').click()
  await page.getByRole('switch', { name: '减少动效', exact: true }).click()
  await page.keyboard.press('Escape')
  assert.equal(await board.getAttribute('data-codex-motion'), 'full')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.app[data-codex-motion="reduced"]').waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('.app[data-codex-motion="full"]').waitFor()
  const positions = () =>
    page.locator('[data-project-root="true"]').evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((n) => {
          const r = n.getBoundingClientRect()
          return [n.dataset.owner, [r.x, r.y, r.width]]
        }),
      ),
    )
  const [x, y, w] = await pos(root)
  await page.mouse.move(x + w * 0.43, y + w * 0.38)
  await page.mouse.down()
  // Cross the four-pixel click threshold first. React Flow starts
  // measuring the drag from this event, not the original pointer-down.
  await page.mouse.move(x + w * 0.43 + 6, y + w * 0.38)
  await page.mouse.move(x + w * 0.43 + 38, y + w * 0.38 + 18, { steps: 12 })
  await page.mouse.up()
  await settle()
  near(await pos(root), [x + 32, y + 18, w])
  const hand = await positions()
  const changed = await graph()
  await viewMenu.click()
  await button('只展开当前项目').click()
  await settle()
  await button('返回上个视图').click()
  await settle()
  const restored = await positions()
  for (const [id, p] of Object.entries(hand)) near(restored[id], p)
  assert.deepEqual(await graph(), changed)
  console.log('PASS preserve custom drag offsets across single-project mode and return')
  const offset = () =>
    root.evaluate((el) => {
      const r = el.getBoundingClientRect(),
        v = el.closest('.mapBox').getBoundingClientRect()
      return [r.x + r.width / 2 - v.x - v.width / 2, r.y + r.height / 2 - v.y - v.height / 2]
    })
  const wide = await offset()
  await page.setViewportSize({ width: 390, height: 710 })
  await settle()
  near(await offset(), wide)
  await page.getByTitle('显示侧栏').click()
  await page.keyboard.press('b')
  await saved.waitFor()
  assert.equal(await page.locator('.navigator').count(), 0)
  await page.keyboard.press('b')
  assert.equal(await saved.count(), 0)
  await viewMenu.click()
  await saved.waitFor()
  const menu = page.locator('.places-panel')
  const r = await menu.boundingBox()
  assert(r.x >= 0 && r.x + r.width <= 390 && r.y + r.height <= 710)
  await shot('narrow-views')
  await page.getByTitle('移除书签「工作室与周边项目」').click()
  await button('取消移除').click()
  await page.getByTitle('移除书签「工作室与周边项目」').click()
  await button('确认移除').click()
  assert.equal(await saved.count(), 0)
  console.log(
    'PASS opt-out, persisted bookmark and motion settings, OS preference, narrow menu and deletion',
  )
}
