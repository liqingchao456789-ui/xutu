// Decode only stable-looking path IDs. Never pass a slug, query, title or page text to the app.
export function projectHint(input, tabId) {
  const hint = new URLSearchParams()
  if (!input) return ''
  const url = new URL(input)
  if (url.origin !== 'https://chatgpt.com') return ''
  const path = url.pathname
  const project = path.match(
    /^\/g\/(g-p-(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{32}))(?=-|\/)/i,
  )
  const chat = path.match(/^\/(?:g\/[^/]+\/)?c\/([a-zA-Z0-9_-]{1,256})\/?$/)
  if (project) hint.set('p', project[1])
  if (chat) hint.set('c', chat[1])
  if (Number.isSafeInteger(tabId) && tabId > 0) hint.set('tab', String(tabId))
  return hint.toString()
}
