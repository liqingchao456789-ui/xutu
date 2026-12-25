import { projectHint } from './source.js'
async function openCanvas(tab) {
  if (tab.url && new URL(tab.url).origin === 'https://chatgpt.com') {
    try {
      const handled = await chrome.tabs.sendMessage(tab.id, { type: 'xutu-toggle' }, { frameId: 0 })
      if (handled) return
    } catch {
      /* Already-open pages may need one refresh after install. */
    }
  }
  const base = chrome.runtime.getURL('index.html')
  const source = projectHint(tab.url, tab.id)
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] })
  const existing = contexts.find(
    (c) => c.tabId > 0 && c.documentUrl?.split('#')[0] === base && c.incognito === tab.incognito,
  )
  if (existing) {
    if (existing.tabId === tab.id) return
    await chrome.runtime.sendMessage({ type: 'xutu-open', source }).catch(() => {})
    await chrome.tabs.update(existing.tabId, { active: true })
    await chrome.windows.update(existing.windowId, { focused: true })
  } else {
    await chrome.tabs.create({ url: base + (source ? '#' + source : ''), windowId: tab.windowId })
  }
}
chrome.action.onClicked.addListener(openCanvas)

// This native menu is the only source of selection text. Never ask a page
// script for the selection or keep it in storage, URLs, logs or a retry queue.
const selectionMenu = 'xutu-add-selection'
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: selectionMenu,
    title: '将选中文字加入叙图',
    contexts: ['selection'],
    documentUrlPatterns: ['https://chatgpt.com/c/*', 'https://chatgpt.com/g/*/c/*'],
  })
})
async function addSelection(info, tab) {
  if (
    info.menuItemId !== selectionMenu ||
    (info.frameId !== undefined && info.frameId !== 0) ||
    info.frameUrl ||
    !Number.isSafeInteger(tab?.id) ||
    tab.id <= 0 ||
    tab.active === false ||
    tab.pendingUrl ||
    !info.pageUrl ||
    info.pageUrl !== tab.url ||
    typeof info.selectionText !== 'string' ||
    !info.selectionText.trim()
  )
    return
  try {
    const url = new URL(info.pageUrl)
    if (url.username || url.password) return
    const source = projectHint(url.href)
    if (!new URLSearchParams(source).has('c')) return
    await chrome.tabs.sendMessage(
      tab.id,
      {
        type: 'xutu-excerpt',
        source,
        text: info.selectionText,
        title: tab.title?.trim() || 'ChatGPT 会话',
      },
      { frameId: 0 },
    )
  } catch {
    // If a tab goes away, never redirect the selection to another tab.
  }
}
chrome.contextMenus.onClicked.addListener(addSelection)

// Only Chrome can attest that this request came from an extension subframe.
// The isolated script sends the challenge back to its own closed-shadow iframe,
// never to the host window. No excerpt is sent with the handshake.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (
    message?.type !== 'xutu-join' ||
    sender.id !== chrome.runtime.id ||
    !sender.tab?.id ||
    !(sender.frameId > 0) ||
    sender.url !== chrome.runtime.getURL('index.html') ||
    typeof message.nonce !== 'string' ||
    !/^[0-9a-f-]{36}$/.test(message.nonce)
  )
    return
  chrome.tabs
    .sendMessage(sender.tab.id, { type: 'xutu-connect', nonce: message.nonce }, { frameId: 0 })
    .then(respond, () => respond(false))
  return true
})
