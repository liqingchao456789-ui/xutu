// Runs only in Chrome's isolated world. projectHint is bundled by build.mjs.
const page = chrome.runtime.getURL('index.html')
const launcher = document.createElement('div')
launcher.setAttribute('data-xutu-launcher', '')
const root = launcher.attachShadow({ mode: 'closed' })
const style = document.createElement('style')
style.textContent = `
  :host{display:block;flex:none;min-width:0;box-sizing:border-box;color:inherit}
  button{cursor:pointer;background:none;color:inherit;font:inherit;font-size:14px;
    border:none;border-radius:10px;display:flex;align-items:center;gap:10px;
    padding:8px 10px;min-height:36px;width:100%;box-sizing:border-box;white-space:nowrap}
  button:hover{background:color-mix(in srgb,currentColor 7%,transparent)}
  button:focus-visible{outline:2px solid #5980c2;outline-offset:-2px}
  svg{width:19px;height:19px;flex:none}
  :host([data-floating]){position:fixed!important;left:12px;bottom:68px;z-index:1000;
    font-family:system-ui,sans-serif;color:CanvasText;color-scheme:light dark}
  :host([data-floating]) button{background:Canvas;border:1px solid color-mix(in srgb,currentColor 14%,transparent);
    border-radius:18px;box-shadow:0 1px 4px #0001;padding:7px 13px;font-size:13px;gap:6px}
`
const launch = document.createElement('button')
launch.type = 'button'
launch.title = '叙图 · 切换画布模式'
launch.ariaLabel = '画布模式'
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
svg.setAttribute('viewBox', '0 0 24 24')
const path = document.createElementNS(svg.namespaceURI, 'path')
for (const [name, value] of Object.entries({
  d: 'M3 3h6v6H3z M3 15h6v6H3z M15 9h6v6h-6z M9 6l6 5 M9 18l6-5',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '1.65',
  'stroke-linejoin': 'round',
}))
  path.setAttribute(name, value)
svg.append(path)
launch.append(svg, '画布模式')
root.append(style, launch)

// Keep the frame outside React's sidebar so collapsing or remounting the nav
// doesn't reset the user's canvas. A modal makes the original UI inert.
const shell = document.createElement('div')
const layer = shell.attachShadow({ mode: 'closed' })
const surface = document.createElement('dialog')
surface.ariaLabel = '叙图画布'
const sheet = document.createElement('style')
sheet.textContent = `
 dialog{margin:0;inset:0;padding:0;width:100%;height:100%;max-width:none;max-height:none;
   border:none;background:#fff;color:#222;overflow:hidden;overscroll-behavior:none}
 dialog:not([open]){display:block;position:fixed;visibility:hidden;pointer-events:none}
 dialog::backdrop{background:#fff}
 iframe{display:block;width:100%;height:100%;border:none}
 .notice{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;
   background:#fafaf9;gap:16px;font:14px system-ui,sans-serif}
 .notice[hidden]{display:none}
 button{cursor:pointer;background:#202020;border:none;border-radius:8px;color:white;padding:10px 16px}
`
const notice = document.createElement('div')
notice.className = 'notice'
const note = document.createElement('span')
const back = document.createElement('button')
back.type = 'button'
back.textContent = '返回 ChatGPT'
notice.append(note, back)
surface.append(notice)
layer.append(sheet, surface)
let frame,
  port,
  timer,
  target,
  inserting = false
let schedule = 0
const hint = () => projectHint(location.href)
const place = () => {
  schedule = 0
  if (!chrome.runtime?.id) {
    observer.disconnect()
    launcher.remove()
    shell.remove()
    return
  }
  // Only inspect navigation landmarks and layout, never chat entries or titles.
  const sidebar = Array.from(
    document.querySelectorAll(
      '#stage-slideover-sidebar nav, #stage-sidebar nav, aside nav, nav[aria-label], #stage-slideover-sidebar',
    ),
  )
    .filter((el) => {
      const { width, height, right, left } = el.getBoundingClientRect()
      return width > 130 && width < 480 && height > 90 && right > 130 && left < 110
    })
    .sort((a, b) => Number(b.tagName === 'NAV') - Number(a.tagName === 'NAV'))[0]
  const parent = sidebar || document.body
  if (launcher.parentNode !== parent) {
    launcher.toggleAttribute('data-floating', !sidebar)
    if (sidebar) {
      const home = sidebar.querySelector('a[href="/"]')
      if (home && home.parentNode === sidebar) home.after(launcher)
      else sidebar.prepend(launcher)
    } else parent.append(launcher)
  }
  if (!shell.isConnected) document.body.append(shell)
}
function requestPlacement() {
  if (!schedule) schedule = requestAnimationFrame(place)
}
const observer = new MutationObserver(requestPlacement)
observer.observe(document.documentElement, { childList: true, subtree: true })
window.addEventListener('resize', requestPlacement)
document.addEventListener('transitionend', requestPlacement, true)
place()

// A newly created iframe needs time to pair. A warm one consumes the message
// immediately. Never persist pending text or include it in window.postMessage.
let queuedExcerpt
function deliverExcerpt() {
  if (!port || !queuedExcerpt) return
  const { source, text, title } = queuedExcerpt
  queuedExcerpt = undefined
  if (surface.open && !document.hidden && location.pathname === target && source === hint())
    port.postMessage({ type: 'excerpt', source, text, title })
}
function discardExcerpt() {
  queuedExcerpt = undefined
  port?.postMessage({ type: 'clear-excerpt' })
}
window.navigation?.addEventListener('currententrychange', () => {
  if (location.pathname !== target) discardExcerpt()
})
window.addEventListener('pagehide', discardExcerpt)

function dispose() {
  queuedExcerpt = undefined
  clearTimeout(timer)
  port?.close()
  port = undefined
  frame?.remove()
  frame = undefined
}
function hide() {
  queuedExcerpt = undefined
  surface.close()
  port?.postMessage({ type: 'hide' })
  if (!port) dispose()
}
function open() {
  if (inserting || surface.open) return
  target = location.pathname
  if (!frame) {
    notice.hidden = false
    note.textContent = '正在打开叙图…'
    frame = document.createElement('iframe')
    frame.title = '叙图 · 会话画布'
    frame.referrerPolicy = 'no-referrer'
    frame.allow = 'clipboard-write'
    frame.src = page
    surface.prepend(frame)
    timer = setTimeout(() => {
      if (!port) {
        dispose()
        note.textContent = '画布未能加载，请刷新 ChatGPT 后重试。'
      }
    }, 8000)
  }
  surface.showModal()
  // Keep the hidden viewport measurable, and only refocus after layout.
  if (port) {
    frame.getBoundingClientRect()
    port.postMessage({ type: 'show', source: hint() })
  }
  frame?.focus()
}
function toggle() {
  if (inserting) return
  if (surface.open) hide()
  else open()
}
launch.addEventListener('click', (e) => {
  if (e.isTrusted) toggle()
})
back.addEventListener('click', hide)
surface.addEventListener('cancel', (e) => {
  e.preventDefault()
  hide()
})

async function receive(channel, message) {
  if (channel !== port || !message) return
  if (message.type === 'unmount' && !surface.open && !inserting) {
    dispose()
    return
  }
  if (!surface.open || inserting) return
  if (message.type === 'close') return hide()
  if (message.type !== 'draft' || typeof message.text !== 'string') return
  const reply = (result) => channel.postMessage({ type: 'result', id: message.id, ...result })
  if (location.pathname !== target || hint() !== message.source) {
    reply({ ok: false, error: '当前页面已切换，请返回 ChatGPT 核对目标，再重新打开画布。' })
    return
  }
  inserting = true
  surface.close()
  try {
    const result = await globalThis.xutuInsertDraft(message.text)
    if (!result.ok) surface.showModal()
    reply(result)
    if (result.ok) channel.postMessage({ type: 'hide' })
  } catch {
    if (!surface.open) surface.showModal()
    reply({ ok: false, error: '无法确认草稿是否写入，请回到对话核对。' })
  } finally {
    inserting = false
  }
}

// Receive the frame's random challenge through Chrome, then transfer a private
// MessagePort directly to our extension frame. The host gets no window messages.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return
  if (message?.type === 'xutu-excerpt') {
    if (
      window !== window.top ||
      document.hidden ||
      inserting ||
      surface.open ||
      typeof message.text !== 'string' ||
      !message.text.trim() ||
      typeof message.title !== 'string' ||
      message.source !== hint() ||
      !new URLSearchParams(message.source).has('c')
    )
      return
    open()
    queuedExcerpt = message
    deliverExcerpt()
    respond(true)
    return
  }
  if (message?.type === 'xutu-toggle') {
    toggle()
    respond(true)
  }
  if (message?.type !== 'xutu-connect' || !frame?.contentWindow) return
  const { port1, port2 } = new MessageChannel()
  const limit = setTimeout(() => port1.close(), 5000)
  port1.onmessage = ({ data }) => {
    if (data?.type === 'ready' && frame && port !== port1) {
      clearTimeout(limit)
      clearTimeout(timer)
      port?.close()
      port = port1
      notice.hidden = true
      if (surface.open) {
        frame.focus()
        deliverExcerpt()
      } else port.postMessage({ type: 'hide' })
      return
    }
    void receive(port1, data)
  }
  frame.contentWindow.postMessage(
    { type: 'xutu-connect', nonce: message.nonce, source: hint() },
    new URL(page).origin,
    [port2],
  )
  respond(true)
})
