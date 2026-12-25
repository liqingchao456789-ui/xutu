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

// Only Chrome can attest that this request came from an extension subframe.
// The isolated script sends the challenge back to its own closed-shadow iframe,
// never to the host window. The worker handles no conversation text.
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
