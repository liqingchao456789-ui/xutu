// After npm ci and npm run build:plugins, run from the project root.
// CHROMIUM=/path/to/chromium node tests/browser/widget.mjs
// offline, synthetic MCP Apps host and sandboxed widget.
import assert from 'node:assert/strict'
import { readFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const screenshots = await mkdtemp(join(tmpdir(), 'xutu-widget-'))
console.log('Screenshots', screenshots)

const html = await readFile(new URL('../../plugin/widget.html', import.meta.url), 'utf8')
const shot = join(screenshots, 'widget.png')
const base = 'http://127.0.0.1:43129/'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || chromium.executablePath(),
  headless: true,
})
const context = await browser.newContext({
  viewport: { width: 1450, height: 926 },
  serviceWorkers: 'block',
})
const page = await context.newPage()
const problems = [],
  requests = [],
  logs = []
let phase = 'load the sandbox'
page.on('pageerror', (error) => problems.push(error.stack || error.message))
page.on('console', (msg) => {
  if (['error', 'warning'].includes(msg.type())) logs.push(msg.text().slice(0, 480))
})
page.setDefaultTimeout(8000)
// The only permitted navigation is an in-memory fixture. Even an attempted
// localhost API call from the widget should fail this test.
await page.route('**/*', (route) => {
  const req = route.request()
  if (
    req.method() === 'GET' &&
    req.url() === base &&
    req.isNavigationRequest() &&
    req.frame() === page.mainFrame()
  ) {
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>*{box-sizing:border-box}body{margin:0}iframe{display:block;width:100%;height:620px;border:none}</style>',
    })
  }
  requests.push(req.method() + ' ' + req.url().slice(0, 150))
  return route.abort()
})
await page.routeWebSocket('**/*', (ws) => {
  requests.push('WebSocket ' + ws.url().slice(0, 150))
  ws.close()
})
const frame = page.frameLocator('iframe')
const methods = () => page.evaluate(() => window.rpc.map((m) => m.method))
const calls = (method) =>
  page.evaluate((method) => window.rpc.filter((m) => m.method === method), method)
const updates = () => calls('ui/update-model-context')
const status = () => console.log('→', phase)
try {
  status()
  await page.goto(base)
  await page.evaluate((src) => {
    const iframe = document.createElement('iframe')
    iframe.title = '叙图'
    iframe.setAttribute('sandbox', 'allow-scripts')
    window.rpc = []
    const dimensions = () => ({ width: iframe.clientWidth, height: iframe.clientHeight })
    window.addEventListener('message', (event) => {
      if (event.source !== iframe.contentWindow) return
      const msg = event.data
      window.rpc.push(msg)
      if (!msg || msg.jsonrpc !== '2.0') return
      // Opaque origins require "*". Replies target only this specific iframe.
      const send = (part) => iframe.contentWindow.postMessage({ jsonrpc: '2.0', ...part }, '*')
      const reply = (result) => send({ id: msg.id, result })
      switch (msg.method) {
        case 'ui/initialize':
          reply({
            protocolVersion: msg.params.protocolVersion,
            hostInfo: { name: 'synthetic-host', version: '1.0.0' },
            hostCapabilities: { updateModelContext: { text: {} } },
            hostContext: {
              theme: 'light',
              locale: 'zh-CN',
              displayMode: 'inline',
              availableDisplayModes: ['inline', 'fullscreen'],
              containerDimensions: dimensions(),
            },
          })
          break
        case 'ui/notifications/initialized':
        case 'ui/notifications/size-changed':
          break
        case 'ui/request-display-mode': {
          const mode = msg.params.mode
          iframe.style.height = mode === 'fullscreen' ? '100vh' : '620px'
          reply({ mode })
          send({
            method: 'ui/notifications/host-context-changed',
            params: { displayMode: mode, containerDimensions: dimensions() },
          })
          break
        }
        case 'ui/update-model-context':
          reply({})
          break
        default:
          if (msg.id != null)
            send({ id: msg.id, error: { code: -32601, message: 'Unsupported test method' } })
      }
    })
    iframe.srcdoc = src
    document.body.appendChild(iframe)
  }, html)
  const walk = frame.locator('[data-card="walk"]')
  await walk.waitFor()
  await page.waitForFunction(() => window.rpc.some((m) => m.method === 'ui/notifications/initialized'))
  assert.equal(
    await frame.locator('body').evaluate(() => self.origin),
    'null',
    'Sandbox must have an opaque origin',
  )
  assert.equal((await calls('ui/initialize')).length, 1)
  assert.deepEqual(await updates(), [], 'Widget exposed conversation data at startup')

  phase = 'switch to fullscreen without sharing user content'
  status()
  await frame.getByTitle('全屏画布', { exact: true }).click()
  await page.waitForFunction(() => document.querySelector('iframe').clientHeight === innerHeight)
  const modes = await calls('ui/request-display-mode')
  assert.deepEqual(
    modes.map((msg) => msg.params.mode),
    ['fullscreen'],
  )
  assert.deepEqual(await updates(), [])
  await frame.getByTitle('适应画布', { exact: true }).click()
  await page.waitForTimeout(360)
  await page.mouse.move(1407, 855)
  await page.screenshot({ path: shot })

  phase = 'inspect upstream and project scopes, then attach just the current transcript'
  status()
  await walk.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: '带回 ChatGPT', exact: true }).click()
  const sheet = frame.getByRole('dialog')
  const action = (name) => sheet.getByRole('button', { name, exact: true })
  const preview = sheet.getByLabel('交接内容预览', { exact: true })
  const withUpstream = await preview.inputValue()
  assert(withUpstream.includes('上下文继承规则'))
  assert(withUpstream.includes('对话工作台'))
  await action('项目多选').click()
  assert.equal(await preview.inputValue(), '')
  assert(await action('附到当前对话').isDisabled())
  await action('仅本段').click()
  const reviewed = await preview.inputValue()
  assert(reviewed.includes('上下文继承规则') && reviewed.includes('仅关联'))
  assert(!reviewed.includes('对话工作台') && !reviewed.includes('历史会话导入'))
  assert.deepEqual(await updates(), [], 'Changing the preview shared private content')
  await action('附到当前对话').click()
  await page.waitForFunction(() => window.rpc.some((m) => m.method === 'ui/update-model-context'))
  await page.waitForTimeout(320)
  const attached = await updates()
  assert.equal(attached.length, 1)
  assert.deepEqual(attached[0].params.content, [{ type: 'text', text: reviewed }])
  assert.equal(attached[0].params.structuredContent, undefined)
  const traffic = await methods()
  assert.deepEqual(
    traffic.filter((m) => m !== 'ui/notifications/size-changed'),
    [
      'ui/initialize',
      'ui/notifications/initialized',
      'ui/request-display-mode',
      'ui/update-model-context',
    ],
    'Unexpected host RPC or extra message sent',
  )
  assert.deepEqual(requests, [], 'Widget tried to access the network')
  assert.deepEqual(problems, [], 'Unexpected pageerror')
  console.log(
    'PASS: opaque iframe, offline boot, MCP Apps handshake, fullscreen and exactly one reviewed context attachment',
  )
} catch (error) {
  console.error('FAIL', phase, {
    pageerror: problems,
    requests,
    logs,
    methods: await methods().catch(() => []),
  })
  console.error(
    (
      await frame
        .locator('body')
        .innerText({ timeout: 700 })
        .catch(() => '')
    ).slice(-820),
  )
  throw error
} finally {
  await context.close()
  await browser.close()
}
