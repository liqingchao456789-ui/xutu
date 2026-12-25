// Run against a built local instance with: node tests/browser/split.mjs
// A fresh, short-lived context per viewport. All chat and external requests fail closed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:43127'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})

async function test(width, height) {
  const context = await browser.newContext({
    viewport: {width, height}, acceptDownloads: true, serviceWorkers: 'block',
  })
  const problems = []
  await context.route('**/*', route => {
    const r = route.request()
    const url = new URL(r.url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
    if (url.origin === base && r.method() === 'GET') {
      if (url.pathname === '/api/status') return route.fulfill({json:{name:'threadmap',codex:false}})
      if (!url.pathname.startsWith('/api/')) return route.continue()
    }
    problems.push('Blocked request: ' + r.method() + ' ' + url.pathname)
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => problems.push(e.message))
  const card = id => page.locator('[data-card="' + id + '"]')
  const sheet = page.getByRole('dialog')
  const notice = page.locator('.split-notice').filter({visible:true}).first()
  const messages = page.locator('.drawer .history .message')
  const draft = page.getByLabel('消息内容',{exact:true})
  const button = (scope, name) => scope.getByRole('button',{name, exact:true})
  const cut = i => sheet.locator('button.cut-point[data-index="' + i + '"]')
  const field = i => sheet.locator('input[aria-label="第 ' + i + ' 块标题"]')
  const heading = page.locator('.drawer-head b').first()
  const tag = 'QA-' + width
  const unsent = tag + ' 未发出的输入，保留到最后一块'
  const second = tag + ' 第二块'
  const third = tag + ' 第三块'
  const fourth = tag + ' 再次切分'
  let phase = ''
  function step(text) {
    phase = text
    console.log('[' + width + '×' + height + '] ' + phase)
  }

  async function backup() {
    await page.locator('header').getByTitle('导入、备份与设置',{exact:true}).click()
    const downloading = page.waitForEvent('download')
    await button(page,'导出项目备份').click()
    const file = await downloading
    const stream = await file.createReadStream()
    const parts = []
    for await (const chunk of stream) parts.push(chunk)
    const payload = JSON.parse(Buffer.concat(parts).toString('utf8'))
    assert.equal(payload.type, 'xutu-project')
    return payload.data
  }

  async function openSplit() {
    await page.locator('.drawer-head [title="切分对话"]').click()
    await cut(1).waitFor()
  }

  async function chooseCuts(...indices) {
    const buttons = sheet.locator('.cut-point[data-index]')
    const available = await buttons.evaluateAll(elements => elements.map(el => Number(el.dataset.index)))
    for (const i of indices) assert(available.includes(i), 'Missing cut ' + i)
    // Preserve the order requested by the caller, including reverse-order selections.
    for (const i of new Set([...indices, ...available])) {
      const selected = indices.includes(i)
      if ((await cut(i).getAttribute('aria-pressed')) !== String(selected)) await cut(i).click()
      assert.equal(await cut(i).getAttribute('aria-pressed'),String(selected))
    }
  }

  async function expectChat(name, contents) {
    await heading.filter({hasText:name}).waitFor()
    assert.equal((await heading.textContent()).trim(), name)
    await messages.first().waitFor()
    const shown = await messages.evaluateAll(els => els.map(el => el.id))
    assert.deepEqual(shown, contents.map(m=>'message-'+m.id), 'Wrong message IDs in ' + name)
    assert.equal(await draft.inputValue(), unsent, 'Unsent draft moved to the wrong chat')
    assert.equal(await page.locator('.react-flow__node').count(), 0)
  }

  async function confirm(name, contents) {
    await button(sheet,'确认切分').click()
    await sheet.waitFor({state:'hidden'})
    await notice.waitFor()
    await expectChat(name, contents)
    await button(notice,'撤销切分').waitFor()
    await button(notice,'在画布查看').waitFor()
  }

  async function locateOnMap(name, others) {
    await button(notice,'在画布查看').click()
    await card('root').waitFor()
    await page.locator('.drawer').waitFor({state:'detached'})
    const selected = page.locator('.react-flow__node [data-card]').filter({hasText:name})
    await selected.waitFor()
    await page.waitForTimeout(550)
    const id = await selected.getAttribute('data-card')
    assert(id)
    for (const part of [name, ...others]) {
      const segment = page.locator('.react-flow__node [data-card]').filter({hasText:part})
      assert(await segment.evaluate(el => {
        const r=el.getBoundingClientRect(), pane=el.closest('.mapBox').getBoundingClientRect()
        const x=r.x+r.width/2, y=r.y+r.height/2
        return x>=pane.left && x<=pane.right && y>=pane.top && y<=pane.bottom &&
          document.elementFromPoint(x,y)?.closest('[data-card]')===el
      }), 'Segment must be visible and unobscured on return to canvas: '+part)
    }
    return id
  }

  async function closeInspector() {
    const close = page.locator('.inherit-panel [title="取消选择"]')
    if (await close.isVisible()) await close.click()
  }

  async function previewDownstream(original) {
    await closeInspector()
    await page.getByTitle('适应画布',{exact:true}).click()
    await page.waitForTimeout(400)
    await card('plan').dblclick()
    await page.getByTitle('预览实际发送的上下文',{exact:true}).filter({visible:true}).first().click()
    await sheet.locator('.prompt pre').first().waitFor()
    const preview = (await sheet.locator('.prompt pre').allTextContents()).join('\n')
    let prev = -1
    for (const m of original) {
      const at = preview.indexOf(m.content)
      assert(at>prev, 'Missing or out-of-order original message ' + m.id)
      assert.equal(preview.lastIndexOf(m.content), at, 'Duplicated original message ' + m.id)
      prev = at
    }
    assert(!preview.includes(unsent), 'Unsent text leaked into downstream context')
    await sheet.getByTitle('关闭',{exact:true}).click()
    await button(page,'返回画布').click()
    await card('root').waitFor()
    await page.waitForTimeout(220)
  }

  function verifySplit(data, before, groups) {
    const original = before.conversations.stay.messages
    const ids = groups.map(([id]) => id)
    assert.equal(new Set(ids).size, groups.length)
    assert.equal(data.nodes.length, before.nodes.length + groups.length - 1)
    assert.equal(data.edges.length, before.edges.length + groups.length - 1)
    assert(!JSON.stringify(data).includes(unsent), 'Draft was incorrectly saved as a message')
    for (const [id,name,content] of groups) {
      assert.equal(data.nodes.find(n => n.id===id)?.data.topic,name)
      assert.deepEqual(data.conversations[id].messages, content)
    }
    assert.deepEqual(ids.flatMap(id => data.conversations[id].messages),original)
    const chain = ['root', ...ids, 'plan']
    for (let i=1;i<chain.length;i++) {
      const links = data.edges.filter(e=>e.source===chain[i-1] && e.target===chain[i])
      assert.equal(links.length, 1, 'Broken inheritance chain at '+chain[i])
      assert.equal(links[0].data.mode,'full')
      assert.notEqual(links[0].data.enabled,false)
    }
    assert(!data.edges.some(e=>e.source==='stay' && e.target==='plan'))
    for (const [id,chat] of Object.entries(before.conversations)) {
      if (id!=='stay') assert.deepEqual(data.conversations[id],chat)
    }
  }

  try {
    step('Open the four-message example, add an unsent draft, select a cut and cancel')
    await page.goto(base)
    await card('stay').waitFor()
    const before = await backup()
    const original = before.conversations.stay.messages
    const initial = before.nodes.find(n=>n.id==='stay').data.topic
    assert.equal(original.length,4)
    await card('stay').dblclick()
    await draft.fill(unsent)
    await expectChat(initial, original)
    await openSplit()
    assert.equal(await sheet.locator('button.cut-point').count(),3)
    assert(await button(sheet,'确认切分').isDisabled())
    await chooseCuts(1)
    await field(2).fill(' ')
    assert(await button(sheet,'确认切分').isDisabled())
    await field(2).fill(tag+' 取消测试')
    const cancel = button(sheet,'取消')
    if (await cancel.isVisible()) await cancel.click()
    else await sheet.getByTitle('关闭',{exact:true}).click()
    await sheet.waitFor({state:'hidden'})
    await expectChat(initial,original)
    assert(!(await notice.isVisible()))

    step('Start from a message, split once, then undo and recover the draft and graph')
    if (width>900) {
      await messages.nth(2).hover()
      await messages.nth(2).getByTitle('从这条消息开始切分',{exact:true}).click()
      await cut(2).waitFor()
      assert.equal(await cut(2).getAttribute('aria-pressed'),'true')
      assert.equal(await sheet.locator('button.cut-point[aria-pressed=true]').count(),1)
    } else {
      await openSplit()
      await chooseCuts(2)
    }
    await field(2).fill(tag+' 临时尾段')
    await confirm(tag+' 临时尾段',original.slice(2))
    await button(notice,'撤销切分').click()
    await expectChat(initial,original)
    await button(page,'返回画布').click()
    await card('stay').waitFor()
    await page.waitForTimeout(250)
    const restored = await backup()
    assert.deepEqual(restored.nodes,before.nodes)
    assert.deepEqual(restored.edges,before.edges)
    assert.deepEqual(restored.conversations,before.conversations)

    step('Pick two cuts in reverse order and check titles, preservation of IDs and inherited text')
    await closeInspector()
    await card('stay').dblclick()
    await expectChat(initial,original)
    await openSplit()
    await chooseCuts(2,1)
    await field(2).fill(second)
    await field(3).fill(third)
    await confirm(third,original.slice(2))
    const thirdId = await locateOnMap(third,[initial,second])
    const split = await backup()
    const secondId = split.nodes.find(n=>n.data.topic===second)?.id
    assert(secondId)
    const head = [['stay',initial,original.slice(0,1)],[secondId,second,original.slice(1,2)]]
    verifySplit(split,before,[...head,[thirdId,third,original.slice(2)]])
    await previewDownstream(original)

    step('Split the final two-message section again; verify all four sections after reload')
    await closeInspector()
    await card(thirdId).dblclick()
    await expectChat(third,original.slice(2))
    await openSplit()
    await chooseCuts(1)
    await field(2).fill(fourth)
    await confirm(fourth, original.slice(3))
    const fourthId = await locateOnMap(fourth,[third])
    const groups = [...head,[thirdId,third,original.slice(2,3)],[fourthId,fourth,original.slice(3)]]
    verifySplit(await backup(),before,groups)
    await page.getByText('已保存',{exact:true}).waitFor({state:'attached'})
    assert.equal(await page.locator('.storage-error').count(),0)
    await page.reload()
    await card(fourthId).waitFor()
    verifySplit(await backup(),before,groups)
    await previewDownstream(original)
    assert.deepEqual(problems,[])
    step('PASS')
  } catch (e) {
    console.error('FAIL ' + width + '×' + height + ': ' + phase, problems)
    console.error((await page.locator('body').innerText()).slice(-1000))
    throw e
  } finally {
    await context.close()
  }
}

try {
  const failures = []
  for (const [width,height] of [[1440,900],[390,844]]) {
    try { await test(width,height) }
    catch (e) { failures.push(e); console.error(e.message) }
  }
  if (failures.length) throw new AggregateError(failures,'Split-session QA failed')
} finally {
  await browser.close()
}
