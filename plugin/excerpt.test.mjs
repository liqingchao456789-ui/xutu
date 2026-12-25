import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { projectHint } from './extension/source.js'

const script = async (name) => readFile(new URL('./extension/' + name, import.meta.url), 'utf8')
const worker = (await script('worker.js')).replace(/^import .*$/m, '')
const content = await script('inline.js')
const url = 'https://chatgpt.com/g/g-p-' + 'a'.repeat(32) + '-private-slug/c/thread?private-query'
const text = '  只有右键选中的文字\n\n<literal>  '
const tab = { id: 34, url, title: '测试会话', active: true }
const event = { menuItemId: 'xutu-add-selection', selectionText: text, pageUrl: url, frameId: 0 }
const noop = () => {}

test('native selection menu passes only the chosen excerpt, tab title and verified source to frame 0', async () => {
  let click, menu
  const messages = []
  const chrome = {
    runtime: { onInstalled: { addListener: (f) => f() }, onMessage: { addListener: noop } },
    action: { onClicked: { addListener: noop } },
    contextMenus: {
      create: (opts) => (menu = opts),
      onClicked: { addListener: (f) => (click = f) },
    },
    tabs: { sendMessage: (...args) => messages.push(structuredClone(args)) },
  }
  runInNewContext(worker, { chrome, projectHint, URL, URLSearchParams })
  assert.equal(menu.title, '将选中文字加入叙图')
  assert.equal(menu.id, event.menuItemId)
  assert.deepEqual([...menu.contexts], ['selection'])
  await click(event, tab)
  assert.deepEqual(messages.shift(), [
    34,
    {
      type: 'xutu-excerpt',
      source: 'p=g-p-' + 'a'.repeat(32) + '&c=thread',
      text,
      title: '测试会话',
    },
    { frameId: 0 },
  ])
  const plain = 'https://chatgpt.com/c/plain'
  await click({ ...event, pageUrl: plain }, { ...tab, url: plain })
  assert.equal(messages.shift()[1].source, 'c=plain')
  for (const change of [
    { frameId: 3 },
    { frameUrl: url },
    { selectionText: '   ' },
    { menuItemId: 'other' },
    { pageUrl: plain },
  ])
    await click({ ...event, ...change }, tab)
  for (const bad of [
    'https://not-chatgpt.com/c/thread',
    'https://chatgpt.com/share/thread',
    'https://chatgpt.com/g/foo/project',
    'http://chatgpt.com/c/thread',
    'https://name@chatgpt.com/c/thread',
  ])
    await click({ ...event, pageUrl: bad }, { ...tab, url: bad })
  await click(event, { ...tab, pendingUrl: plain })
  await click(event, { ...tab, active: false })
  assert.deepEqual(messages, [])
})

// Minimal isolated-world UI fixture. No real tab, page text, storage, or network.
function fixture() {
  const location = new URL(url)
  const messages = []
  const connects = []
  let listener, change, port
  function element() {
    return {
      setAttribute: noop,
      toggleAttribute: noop,
      addEventListener: noop,
      attachShadow: element,
      append: noop,
      prepend: noop,
      remove: noop,
      focus: noop,
      getBoundingClientRect: noop,
      showModal() {
        this.open = true
      },
      close() {
        this.open = false
      },
      contentWindow: { postMessage: (payload) => connects.push(structuredClone(payload)) },
    }
  }
  const window = {
    addEventListener: noop,
    navigation: { addEventListener: (_, fn) => (change = fn) },
  }
  window.top = window
  const document = {
    addEventListener: noop,
    createElement: element,
    createElementNS: element,
    body: element(),
    querySelectorAll: () => [],
  }
  const chrome = {
    runtime: {
      id: 'test',
      getURL: () => 'chrome-extension://test/index.html',
      onMessage: { addListener: (f) => (listener = f) },
    },
  }
  class MessageChannel {
    constructor() {
      this.port1 = port = { postMessage: (msg) => messages.push(structuredClone(msg)), close: noop }
    }
  }
  runInNewContext(content, {
    chrome,
    window,
    location,
    document,
    MessageChannel,
    projectHint,
    URL,
    URLSearchParams,
    MutationObserver: class {
      observe() {}
    },
    setTimeout: noop,
    clearTimeout: noop,
  })
  function send(data, sender = { id: 'test' }) {
    listener(data, sender, noop)
  }
  const choose = () =>
    send({ type: 'xutu-excerpt', source: projectHint(url), text, title: tab.title })
  function ready() {
    send({ type: 'xutu-connect', nonce: 'test' })
    port.onmessage({ data: { type: 'ready' } })
  }
  return { send, choose, ready, location, change, messages, connects }
}

test('excerpt waits for private pairing, is never part of the window handshake and is consumed once', () => {
  const f = fixture()
  const forged = { type: 'xutu-excerpt', source: projectHint(url), text, title: tab.title }
  f.send(forged, { id: 'test', tab })
  f.send(forged, { id: 'foreign' })
  f.send({ type: 'xutu-connect', nonce: 'ignored' })
  assert.equal(f.connects.length, 0)
  f.choose()
  assert.equal(f.messages.length, 0)
  f.ready()
  assert.deepEqual(f.connects, [{ type: 'xutu-connect', nonce: 'test', source: projectHint(url) }])
  const excerpt = { type: 'excerpt', source: projectHint(url), text, title: tab.title }
  assert.deepEqual(f.messages, [excerpt])
  const toggle = { type: 'xutu-toggle' }
  f.send(toggle)
  f.send(toggle)
  assert.deepEqual(f.messages.slice(1), [
    { type: 'hide' },
    { type: 'show', source: projectHint(url) },
  ])
  f.send(toggle)
  f.choose()
  assert.deepEqual(f.messages.slice(-2), [{ type: 'show', source: projectHint(url) }, excerpt])
  f.location.href = 'https://chatgpt.com/c/another'
  f.change()
  assert.equal(f.messages.at(-1).type, 'clear-excerpt')
})

test('stale selections are discarded before and during initial pairing', () => {
  const f = fixture()
  f.location.href = 'https://chatgpt.com/c/another'
  f.choose()
  f.send({ type: 'xutu-connect', nonce: 'ignored' })
  assert.equal(f.connects.length, 0)
  f.location.href = url
  f.choose()
  f.location.href = 'https://chatgpt.com/c/another'
  f.change()
  f.location.href = url
  f.ready()
  assert.deepEqual(f.messages, [])
})
