// After npm ci and npm run build:plugins, run with Chrome for Testing:
// CHROMIUM=/path/to/chromium node tests/browser/inline.mjs
// The project page, navigation and editor are synthetic. All HTTP(S) requests
// are intercepted locally. This test never opens a live site or uses a login.
import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const project = 'g-p-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const projectURL = 'https://chatgpt.com/g/' + project + '-demo/project'
const chatURL = 'https://chatgpt.com/c/example-xutu-1'
const example = fileURLToPath(new URL('../../examples/ChatGPT-项目导入示例.json', import.meta.url))
const root = await mkdtemp(join(tmpdir(), 'xutu-inline-profile-'))
const shots = await mkdtemp(join(tmpdir(), 'xutu-inline-screens-'))
console.log('Screenshots', shots)
const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>社区书展 · 离线测试</title>
<style>
* {box-sizing: border-box}
body {margin:0; color:#292926; font:15px/1.65 system-ui,sans-serif; display:flex; height:100vh}
#stage-sidebar-tiny-bar {display:none}
#stage-slideover-sidebar {width:255px; background:#f7f7f5; border-right:1px solid #ecece9; padding:20px 12px}
nav {display:flex; flex-direction:column; gap:4px}
nav a,nav small {padding:9px 12px; border-radius:9px; color:inherit; text-decoration:none}
nav small,header {color:#747470}
nav a[aria-current] {background:#ebebe7}
main {flex:1; display:flex; flex-direction:column; padding:28px 52px}
section,form {width:min(720px,100%); margin:auto}
h1 {font-size:29px; margin-bottom:30px; font-weight:560}
section p {border-top:1px solid #ecece9; margin:0; padding:17px 0}
form {margin:0 auto; display:flex; gap:16px; align-items:flex-end; border:1px solid #d7d7d3; border-radius:18px; padding:14px}
textarea {resize:none; border:none; flex:1; outline:none; font:inherit; min-height:100px}
button {font:inherit; border:none; cursor:pointer}
form button {background:#222; color:white; padding:6px 17px; border-radius:20px}
</style>
<div id="stage-sidebar-tiny-bar"></div>
<div id="stage-slideover-sidebar">
  <nav aria-label="聊天历史记录">
    <a href="/">新聊天</a>
    <small>我的项目</small>
    <a href="${projectURL}" aria-current="page">社区书展</a>
    <a href="${chatURL}">展签文案</a>
  </nav>
</div>
<main>
  <header>社区书展　/　离线测试页面</header>
  <section><h1>社区书展</h1><p>展览动线</p><p>展签文案</p></section>
  <form><textarea id="prompt-textarea" placeholder="输入问题"></textarea><button type="submit">发送</button></form>
</main>
<script>
window.submissions = 0
document.querySelector('form').onsubmit = e => {e.preventDefault(); window.submissions++}
document.querySelector('textarea').oninput = e => {
  const editor = e.target
  editor.style.height = '100px'
  editor.style.height = Math.min(395, editor.scrollHeight) + 'px'
}
document.querySelector('nav').onclick = e => {
  const a = e.target.closest('a')
  if (!a) return
  e.preventDefault()
  history.pushState({}, '', a.href)
  document.querySelector('a[aria-current]')?.removeAttribute('aria-current')
  a.setAttribute('aria-current', 'page')
  document.querySelector('h1').textContent = a.textContent
}
</script></html>`

let context, page, frame
const problems = []
const title = (label) => frame.getByTitle(label, { exact: true }).filter({ visible: true }).first()
const card = (name) =>
  frame.locator('[data-card]').filter({ has: frame.getByRole('heading', { name, exact: true }) })
const dialog = () => frame.getByRole('dialog')
const fillDraft = () => dialog().getByRole('button', { name: '填入 ChatGPT 草稿', exact: true })
const launcher = () => page.locator('[data-xutu-launcher]')
const editor = () => page.locator('#prompt-textarea')
const screen = async (name) => {
  await page.mouse.move(1270, 840)
  await page.screenshot({ path: join(shots, name + '.png') })
}

async function open() {
  await launcher().click()
  const isCanvas = (f) =>
    f.url().startsWith('chrome-extension://') && f.parentFrame() === page.mainFrame()
  frame = page.frames().find(isCanvas) || (await page.waitForEvent('framenavigated', isCanvas))
  await title('返回 ChatGPT').waitFor()
  // An already-mounted host may need a frame to restore its viewport after
  // showing the closed dialog and centering a newly selected conversation.
  await frame.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
  assert.equal(context.pages().length, 1)
  assert.equal(await launcher().count(), 1)
}

async function connect(from, to) {
  const start = await card(from).locator('.react-flow__handle-right').boundingBox()
  const end = await card(to).boundingBox()
  assert(start && end, 'Missing visible source or destination')
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 16 })
  await frame.locator('.link-ready').waitFor()
  await page.mouse.up()
  await frame.locator('.link-hint').waitFor({ state: 'detached' })
}

async function handoff() {
  if (!(await dialog().isVisible())) {
    await card('展签文案').click()
    await title('带回 ChatGPT').click()
  }
  return dialog().getByLabel('交接内容预览', { exact: true }).inputValue()
}

try {
  const ext = join(root, 'extension')
  await cp(fileURLToPath(new URL('../../dist-extension', import.meta.url)), ext, {
    recursive: true,
  })
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    executablePath: process.env.CHROMIUM || chromium.executablePath(),
    channel: 'chromium',
    headless: true,
    viewport: { width: 1350, height: 880 },
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--disable-background-networking',
    ],
  })
  context.setDefaultTimeout(8000)
  await context.route('**/*', (route) => {
    const req = route.request()
    const url = req.url()
    if (url.startsWith('chrome-extension://')) return route.continue()
    if ([projectURL, chatURL].includes(url) && req.method() === 'GET' && req.isNavigationRequest())
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
    problems.push(req.method() + ' ' + url)
    return route.abort()
  })
  await context.routeWebSocket('**/*', (ws) => {
    problems.push('WebSocket ' + ws.url())
    ws.close()
  })
  page = context.pages()[0] || (await context.newPage())
  page.on('pageerror', (err) => problems.push(err.message))
  console.log('→ Open from the injected sidebar button, in the same tab')
  await page.goto(projectURL)
  await page.locator('#stage-slideover-sidebar [data-xutu-launcher]').waitFor()
  await screen('launcher')
  await open()

  console.log('→ Match and import only the current project from the bundled export')
  await title('导入项目').click()
  await frame.getByRole('tab', { name: '文件与备份' }).click()
  const sheet = dialog()
  await sheet.locator('input[type=file]').first().setInputFiles(example)
  const source = sheet.getByLabel('来源项目', { exact: true })
  assert.equal(await source.inputValue(), 'chatgpt/' + project)
  for (const name of ['展览动线', '展签文案']) {
    const row = sheet.locator('label').filter({ has: frame.getByTitle(name, { exact: true }) })
    assert(await row.getByRole('checkbox').isChecked())
  }
  assert.equal(await sheet.getByTitle('下月征稿计划', { exact: true }).count(), 0)
  await sheet.getByRole('button', { name: '保存副本并自动匹配' }).click()
  await sheet.getByRole('button', { name: '清除副本' }).waitFor()
  await sheet.getByRole('button', { name: '导入 2 段会话', exact: true }).click()
  await sheet.waitFor({ state: 'hidden' })
  await card('展签文案').waitFor()
  await title('适应画布').click()
  await page.waitForTimeout(500)
  const id = await card('展签文案').getAttribute('data-card')
  assert(id)
  await connect('展览动线', '展签文案')
  await frame.getByText('已保存', { exact: true }).waitFor({ state: 'attached' })
  await screen('canvas')
  await title('返回 ChatGPT').click()
  await launcher().click({ trial: true })
  assert.equal(page.url(), projectURL)
  assert.equal(await editor().inputValue(), '')

  console.log('→ Navigate within the same page and explicitly fill the inherited draft')
  await page.getByRole('link', { name: '展签文案' }).click()
  assert.equal(page.url(), chatURL)
  // Emulate a fresh React navigation subtree without reloading the host page.
  await page.evaluate(() => {
    const old = document.querySelector('nav')
    const fresh = old.cloneNode(true)
    fresh.querySelector('[data-xutu-launcher]')?.remove()
    old.replaceWith(fresh)
  })
  await page.locator('#stage-slideover-sidebar [data-xutu-launcher]').waitFor()
  await open()
  assert.equal(await card('展签文案').getAttribute('data-card'), id)
  assert.equal(await card('下月征稿计划').count(), 0)
  const preview = await handoff()
  assert(preview.includes('从街区旧地图入场') && !preview.includes('用一句居民回忆开头'))
  const scope = (name) => dialog().getByRole('button', { name, exact: true })
  assert.equal(await scope('仅上游').getAttribute('aria-pressed'), 'true')
  await scope('含上游').click()
  const entire = await handoff()
  assert(entire.includes('从街区旧地图入场') && entire.includes('用一句居民回忆开头'))
  await scope('仅上游').click()
  assert(!preview.includes('下月专栏征集'))
  assert.equal(await editor().inputValue(), '')
  await screen('handoff')
  await fillDraft().click()
  // Wait for editor reconciliation before simulating the next user edit.
  await frame.locator('.handoff').waitFor({ state: 'detached' })
  await launcher().click({ trial: true })
  assert.equal(await editor().inputValue(), preview)
  assert.equal(await page.evaluate(() => window.submissions), 0)
  assert.equal(page.url(), chatURL)
  await screen('draft')

  console.log('→ Preserve an existing draft and keep the graph stable')
  const prior = '已有的草稿，不能覆盖。'
  await editor().fill(prior)
  await open()
  assert.equal(await card('展签文案').getAttribute('data-card'), id)
  assert.equal(await handoff(), preview)
  await fillDraft().click()
  await dialog().getByRole('status').filter({ hasText: '已有草稿' }).waitFor()
  assert.equal(await editor().inputValue(), prior)

  console.log('→ Refuse a draft if the host changed destination after preview')
  await page.evaluate(() => {
    history.pushState({}, '', '/c/example-xutu-0')
    document.querySelector('#prompt-textarea').value = ''
  })
  await fillDraft().click()
  await dialog().getByRole('status').filter({ hasText: '已切换' }).waitFor()
  assert.equal(await editor().inputValue(), '')
  assert.equal(await page.evaluate(() => window.submissions), 0)

  console.log('→ Rematch from the local archive and remove it without losing the graph')
  await page.goto(projectURL)
  await page.reload()
  await open()
  await title('导入项目').click()
  await frame.getByRole('tab', { name: '文件与备份' }).click()
  const saved = dialog()
  const matched = saved.getByLabel('来源项目', { exact: true })
  assert.equal(await matched.inputValue(), 'chatgpt/' + project)
  assert.match(await matched.locator('option:checked').innerText(), /社区书展.*2 段/)
  assert.equal(await saved.locator('input[type=checkbox]:checked').count(), 2)
  await screen('rematch')
  const clear = saved.getByRole('button', { name: '清除副本' })
  await clear.click()
  await clear.waitFor({ state: 'hidden' })
  await matched.waitFor({ state: 'hidden' })
  await saved.getByTitle('关闭', { exact: true }).click()
  assert.equal(await card('展签文案').getAttribute('data-card'), id)
  console.log('→ Never write to a project page. Open or focus only the original conversation')
  assert.equal(await handoff(), preview)
  assert.equal(await scope('仅上游').getAttribute('aria-pressed'), 'true')
  assert.equal(await fillDraft().count(), 0)
  assert(await scope('复制文本').isEnabled())
  assert.equal(await dialog().getByText(chatURL, { exact: true }).count(), 1)
  await scope('含上游').click()
  assert.equal(await handoff(), entire)
  assert.equal(await fillDraft().count(), 0)
  await screen('different-target')
  const [originalTab] = await Promise.all([
    context.waitForEvent('page'),
    scope('打开原会话').click(),
  ])
  await originalTab.waitForURL(chatURL)
  assert.equal(await originalTab.locator('#prompt-textarea').inputValue(), '')
  await page.bringToFront()
  await scope('打开原会话').click()
  await originalTab.waitForFunction(() => document.visibilityState === 'visible')
  assert.equal(context.pages().length, 2)
  assert.equal(await originalTab.locator('#prompt-textarea').inputValue(), '')
  assert.equal(await originalTab.evaluate(() => window.submissions), 0)
  assert.equal(await editor().inputValue(), '')
  assert.equal(await page.evaluate(() => window.submissions), 0)
  await originalTab.close()
  await page.goto(chatURL)
  await open()
  console.log('→ Carry a new question along with live inherited text, without submitting')
  await card('展签文案').dblclick()
  const question = '怎样设计出口的留言区？'
  await frame.getByLabel('消息内容').fill(question)
  await title('带回 ChatGPT').click()
  assert.equal(await handoff(), preview + '\n\n' + question)
  await dialog().getByRole('checkbox', { name: '附上画布中尚未发送的问题' }).uncheck()
  assert.equal(await handoff(), preview)
  await dialog().getByRole('checkbox', { name: '附上画布中尚未发送的问题' }).check()
  await fillDraft().click()
  await frame.locator('.handoff').waitFor({ state: 'detached' })
  assert.equal(await editor().inputValue(), preview + '\n\n' + question)
  assert.equal(await page.evaluate(() => window.submissions), 0)
  assert.equal(context.pages().length, 1)
  assert.deepEqual(problems, [])
  console.log('PASS: inline switch, project matching, linked context, draft protection and no send')
} catch (err) {
  console.error('Unexpected requests or page errors', problems)
  if (page) await screen('failure').catch(() => {})
  throw err
} finally {
  await context?.close()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
