// Drag-only checks in disposable browser contexts. No chat or external requests.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:43127'
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})

async function check(touch) {
  const context = await browser.newContext({
    viewport: touch ? { width: 760, height: 720 } : { width: 1440, height: 920 },
    hasTouch: touch,
    serviceWorkers: 'block',
  })
  const issues = []
  await context.route('**/*', (route) => {
    const r = route.request()
    const u = new URL(r.url())
    if (u.origin === base && r.method() === 'GET') {
      if (u.pathname === '/api/status')
        return route.fulfill({ json: { name: 'threadmap', codex: false } })
      if (!u.pathname.startsWith('/api/')) return route.continue()
    }
    issues.push('Blocked ' + r.url())
    return route.abort()
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => issues.push(e.message))
  page.setDefaultTimeout(4000)
  const cdp = touch && (await context.newCDPSession(page))
  const card = (id) => page.locator('[data-card="' + id + '"]')
  const handle = (id, side) => card(id).locator('.react-flow__handle-' + side)
  const edges = page.locator('.react-flow__edge')
  const link = (source, target) =>
    page.locator('.react-flow__edge[aria-label="Edge from ' + source + ' to ' + target + '"]')
  const hint = page.locator('.link-hint')
  const center = async (loc) => {
    const b = await loc.boundingBox()
    assert.ok(b)
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  async function drag(from, to, issue = '') {
    const a = await center(from)
    const b = to.boundingBox ? await center(to) : to
    if (touch) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] })
      for (let i = 1; i <= 12; i++) {
        const p = { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] })
      }
    } else {
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 16 })
    }
    await hint.waitFor()
    if (to.boundingBox) {
      await page.locator(issue ? '.link-invalid' : '.link-ready').waitFor()
      assert((await hint.innerText()).includes(issue || '松开连接'))
    }
    if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    else await page.mouse.up()
    await hint.waitFor({ state: 'detached' })
    if (issue) await page.locator('.toast').filter({ hasText: issue }).waitFor()
  }
  try {
    console.log('Drag:', touch ? 'touch · overview' : 'mouse · desktop')
    await page.goto(base)
    await card('plan').waitFor()
    await page.waitForTimeout(300)
    const n = await edges.count()
    await drag(handle('plan', 'left'), card('taste'))
    await link('taste', 'plan').waitFor()
    assert.equal(await edges.count(), n + 1)
    await drag(handle('taste', 'right'), handle('plan', 'left'), '已有相同方向')
    await drag(handle('plan', 'right'), card('taste'), '循环引用')
    assert.equal(await edges.count(), n + 1)
    await drag(handle('stay', 'right'), handle('local', 'left'))
    await link('stay', 'local').waitFor()
    assert.equal(await edges.count(), n + 2)
    const b = await page.locator('.mapBox').boundingBox()
    const blank = { x: b.x + b.width * 0.17, y: b.y + b.height * 0.19 }
    assert(
      await page.evaluate(
        (p) => document.elementFromPoint(p.x, p.y)?.classList.contains('react-flow__pane'),
        blank,
      ),
    )
    await drag(handle('local', 'left'), blank)
    assert.equal(await page.locator('[data-card]').count(), 6)
    assert.equal(await edges.count(), n + 2)
    await drag(handle('stay', 'right'), blank)
    await page.locator('.drawer .history').waitFor()
    await page.getByRole('button', { name: '返回画布', exact: true }).click()
    await card('root').waitFor()
    await page.waitForFunction(() => document.querySelectorAll('[data-card]').length === 7)
    await page.waitForFunction(
      (total) => document.querySelectorAll('.react-flow__edge').length === total,
      n + 3,
    )
    assert.deepEqual(issues, [])
    console.log(
      'PASS: both directions, handle/body, duplicate, cycle, empty space, single new branch',
    )
  } catch (e) {
    console.log(issues, (await page.locator('body').innerText()).slice(-650))
    throw e
  } finally {
    await context.close()
  }
}
try {
  await check(false)
  await check(true)
} finally {
  await browser.close()
}
