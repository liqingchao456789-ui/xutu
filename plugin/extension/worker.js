import { projectHint } from './source.js'
async function openCanvas(tab) {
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
