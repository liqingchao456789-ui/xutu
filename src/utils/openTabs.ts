/** The canvas receives identities, not tab handles, URLs, browser history or page data. */
export type WebItem = {
  title: string
  projectId?: string
  conversationId?: string
  text?: string
}

type Identity = Pick<WebItem, 'projectId' | 'conversationId'>
type BrowserTab = { url?: string; title?: string; incognito?: boolean }
type Browser = {
  tabs?: { query(query: { url: string }): Promise<BrowserTab[]> }
  extension?: { inIncognitoContext?: boolean }
}

const projectPattern = /^g-p-(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|[a-f0-9]{32})$/i
const conversationPattern = /^[a-zA-Z0-9_-]{1,256}$/
const groupPath = /^\/g\/([^/]+)(?:\/(?:project|c\/([a-zA-Z0-9_-]{1,256})))?\/?$/
const chatPath = /^\/c\/([a-zA-Z0-9_-]{1,256})\/?$/

function identity(source?: Identity): Identity | undefined {
  if (!source) return
  const { projectId, conversationId } = source
  if (projectId && !projectPattern.test(projectId)) return
  if (conversationId && !conversationPattern.test(conversationId)) return
  if (!projectId && !conversationId) return
  return { ...(projectId && { projectId }), ...(conversationId && { conversationId }) }
}

export function webKey(item: Identity) {
  return item.conversationId ? 'chat/' + item.conversationId : 'project/' + item.projectId
}

function tabTitle(title?: string) {
  // Unloaded tabs can have their full URL, including query parameters, as a title.
  if (!title || /https?:\/\/|chatgpt\.com\//i.test(title)) return ''
  const trimmed = title
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .replace(/^ChatGPT\s*[-–—|·]\s*/i, '')
    .replace(/\s*[-–—|·]\s*ChatGPT$/i, '')
    .trim()
  return /^ChatGPT$/i.test(trimmed) ? '' : Array.from(trimmed).slice(0, 150).join('')
}

export function webTitle(item: Identity) {
  return item.conversationId
    ? '会话 · ' + item.conversationId.slice(-8)
    : '项目 · ' + item.projectId?.slice(-8)
}

export function webLink(input: string, title?: string): WebItem | undefined {
  const raw = input.trim()
  if (!/^https:\/\/chatgpt\.com\//i.test(raw) || /[\r\n\t]/.test(raw)) return
  const path = raw.split(/[?#]/, 1)[0]
  if (/\\|\/\.{1,2}\/|%2e|%2f|%5c/i.test(path)) return
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (url.origin !== 'https://chatgpt.com' || url.username || url.password) return
  const route = groupPath.exec(url.pathname)
  const conversationId = route ? route[2] : chatPath.exec(url.pathname)?.[1]
  const token = route?.[1].match(
    /^(g-p-(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|[a-f0-9]{32}))(?=-|$)/i,
  )?.[1]
  // A custom GPT conversation has its own id, but its GPT is not a project.
  if (route && !token && (!conversationId || !/^g-(?!p-)[a-zA-Z0-9_-]+$/i.test(route[1]))) return
  const ref = identity({ projectId: token, conversationId })
  if (!ref) return
  return { ...ref, title: tabTitle(title) || webTitle(ref) }
}

export function openWebItems(tabs: BrowserTab[], current?: Identity): WebItem[] {
  const items = new Map<string, WebItem>()
  const conflicts = new Set<string>()
  const active = identity(current)
  const add = (item: WebItem) => {
    const key = webKey(item)
    const prior = items.get(key)
    if (!prior) items.set(key, item)
    else {
      if (prior.title === webTitle(prior)) prior.title = item.title
      if (prior.projectId && item.projectId && prior.projectId !== item.projectId) {
        conflicts.add(key)
        delete prior.projectId
      } else if (item.projectId && !conflicts.has(key)) prior.projectId = item.projectId
    }
  }
  for (const tab of tabs) {
    const item = tab.url && webLink(tab.url, tab.title)
    if (item) add(item)
  }
  if (active) add({ ...active, title: webTitle(active) })
  const rank = (item: WebItem) =>
    active && webKey(item) === webKey(active)
      ? 0
      : active?.projectId && active.projectId === item.projectId
        ? 1
        : 2
  return Array.from(items.values()).sort((a, b) => rank(a) - rank(b))
}

export function preselected(items: WebItem[], source?: Identity) {
  const active = identity(source)
  return new Set(
    items
      .filter(
        (item) =>
          active &&
          (active.conversationId
            ? active.conversationId === item.conversationId
            : active.projectId === item.projectId),
      )
      .map(webKey),
  )
}

export function groupWebItems(items: WebItem[], query: string) {
  const term = query.trim().toLocaleLowerCase()
  const groups = new Map<string, WebItem[]>()
  for (const item of items) {
    const id = item.projectId || ''
    const group = groups.get(id)
    if (group) group.push(item)
    else groups.set(id, [item])
  }
  return Array.from(groups, ([id, group]) => {
    const project = group.find((item) => !item.conversationId)
    const title = project?.title || (id ? webTitle({ projectId: id }) : '未标明项目的会话')
    const filtered =
      term && !project?.title.toLocaleLowerCase().includes(term)
        ? group.filter((item) => item.title.toLocaleLowerCase().includes(term))
        : group
    return { id, title, items: filtered }
  }).filter((group) => group.items.length)
}

// Called only while the user is choosing tabs. Avoid querying unrelated sites
// and never cross the regular/private browsing boundary.
export async function queryWebTabs(browser?: Browser) {
  if (!browser?.tabs?.query) throw Error('请在 Chrome 扩展里选择标签页，或直接粘贴链接。')
  const list = await browser.tabs.query({ url: 'https://chatgpt.com/*' })
  return list.filter((tab) => !!tab.incognito === !!browser.extension?.inIncognitoContext)
}
