import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { chromium } from 'playwright-core'

const source = await readFile(new URL('./extension/composer.js', import.meta.url), 'utf8')

test('does nothing on load, invalid text, a different origin or a child frame', async () => {
  let searches = 0
  const window = {}
  window.top = window
  const env = {
    window,
    location: { origin: 'https://chatgpt.com' },
    document: {
      querySelectorAll: () => {
        searches++
        return []
      },
    },
  }
  runInNewContext(source, env)
  for (const bad of ['', '  \n', 1, null, { text: 'a' }, 'a\0b']) {
    assert.equal((await env.xutuInsertDraft(bad)).ok, false)
  }
  env.location.origin = 'https://chatgpt.com.example.org'
  assert.equal((await env.xutuInsertDraft('a')).ok, false)
  env.location.origin = 'https://chatgpt.com'
  window.top = {}
  assert.equal((await env.xutuInsertDraft('a')).ok, false)
  window.top = window
  env.document.hidden = true
  assert.equal((await env.xutuInsertDraft('a')).ok, false)
  assert.equal(searches, 0)
  env.document.hidden = false
  assert.equal((await env.xutuInsertDraft('a')).ok, false)
  assert.equal(searches, 1)
})

// Set CHROMIUM to a local Chromium executable to exercise real editing events.
// All navigation is fulfilled in memory in an offline context.
test(
  'insert only reviewed plain text in an empty visible composer',
  {
    skip: !process.env.CHROMIUM && 'Set CHROMIUM to run offline browser checks',
  },
  async (t) => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
    t.after(() => browser.close())
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
    const page = await context.newPage()
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><form></form>' })
        : route.abort(),
    )
    await page.goto('https://chatgpt.com/c/fixture')
    await page.addScriptTag({ content: source })
    await page.evaluate(() => {
      window.events = []
      for (const type of [
        'submit',
        'click',
        'keydown',
        'keyup',
        'change',
        'beforeinput',
        'input',
      ]) {
        document.addEventListener(
          type,
          (event) => {
            window.events.push(type)
            if (type === 'submit') event.preventDefault()
          },
          true,
        )
      }
    })
    const setup = (html) =>
      page.evaluate((html) => {
        document.querySelector('form').innerHTML = html + '<button type="submit">发送</button>'
        window.events = []
      }, html)
    const insert = (draft) => page.evaluate((text) => window.xutuInsertDraft(text), draft)
    const events = () => page.evaluate(() => window.events)
    const draft = '【参考】\r\n\r\n<em> & " \t  📚\n下一行\n'
    const plain = draft.replaceAll('\r\n', '\n')
    const textarea = '<textarea id="prompt-textarea"></textarea>'
    const empty =
      '<div id="prompt-textarea" class="ProseMirror" contenteditable="true">' +
      '<p data-placeholder="提问"><br class="ProseMirror-trailingBreak"></p></div>'

    await setup('<div style="display:none">' + textarea + '</div>' + empty)
    assert.deepEqual(await insert(draft), { ok: true })
    assert.deepEqual(await page.locator('p').allTextContents(), plain.split('\n'))
    assert.equal(await page.locator('em').count(), 0)
    assert.equal(await page.locator('textarea').inputValue(), '')
    assert.equal((await insert(draft)).ok, false)
    assert.deepEqual(await events(), ['beforeinput', 'input'])

    await setup(textarea)
    const pair = await page.evaluate(
      (text) => Promise.all([window.xutuInsertDraft(text), window.xutuInsertDraft('重复')]),
      draft,
    )
    assert.deepEqual(
      pair.map((r) => r.ok),
      [true, false],
    )
    assert.equal(await page.locator('textarea').inputValue(), plain)
    assert.equal((await insert('其他内容')).ok, false)
    assert.deepEqual(await events(), ['beforeinput', 'input'])

    for (const denied of [
      textarea + empty,
      '<fieldset disabled>' + textarea + '</fieldset>',
      '<div style="opacity:0">' + empty + '</div>',
      '<div aria-hidden="true">' + empty + '</div>',
      '<div aria-disabled="true">' + empty + '</div>',
      '<div inert>' + empty + '</div>',
      '<textarea id="prompt-textarea" readonly></textarea>',
      '<textarea id="prompt-textarea" maxlength="1"></textarea>',
      '<textarea id="prompt-textarea"> </textarea>',
      '<div id="prompt-textarea" contenteditable="true"><p>已有草稿</p></div>',
      '<div id="prompt-textarea" contenteditable="true" style="height:20px"><img></div>',
    ]) {
      await setup(denied)
      assert.equal((await insert(draft)).ok, false, denied)
      assert.deepEqual(await events(), [])
    }

    for (const [count, phase] of ['focus', 'beforeinput', 'input'].entries()) {
      await setup(textarea)
      await page.locator('textarea').evaluate((el, phase) => {
        el.addEventListener(phase, () => {
          el.value = '自动恢复的草稿'
        })
      }, phase)
      assert.equal((await insert(draft)).ok, false)
      assert.equal(await page.locator('textarea').inputValue(), '自动恢复的草稿')
      assert.deepEqual(await events(), ['beforeinput', 'input'].slice(0, count))
    }

    await setup(textarea)
    await page
      .locator('textarea')
      .evaluate((el) =>
        el.addEventListener('focus', () => history.pushState({}, '', '/c/different')),
      )
    assert.equal((await insert(draft)).ok, false)
    assert.equal(await page.locator('textarea').inputValue(), '')
    assert.deepEqual(await events(), [])

    await setup(textarea)
    await page
      .locator('textarea')
      .evaluate((el) => el.addEventListener('beforeinput', (e) => e.preventDefault()))
    assert.equal((await insert(draft)).ok, false)
    assert.equal(await page.locator('textarea').inputValue(), '')
    assert.deepEqual(await events(), ['beforeinput'])
  },
)
