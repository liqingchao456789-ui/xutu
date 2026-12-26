// Run through desktop.mjs --project-links --context. Only the catalog/model,
// OS navigation, native consent sheet and Codex's trust decision are simulated.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { desktopContext } from '../../native-context.mjs'

export async function exerciseContext({
  page,
  card,
  button,
  shot,
  target,
  threads,
  bodies,
  turns,
}) {
  const home = await mkdtemp(join(tmpdir(), 'xutu-opt-in-'))
  const opened = []
  let trust = 'review'
  let hold
  const port = desktopContext(undefined, {
    home,
    inspect: async () => {
      if (hold) await hold
      return trust
    },
  })
  const dir = join(home, 'xutu')
  const consume = async (id) => {
    const script = (await readdir(dir)).find((n) => n.endsWith('.cjs'))
    return new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [join(dir, script)],
        { cwd: home, timeout: 4000, env: { HOME: home, CODEX_HOME: home } },
        (err, stdout) => (err ? reject(err) : resolve(stdout)),
      )
      child.stdin.end(
        JSON.stringify({
          hook_event_name: 'UserPromptSubmit',
          session_id: id,
          prompt: 'question-not-sent',
        }),
      )
    })
  }
  const enter = async () => {
    const visit = randomUUID()
    await port.line('visit:' + visit)
    await page.evaluate(
      ({ visit, threadId }) => {
        window.dispatchEvent(
          new CustomEvent('xutu-entry', { detail: { visit, threadId, inherit: true } }),
        )
      },
      { visit, threadId: target.id },
    )
    await page.waitForTimeout(530)
  }
  const dialog = page.getByRole('dialog')
  const tap = (name) => dialog.getByRole('button', { name, exact: true }).click()
  const choose = () => card(target.title).click()
  const jump = () => card(target.title).dblclick()
  const control = page.locator('.context-control')
  const waitOpen = async (n) => {
    for (let i = 0; i < 100 && opened.length < n; i++) await page.waitForTimeout(35)
    assert.equal(opened.length, n)
    assert.equal(opened.at(-1).split(':').at(-1), target.id)
  }
  try {
    await page.exposeFunction('desktopCall', async (line) => {
      if (line.startsWith('open:')) {
        await port.line(line.replace('open:', 'opened:'))
        opened.push(line)
        return ''
      }
      return (await port.line(line)) || ''
    })
    await page.evaluate(() => {
      window.webkit.messageHandlers.xutu.postMessage = async (line) => {
        const reply = await window.desktopCall(line)
        if (reply) window.dispatchEvent(new CustomEvent('xutu-context', { detail: reply }))
      }
    })
    await enter()
    await button('连线继承 · 未启用').waitFor()
    await jump()
    await waitOpen(1)
    assert.deepEqual(bodies, [])
    assert.deepEqual(await readdir(home), [])
    await control.click()
    await shot('context-off', 160)
    await tap('安装本机钩子')
    await dialog.getByText('待审核', { exact: true }).waitFor()
    await shot('context-review', 160)
    await tap('完成')
    await jump()
    await dialog.getByText('仅打开会话', { exact: true }).waitFor()
    assert.deepEqual(bodies, [])
    assert.equal(opened.length, 1)
    await tap('仅打开会话')
    await waitOpen(2)
    trust = 'ready'
    await enter()
    await button('连线继承 · 已启用').waitFor()
    await choose()
    const panel = page.locator('.inherit-panel')
    await panel.getByText('Codex 下一问 · 3 个来源', { exact: true }).waitFor()
    await shot('context-scope', 200)
    await jump()
    await waitOpen(3)
    assert.deepEqual([...new Set(bodies)], [threads[0].id])
    assert.equal(await consume(threads[1].id), '')
    const delivered = JSON.parse(await consume(target.id)).hookSpecificOutput.additionalContext
    for (const allowed of ['早上七点', '收录沿江', '人声片段']) assert(delivered.includes(allowed))
    for (const excluded of [threads[1].title, '本期手册介绍', 'question-not-sent'])
      assert(!delivered.includes(excluded))
    assert.equal(await consume(target.id), '')
    assert.deepEqual(turns, [])
    console.log(
      'PASS optional setup, review, double-click, lazy source loading and scoped context via real submit script',
    )
    await enter()
    await choose()
    await button('预览').click()
    const preview = await dialog.locator('.prompt pre').innerText()
    assert.equal(JSON.parse(delivered.split('\n').at(-1)).上游资料, preview)
    await shot('context-preview', 110)
    await dialog.getByTitle('关闭', { exact: true }).click()
    await button('返回 Codex').click()
    await waitOpen(4)
    await enter()
    assert.equal(await consume(target.id), '')
    await choose()
    await panel.getByRole('switch', { name: '自动继承' }).click()
    await jump()
    await waitOpen(5)
    assert.equal(await consume(target.id), '')
    await panel.getByRole('switch', { name: '自动继承' }).click()
    await button('整理消息').click()
    await page.getByText('本期手册介绍山林小径。', { exact: true }).waitFor()
    assert.equal(await page.locator('.drawer textarea').count(), 0)
    await button('在 Codex 提问').click()
    await waitOpen(6)
    assert.match(await consume(target.id), /早上七点/)
    await enter()
    let release
    hold = new Promise((resolve) => {
      release = resolve
    })
    await jump()
    await page.locator('.context-control').getByText('准备资料…').waitFor()
    await page.keyboard.press('Escape')
    release()
    hold = null
    await page.waitForTimeout(440)
    assert.equal(opened.length, 6)
    assert.equal(await consume(target.id), '')
    let busy = false
    await page.route('**/api/codex/sync', (route) => {
      const { id } = route.request().postDataJSON()
      if (id !== threads[0].id) return route.fallback()
      return route.fulfill({
        json: {
          thread: {
            ...threads[0],
            busy,
            messages: [
              { role: 'user', content: '录音时间为早上七点。' },
              {
                role: 'assistant',
                content: '过早的资料' + '水鸟与树叶'.repeat(9000) + '新的约定用双声道。',
              },
            ],
          },
        },
      })
    })
    await jump()
    await dialog.getByText('使用最近片段', { exact: true }).waitFor()
    assert.equal(opened.length, 6)
    assert.equal(await consume(target.id), '')
    const excerpt = await dialog.locator('pre.preview').textContent()
    assert(!excerpt.includes('过早的资料'))
    for (const included of ['新的约定用双声道', '收录沿江', '人声片段', '仅保留最近片段'])
      assert(excerpt.includes(included))
    await shot('context-long', 130)
    await tap('使用最近片段')
    await waitOpen(7)
    const finalText = JSON.parse(await consume(target.id)).hookSpecificOutput.additionalContext
    assert.equal(JSON.parse(finalText.split('\n').at(-1)).上游资料, excerpt)
    await enter()
    busy = true
    await jump()
    await dialog.getByText(/有上游会话正在生成/).waitFor()
    assert.equal(opened.length, 7)
    await tap('仅打开会话')
    await waitOpen(8)
    assert.equal(await consume(target.id), '')
    await enter()
    console.log(
      'PASS oversized grant requires explicit recent excerpt, and busy sources never fall back to old data',
    )
    await control.click()
    await tap('移除钩子')
    await dialog.getByText('未启用', { exact: true }).waitFor()
    assert.deepEqual(turns, [])
    console.log(
      'PASS exact preview, re-entry, pause, organize-only view, cancel and disable with no prompt sent by the canvas',
    )
  } finally {
    port.clear()
    await rm(home, { recursive: true, force: true, maxRetries: 3 })
  }
}
