// A real loopback origin and CSP, with synthetic Codex calls and a clean profile.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit } from 'playwright-core'
import { createThreadmapServer } from '../../server.mjs'

const output = process.env.XUTU_THEME_OUT || (await mkdtemp(join(tmpdir(), 'xutu-looks-')))
await mkdir(output, { recursive: true })
const project = { id: 'codex-' + 'e'.repeat(24), name: '工作室改造' }
const threads = ['空间布局与动线', '工作台的采光方案', '打样区与材料收纳', '灯具选型与预算'].map(
  (title, i) => ({
    title,
    id: '00000000-0000-7000-8000-00000000000' + i,
    projectId: project.id,
    projectName: project.name,
    updatedAt: 1760961600 - i * 3600,
  }),
)
const server = createThreadmapServer({ candidates: [] })
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
let browser, page
try {
  const useWebkit = process.argv.includes('--webkit')
  browser = useWebkit
    ? await webkit.launch({ headless: true })
    : await chromium.launch({
        executablePath: process.env.CHROMIUM,
        headless: true,
        args: ['--disable-background-networking'],
      })
  const context = await browser.newContext({
    locale: 'zh-CN',
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    viewport: { width: 1440, height: 936 },
  })
  const issues = []
  await context.route('**/*', (r) => {
    const url = new URL(r.request().url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return r.continue()
    if (url.origin !== origin) {
      issues.push('Unexpected URL ' + url.origin)
      return r.abort()
    }
    if (url.pathname === '/api/codex/catalog')
      return r.fulfill({ json: { grouping: 'projects', projects: [project], threads } })
    if (url.pathname === '/api/codex/sync') {
      const row = threads.find((t) => t.id === r.request().postDataJSON().id)
      return r.fulfill({
        json: {
          thread: {
            ...row,
            busy: false,
            messages: [
              { role: 'user', content: '如何减少屏幕反光？' },
              { role: 'assistant', content: '让工作台与窗户垂直，保留自然侧光。' },
            ],
          },
        },
      })
    }
    if (url.pathname === '/api/codex/watch')
      return r.fulfill({
        json: { threads: threads.map(({ id, updatedAt }) => ({ id, updatedAt })) },
      })
    if (r.request().method() !== 'GET') {
      issues.push('Unexpected ' + url.pathname)
      return r.abort()
    }
    return r.continue()
  })
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error('Unexpected policy violation', e.violatedDirective, e.blockedURI, e.lineNumber),
    )
    const createUrl = URL.createObjectURL.bind(URL)
    window.mediaSizes = new Map()
    URL.createObjectURL = (blob) => {
      const url = createUrl(blob)
      window.mediaSizes.set(url, blob.size)
      return url
    }
    window.bridgeCalls = []
    const bridge = { postMessage: (s) => window.bridgeCalls.push(s) }
    if (window.chrome) window.chrome.webview = bridge
    else window.webkit = { messageHandlers: { xutu: bridge } }
    window.renderCount = 0
    window.cameraWrites = 0
    window.materialFrames = 0
    window.wakes = 0
    const proto = WebGL2RenderingContext.prototype
    const draw = proto.drawArrays,
      upload = proto.texSubImage2D
    const uniform = proto.getUniformLocation,
      set = proto.uniform3f
    const cameras = new WeakSet()
    proto.drawArrays = function (...args) {
      if (this.canvas.classList.contains('scene-surface')) window.materialFrames++
      return draw.apply(this, args)
    }
    proto.texSubImage2D = function (...args) {
      if (this.canvas.classList.contains('scene-surface')) window.wakes++
      return upload.apply(this, args)
    }
    proto.getUniformLocation = function (program, name) {
      const location = uniform.call(this, program, name)
      if (location && name === 'camera') cameras.add(location)
      return location
    }
    proto.uniform3f = function (location, ...args) {
      if (cameras.has(location)) window.materialCamera = args
      return set.call(this, location, ...args)
    }
    const store = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key.startsWith('xutu.camera.')) window.cameraWrites++
      return store.call(this, key, value)
    }
    const clear = CanvasRenderingContext2D.prototype.clearRect
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (this.canvas.classList.contains('scene-light')) window.renderCount++
      return clear.apply(this, args)
    }
  })
  page = await context.newPage()
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(m.text().slice(0, 180))
  })
  const el = (selector) => page.locator(selector)
  const wait = (ms) => page.waitForTimeout(ms)
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await wait(450)
    await page.screenshot({ path: join(output, name + '.png') })
  }
  const trigger = page.getByTitle('切换界面', { exact: true })
  const role = (name, r = 'button') => page.getByRole(r, { name, exact: true })
  const toggle = (name) => role(name, 'switch')
  const theme = (key) => el('.app[data-theme="' + key + '"]').waitFor()
  const count = () => page.evaluate(() => window.renderCount)
  const stopCheck = async () => {
    await wait(170)
    const n = await count()
    await wait(215)
    assert.equal(await count(), n)
  }
  const ambient = () =>
    el('.scene-art').evaluate((e) =>
      e
        .getAnimations({ subtree: true })
        .filter((a) => a.playState === 'running')
        .map((a) => a.currentTime),
    )
  const resume = async () => {
    // Ambient motion runs on composited layers, without JS drawing frames.
    await page.waitForFunction(() =>
      document
        .querySelector('.scene-art')
        ?.getAnimations({ subtree: true })
        .some((a) => a.playState === 'running'),
    )
    const before = await ambient()
    await wait(85)
    assert(
      (await ambient()).some((t, i) => t > before[i]),
      'at least one layer must actually advance',
    )
  }
  const enter = async () => {
    await page.waitForFunction(
      () =>
        window.bridgeCalls?.includes('ready') &&
        document.querySelectorAll('[data-card]').length >= 5,
    )
    await page.evaluate(
      (threadId) =>
        window.dispatchEvent(
          new CustomEvent('xutu-entry', { detail: { threadId, visit: crypto.randomUUID() } }),
        ),
      threads[1].id,
    )
    await el('[data-codex-current]').waitFor()
    await wait(500)
  }
  await page.goto(origin + '/?codex=1&overlay=1')
  await enter()
  await theme('pine')
  const live = (kind) =>
    el('.scene[data-material="' + kind + '"] .scene-art[data-renderer="webgl"] canvas').waitFor()
  const activeFrames = () => page.evaluate(() => window.materialFrames)
  const cameraPose = () => page.evaluate(() => window.materialCamera)
  const stillFrame = async () => {
    await wait(150)
    const before = await activeFrames()
    await wait(170)
    assert.equal(await activeFrames(), before)
  }
  const dragSheet = async (from, to) => {
    const area = await el('.mapBox').boundingBox()
    await page.mouse.move(area.x + area.width * from, area.y + area.height * 0.56)
    await page.mouse.down()
    await page.mouse.move(area.x + area.width * to, area.y + area.height * 0.56, { steps: 14 })
    await page.mouse.up()
    await wait(330)
  }
  await live('silk')
  assert.equal(await el('.scene .air,.scene-light').count(), 0)
  await shot('silk')
  const canLose = await el('.scene-surface').evaluate((canvas) => {
    const ext = canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
    if (!ext) return false
    window.restore = () => ext.restoreContext()
    ext.loseContext()
    return true
  })
  if (canLose) {
    await el('[data-renderer=still] .scene-poster').waitFor()
    await wait(180)
    await page.evaluate(() => window.restore())
    await live('silk')
    console.log('PASS WebGL context loss and recovery')
  }
  await trigger.click()
  await shot('fluid-menu')
  const travel = role('跟随幅度', 'slider')
  assert.equal(await travel.inputValue(), '75')
  await role('水墨').click()
  await live('ink')
  await page.keyboard.press('Escape')
  await shot('ink')
  const region = await el('.mapBox').boundingBox()
  const side = (n) =>
    page.mouse.move(region.x + region.width * n, region.y + region.height * 0.45, { steps: 9 })
  await side(0.78)
  const initialWakes = await page.evaluate(() => window.wakes)
  await side(0.94)
  await page.waitForFunction((n) => window.wakes > n, initialWakes)
  await trigger.click()
  await toggle('鼠标交互').click()
  await page.keyboard.press('Escape')
  assert.equal(await el('.scene[data-pointer]').count(), 0)
  await dragSheet(0.76, 0.93)
  const [panX, panY, scale] = await cameraPose()
  assert(
    panX > 0.009 && panX <= 0.06 && Math.abs(panY) < 0.004 && scale === 1,
    JSON.stringify([panX, panY, scale]),
  )
  await page.getByTitle('缩小', { exact: true }).click()
  await wait(500)
  const zoom = (await cameraPose())[2]
  assert(
    zoom < 1 && zoom >= 0.925,
    'zoom follows the actual viewport with the pointer disabled: ' + zoom,
  )
  await trigger.click()
  await travel.focus()
  await page.keyboard.press('Home')
  await page.waitForFunction(() => window.materialCamera.join(',') === '0,0,1')
  await page.keyboard.press('Escape')
  await dragSheet(0.79, 0.94)
  assert.deepEqual(await cameraPose(), [0, 0, 1])
  await trigger.click()
  await toggle('鼠标交互').click()
  await travel.focus()
  await page.keyboard.press('End')
  await el('.look-levels button').first().click()
  await stillFrame()
  await role('轻柔').click()
  const countBefore = await activeFrames()
  await page.waitForFunction((n) => window.materialFrames > n + 1, countBefore)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await el('.scene[data-paused]').waitFor()
  await stillFrame()
  assert(await travel.isDisabled())
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await el('.scene:not([data-paused])').waitFor()
  await page.reload()
  await enter()
  await live('ink')
  await trigger.click()
  assert.equal(await travel.inputValue(), '100')
  await page.keyboard.press('Escape')
  console.log(
    'PASS upload of pointer wake, pan, bounded zoom, independent switches, pause, resume, persisted travel',
  )
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith('xutu.camera.')) sessionStorage.removeItem(key)
    const name = 'xutu.codex.appearance.v1'
    localStorage.setItem(
      name,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(name)), follow: 75 }),
    )
  })
  await page.reload()
  await enter()
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme('night')
  await live('ink')
  await shot('ink-night')
  await trigger.click()
  await role('丝绸').click()
  await live('silk')
  await page.keyboard.press('Escape')
  await shot('silk-night')
  await trigger.click()
  await role('山湖').click()
  await live('lake')
  await page.keyboard.press('Escape')
  await shot('lake-night')
  await page.emulateMedia({ colorScheme: 'light' })
  await theme('pine')
  await live('lake')
  await shot('lake-day')
  await trigger.click()
  await role('轻景').click()
  await page.keyboard.press('Escape')
  console.log('PASS silk, ink, live palettes, lake and material persistence')
  await resume()
  const camera = () => el('.react-flow__viewport').evaluate((e) => e.style.transform)
  const baseline = await camera()
  const pos = await el('.mapBox').boundingBox()
  const move = (x, y) => page.mouse.move(pos.x + pos.width * x, pos.y + pos.height * y)
  await el('.scene[data-backdrop="vista"] .vista-art[data-paint="pine"]').waitFor()
  await stopCheck()
  const n = await count()
  await move(0.72, 0.84)
  await page.waitForFunction((n) => window.renderCount > n + 2, n)
  await shot('pine')
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme('night')
  await move(0.56, 0.16)
  await move(0.73, 0.14)
  await shot('night')
  await trigger.click()
  assert.equal(await toggle('跟随系统').getAttribute('aria-checked'), 'true')
  await shot('settings')
  await role('点阵').click()
  await el('.scene[data-backdrop="dots"]').waitFor()
  assert.equal(await el('.scene .vista-art,.scene .air').count(), 0)
  await page.keyboard.press('Escape')
  await shot('dots')
  await trigger.click()
  await role('原画').click()
  assert.match(
    await el('.scene-art').evaluate((e) => getComputedStyle(e).backgroundImage),
    /night\.png/,
  )
  await page.keyboard.press('Escape')
  assert.equal(await camera(), baseline)
  await page.reload()
  await enter()
  await el('.scene[data-backdrop="original"]').waitFor()
  await trigger.click()
  await role('轻景').click()
  await el('.scene .vista-art[data-paint="night"]').waitFor()
  console.log('PASS new scene, dots, original art, persistence, no idle redraw, active pointer')

  await role('折光').click()
  await theme('prism')
  assert.equal(await toggle('跟随系统').getAttribute('aria-checked'), 'false')
  await page.emulateMedia({ colorScheme: 'light' })
  await wait(110)
  await theme('prism')
  await page.keyboard.press('Escape')
  await move(0.71, 0.8)
  await shot('prism')
  assert.equal(await camera(), baseline)
  await page.reload()
  await enter()
  await theme('prism')
  await trigger.click()
  await role('彩印').click()
  await theme('paper')
  await page.keyboard.press('Escape')
  await move(0.72, 0.22)
  await shot('paper')
  console.log('PASS initial system, live change, manual override, reload and stable camera')
  await trigger.click()
  await toggle('鼠标交互').click()
  assert.equal(await el('.scene[data-pointer]').count(), 0)
  await resume()
  await toggle('鼠标交互').click()

  await el('.look-levels button').first().click()
  await stopCheck()
  assert.deepEqual(await ambient(), [])
  await el('.look-levels button').nth(2).click()
  await resume()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await stopCheck()
  assert.deepEqual(await ambient(), [])
  assert.equal(await toggle('减少动效').isEnabled(), false)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await resume()
  await toggle('跟随系统').click()
  await theme('pine')
  await page.keyboard.press('Escape')
  await move(0.83, 0.8)
  const beforePan = await camera()
  const beforeWrites = await page.evaluate(() => window.cameraWrites)
  await page.mouse.down()
  await page.mouse.move(pos.x + pos.width * 0.85, pos.y + pos.height * 0.77, { steps: 12 })
  await stopCheck()
  assert.notEqual(await camera(), beforePan)
  assert.equal(await page.evaluate(() => window.cameraWrites), beforeWrites)
  assert.equal(await el('.scene[data-pointer]').count(), 0)
  await resume()
  await page.mouse.up()
  await page.waitForFunction((n) => window.cameraWrites > n, beforeWrites)
  assert.equal(await page.evaluate(() => window.cameraWrites), beforeWrites + 1)
  await resume()
  console.log('PASS animation levels, pointer independently off, panning, system reduced motion')
  const current = el('[data-codex-current]')
  await current.dblclick()
  const visit = await el('button.native-back').getAttribute('data-visit')
  assert.equal(
    await page.evaluate(() => window.bridgeCalls.at(-1)),
    'open:' + visit + ':' + threads[1].id,
  )
  assert.equal(await el('.drawer').count(), 0)
  await role('画布内聊').click()
  await el('.drawer').waitFor()
  assert.equal(await el('.scene').count(), 0)
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme('night')
  await shot('reading')
  await page.keyboard.press('Escape')
  await current.waitFor()
  assert.equal(await el('.scene').count(), 1)
  await trigger.click()
  const upload = el('#xutu-looks input[type=file]')
  await upload.setInputFiles('public/themes/pine.png')
  await el('.scene-art img').waitFor()
  await el('.look-slider input').last().focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await el('.look-slider input').last().inputValue(), '2')
  await el('.scene-art img').evaluate((img) => img.decode())
  await upload.setInputFiles({
    name: 'corrupt.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('not video'),
  })
  await el('.look-note').filter({ hasText: '视频无法播放' }).waitFor()
  assert.equal(await el('.scene-art img').count(), 1)
  await page.reload()
  await enter()
  await theme('night')
  await el('.scene-art img').waitFor()
  const img = await el('.scene-art img').getAttribute('src')
  assert(img.startsWith('blob:'))
  await trigger.click()
  assert.equal(await el('.look-slider input').last().inputValue(), '2')
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('pine.png')), false)
  await role('点阵').click()
  await el('.scene[data-backdrop="dots"]').waitFor()
  assert.equal(await el('.scene-art img').count(), 0)
  await toggle('使用本机图片').click()
  await el('.scene-art img').waitFor()
  await page.getByTitle('恢复默认背景').click()
  await live('silk')
  assert.equal(await el('.scene-art img').count(), 0)
  await toggle('使用本机图片').click()
  await el('.scene-art img').waitFor()
  await role('移除自定义背景').click()
  await el('.scene-art img').waitFor({ state: 'detached' })
  console.log('PASS photo, invalid file rollback, persistence, remove, no scene covering chat')
  // Exercise profiles that reject Blob records, including a quota failure
  // after the first 4 MiB has already been queued for persistence.
  const rejectBlobs = (failLast) =>
    page.evaluate((fail) => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name === 'local-media') {
          if (value instanceof Blob)
            throw new DOMException('Byte records required', 'DataCloneError')
          if (fail && key === 1)
            throw new DOMException('Simulated full drive', 'QuotaExceededError')
        }
        return put.call(this, value, key)
      }
    }, failLast)
  const padded = async (file) => ({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([await readFile(file), Buffer.alloc(4 * 1024 * 1024)]),
  })
  const bytesOnScreen = () =>
    el('.scene-art img').evaluate(async (img) => {
      await img.decode()
      return window.mediaSizes.get(img.src)
    })
  await rejectBlobs(false)
  const saved = await padded('public/themes/prism.png')
  await upload.setInputFiles(saved)
  await el('.scene-art img').waitFor()
  await page.reload()
  await enter()
  assert.equal(await bytesOnScreen(), saved.buffer.length)
  await trigger.click()
  await rejectBlobs(true)
  await upload.setInputFiles(await padded('public/themes/pine.png'))
  await el('.look-note').filter({ hasText: '无法保存' }).waitFor()
  await page.reload()
  await enter()
  assert.equal(await bytesOnScreen(), saved.buffer.length)
  await trigger.click()
  await role('移除自定义背景').click()
  await el('.scene-art img').waitFor({ state: 'detached' })
  console.log(
    'PASS segmented media reload and preserving the old image after an interrupted replacement',
  )
  if (process.env.XUTU_TEST_MP4) {
    const buf = await readFile(process.env.XUTU_TEST_MP4)
    await upload.setInputFiles({ name: 'local.mp4', mimeType: 'video/mp4', buffer: buf })
    const video = el('.scene-art video')
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.1)
    assert(await video.evaluate((v) => v.muted && v.loop && !v.paused))
    await toggle('减少动效').click()
    await page.waitForFunction(() => document.querySelector('video').paused)
    await toggle('减少动效').click()
    await page.waitForFunction(() => !document.querySelector('video').paused)
    await page.reload()
    await enter()
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.1)
    await trigger.click()
    await role('移除自定义背景').click()
    await video.waitFor({ state: 'detached' })
    console.log('PASS muted local MP4, live pause/resume and persistence')
  }
  for (const [width, height] of [
    [1440, 936],
    [920, 670],
    [510, 370],
    [370, 680],
  ]) {
    await page.setViewportSize({ width, height })
    await wait(145)
    const rect = await el('#xutu-looks').boundingBox()
    assert(
      rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height,
      JSON.stringify(rect),
    )
    assert(await el('#xutu-looks').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  }
  assert.deepEqual(issues, [])
  console.log('PASS four window sizes, no external traffic or console errors')
} catch (e) {
  if (page) await page.screenshot({ path: join(output, 'failure.png') }).catch(() => {})
  throw e
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
