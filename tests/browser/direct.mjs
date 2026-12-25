// npm ci && npm run build:plugins, then
// CHROMIUM=/path/to/chromium node tests/browser/direct.mjs
// An isolated MV3 profile, simulated ChatGPT tabs, the real loopback helper
// and an executable test double. No login, user data or model calls.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createThreadmapServer } from '../../server.mjs'

const root = await mkdtemp(join(tmpdir(), 'xutu-direct-'))
const shots = await mkdtemp(join(tmpdir(), 'xutu-direct-screens-'))
console.log('Screenshots', shots)
const fake = join(root, 'test-cli.cjs')
const webPages = new Map([
  ['https://chatgpt.com/c/alpha', '动线设计'],
  ['https://chatgpt.com/c/bravo', '展签文案'],
])
const local = 'http://127.0.0.1:43130'
const sample = {
  selected: '轮班计划',
  sibling: '物资采购清单',
  prior: '展台和入口两个岗位，每班要安排几个人？',
  answer: '展台两人、入口一人，每班共需要三名志愿者。',
  question: '如果每天分成上午和下午两班，最少要多少人次？',
  reply: '每班三名志愿者，两班一共需要六人次。',
  unrelated: '只在采购会话出现的内容',
  privateTool: '内部工具结果不能进入提问',
}

// Serialized to a separate executable. It supports only the CLI probe,
// a read-only JSONL fixture and a single plain text reply.
async function fixture(data) {
  const fs = await import('node:fs')
  const args = process.argv.slice(2)
  const file = process.argv[1]
  if (args.includes('--help')) {
    console.log(
      '--ignore-user-config --ephemeral --no-read-memories --no-subagents --strict-config --web-search --sandbox',
    )
  } else if (args.includes('features')) {
    for (const [i, k] of args.entries())
      if (k === '--disable') console.log(args[i + 1], 'stable', false)
  } else if (args.includes('app-server') && args.includes('--stdio')) {
    const { createInterface } = await import('node:readline')
    const first = {
      id: 'plan',
      name: data.selected,
      source: 'appServer',
      cwd: '/example/社区书展',
      updatedAt: 1751000000,
      turns: [],
    }
    const second = { ...first, id: 'materials', name: data.sibling }
    const user = (text) => ({ type: 'userMessage', content: [{ type: 'text', text }] })
    const items = [
      user(data.prior),
      { type: 'commandExecution', aggregatedOutput: data.privateTool },
      { type: 'agentMessage', phase: 'final_answer', text: data.answer },
    ]
    for await (const line of createInterface({ input: process.stdin })) {
      const { id, method, params } = JSON.parse(line)
      const respond = (result) => console.log(JSON.stringify({ id, result }))
      if (method === 'initialize') respond({ userAgent: 'xutu-fixture' })
      else if (method === 'initialized') continue
      else if (method === 'thread/list') respond({ data: [first, second], nextCursor: null })
      else if (method === 'thread/read') {
        fs.appendFileSync(file + '.reads', params.threadId + '\n')
        const row = params.threadId === first.id ? first : second
        const turn = { itemsView: 'full', items: row === first ? items : [user(data.unrelated)] }
        respond({ thread: { ...row, turns: [turn] } })
      } else process.exit(2)
    }
  } else if (args.includes('exec') && args.includes('--output-last-message')) {
    fs.writeFileSync(file + '.prompt', fs.readFileSync(0, 'utf8'), { flag: 'wx' })
    fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], data.reply)
  } else process.exit(3)
}

function tabHtml(name) {
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${name}</title>
  <style>
    body{margin:0;font:15px system-ui,sans-serif;display:flex}
    nav{width:235px;height:100vh;background:#fafafa;padding:24px 12px;display:flex;flex-direction:column;gap:8px}
    a{padding:9px;color:inherit;text-decoration:none}
    main{margin:auto;max-width:680px}
  </style>
  <div id="stage-slideover-sidebar"><nav aria-label="聊天历史记录"><a href="/">新聊天</a></nav></div>
  <main><h1>${name}</h1><p>模拟网页正文不应导入画布</p><textarea id="prompt-textarea"></textarea></main></html>`
}
let server, context, page, frame
const issues = []
const title = (name) => frame.getByTitle(name, { exact: true }).filter({ visible: true }).first()
const dialog = () => frame.getByRole('dialog')
const button = (parent, name) => parent.getByRole('button', { name, exact: true })
const card = (name) =>
  frame.locator('[data-card]').filter({ has: frame.getByRole('heading', { name, exact: true }) })
async function screen(name) {
  await page.mouse.move(1250, 830)
  await page.screenshot({ path: join(shots, name + '.png') })
}
async function add() {
  await button(dialog(), '添加到画布').click()
  await dialog().waitFor({ state: 'hidden' })
}
async function openCard(name) {
  await card(name).waitFor()
  assert.equal(await card(name).count(), 1)
  await title('适应画布').click()
  await page.waitForTimeout(400)
  await card(name).dblclick()
  await frame.getByLabel('消息内容', { exact: true }).waitFor()
  await frame.locator('.drawer-head').getByText(name, { exact: true }).waitFor()
}
try {
  await writeFile(
    fake,
    '#!/usr/bin/env node\n(' + fixture.toString() + ')(' + JSON.stringify(sample) + ')\n',
    { mode: 0o700 },
  )
  server = createThreadmapServer({ helper: true, candidates: [fake] })
  server.listen(43130, '127.0.0.1')
  await once(server, 'listening')
  const ext = join(root, 'extension')
  await cp(fileURLToPath(new URL('../../dist-extension', import.meta.url)), ext, {
    recursive: true,
  })
  await appendFile(join(ext, 'worker.js'), '\nglobalThis.testSelection = addSelection;\n')
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    executablePath: process.env.CHROMIUM || chromium.executablePath(),
    channel: 'chromium',
    headless: true,
    viewport: { width: 1350, height: 880 },
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--disable-background-networking',
    ],
  })
  context.setDefaultTimeout(10000)
  context.on('weberror', (error) => issues.push(error.error().message))
  await context.route('**/*', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.protocol === 'chrome-extension:' || url.origin === local) return route.continue()
    if (webPages.has(url.href) && request.method() === 'GET' && request.isNavigationRequest())
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: tabHtml(webPages.get(url.href)),
      })
    issues.push(request.method() + ' ' + url.origin + url.pathname)
    return route.abort()
  })
  await context.routeWebSocket('**/*', (ws) => {
    issues.push('Unexpected WebSocket')
    ws.close()
  })
  page = context.pages()[0] || (await context.newPage())
  const other = await context.newPage()
  await other.goto('https://chatgpt.com/c/bravo')
  await page.goto('https://chatgpt.com/c/alpha')
  await page.bringToFront()
  await page.locator('[data-xutu-launcher]').click()
  const isCanvas = (f) =>
    f.url().startsWith('chrome-extension://') && f.parentFrame() === page.mainFrame()
  frame = page.frames().find(isCanvas) || (await page.waitForEvent('framenavigated', isCanvas))
  console.log('→ Select two existing browser tabs without opening a file')
  await title('导入项目').click()
  const sheet = dialog()
  await sheet.getByText('ChatGPT 网页', { exact: true }).waitFor()
  const alpha = sheet.getByRole('checkbox', { name: '动线设计', exact: true })
  const bravo = sheet.getByRole('checkbox', { name: '展签文案', exact: true })
  await alpha.waitFor()
  assert(await alpha.isChecked())
  assert(!(await bravo.isChecked()))
  await bravo.check()
  await screen('chatgpt-tabs')
  await add()
  for (const name of webPages.values()) {
    await openCard(name)
    await button(frame, '打开原会话').waitFor()
    assert.equal(await frame.getByText('模拟网页正文不应导入画布').count(), 0)
    await button(frame, '返回画布').click()
  }
  console.log('→ Explicitly select one excerpt and append only that text to its existing card')
  await title('返回 ChatGPT').click()
  await page.locator('[data-xutu-launcher]').click({ trial: true })
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  const excerpt = '志愿者排班只需考虑入口和展台。'
  await worker.evaluate(async (text) => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    return globalThis.testSelection(
      { menuItemId: 'xutu-add-selection', frameId: 0, pageUrl: tab.url, selectionText: text },
      tab,
    )
  }, excerpt)
  await sheet.getByText('摘录文字', { exact: true }).waitFor()
  assert.equal(await sheet.locator('textarea').inputValue(), excerpt)
  await screen('excerpt')
  await add()
  await openCard('动线设计')
  await frame.locator('.drawer .history').getByText(excerpt, { exact: true }).waitFor()
  await button(frame, '返回画布').click()
  console.log('→ Review the local authorization and choose a single Codex thread')
  await title('导入项目').click()
  await sheet.getByText('Codex 会话', { exact: true }).click()
  const [review] = await Promise.all([
    context.waitForEvent('page'),
    button(sheet, '连接本机').click(),
  ])
  await button(review, '允许连接').waitFor()
  assert.equal(new URL(review.url()).origin, local)
  assert.equal(await review.locator('#extension').textContent(), new URL(frame.url()).hostname)
  await assert.rejects(readFile(fake + '.reads'), { code: 'ENOENT' })
  await button(review, '允许连接').click()
  await page.bringToFront()
  const chosen = sheet.getByRole('checkbox', { name: sample.selected })
  await chosen.check()
  assert(!(await sheet.getByRole('checkbox', { name: sample.sibling }).isChecked()))
  await assert.rejects(readFile(fake + '.reads'), { code: 'ENOENT' })
  await screen('codex-threads')
  await add()
  await openCard(sample.selected)
  assert.equal((await readFile(fake + '.reads', 'utf8')).trim(), 'plan')
  assert.equal(await frame.getByText(sample.sibling, { exact: true }).count(), 0)
  const conversation = frame.locator('.drawer .history')
  await conversation.getByText(sample.prior, { exact: true }).waitFor()
  await conversation.getByText(sample.answer, { exact: true }).waitFor()
  const composer = frame.getByLabel('消息内容', { exact: true })
  console.log('→ Ask within the block and verify the CLI receives exactly its visible history')
  await composer.fill(sample.question)
  await screen('question')
  await button(frame.locator('.composer'), '提问').click()
  await conversation.getByText(sample.reply, { exact: true }).waitFor()
  assert.equal(await composer.inputValue(), '')
  assert.equal(await page.locator('#prompt-textarea').inputValue(), '')
  await screen('answer')
  const prompt = await readFile(fake + '.prompt', 'utf8')
  const messages = JSON.parse(prompt.slice(prompt.indexOf('[{"role":')))
  assert.deepEqual(messages.slice(-3), [
    { role: 'user', content: sample.prior },
    { role: 'assistant', content: sample.answer },
    { role: 'user', content: sample.question },
  ])
  for (const hidden of [
    excerpt,
    sample.privateTool,
    sample.unrelated,
    sample.sibling,
    ...webPages.values(),
    '模拟网页正文不应导入画布',
  ]) {
    assert(!prompt.includes(hidden), 'Unexpected context: ' + hidden)
  }
  assert.deepEqual(issues, [])
  console.log(
    'PASS: browser tab selection, local pairing, limited Codex import, in-block question and answer',
  )
} catch (error) {
  console.error('Unexpected network or browser errors', issues)
  if (page) await screen('failure').catch(() => {})
  throw error
} finally {
  if (server?.listening) {
    server.close()
    server.closeAllConnections()
  }
  await context?.close()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
