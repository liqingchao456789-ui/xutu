import { closeInline, connectInline, inline } from './inline'
import { create } from 'zustand'
import { App as McpApp } from '@modelcontextprotocol/ext-apps'
import type { ChatNodeData } from './types/flow'
import { atOriginalChat, matchingChatTab, originalChatUrl, type ChatTab } from './utils/chatTarget'

export const widget = import.meta.env.MODE === 'widget'
export const extension = import.meta.env.MODE === 'extension'
export const plugin = widget || extension
export const codexView =
  !plugin &&
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).get('codex') === '1'
export const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
type Identity = Omit<NonNullable<ChatNodeData['external']>, 'importedCount'>
type BrowserApi = {
  runtime: {
    id: string
    onMessage: {
      addListener: (
        handler: (
          message: { type: string; source?: string },
          sender: { id?: string; tab?: unknown },
        ) => void,
      ) => void
    }
  }
  extension?: { inIncognitoContext?: boolean }
  tabs: {
    query(filter: { url: string; currentWindow?: true; active?: true }): Promise<ChatTab[]>
    create(options: { url: string }): Promise<unknown>
    update(id: number, change: { active: true }): Promise<{ windowId: number }>
  }
  windows: { update(id: number, change: { focused: true }): Promise<unknown> }
}
function chromeApi() {
  return (globalThis as typeof globalThis & { chrome?: BrowserApi }).chrome
}
function sourceParams(hash: string) {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const id = (key: string) => {
    const value = params.get(key)
    return value && /^[a-zA-Z0-9_-]{1,256}$/.test(value) ? value : undefined
  }
  const projectId = id('p'),
    conversationId = id('c')
  const source: Identity | undefined =
    projectId || conversationId ? { provider: 'chatgpt', projectId, conversationId } : undefined
  const tab = Number(params.get('tab'))
  return { source, tab: Number.isSafeInteger(tab) && tab > 0 ? tab : 0 }
}

type Host = {
  canAttach: boolean
  canFullscreen: boolean
  fullscreen: boolean
  attached: boolean
  tab: number
  source?: Identity
}
export const useHost = create<Host>(() => ({
  ...sourceParams(extension ? location.hash : ''),
  canAttach: false,
  canFullscreen: false,
  fullscreen: false,
  attached: false,
}))
export const currentProject = () => useHost.getState().source
let app: McpApp | undefined
export function initializeHost() {
  if (inline) return connectInline((hint) => useHost.setState(sourceParams(hint)))
  if (extension) {
    chromeApi()?.runtime?.onMessage?.addListener((message, sender) => {
      if (sender.id !== chromeApi()?.runtime.id || sender.tab || message.type !== 'xutu-open')
        return
      const url = new URL(location.href)
      url.hash = message.source || ''
      history.replaceState(history.state, '', url)
      useHost.setState(sourceParams(url.hash))
    })
  }
  if (!widget || window.parent === window) return
  const host = new McpApp(
    { name: 'xutu', version: '1.15.0' },
    { availableDisplayModes: ['fullscreen', 'inline'] },
    { autoResize: false },
  )
  app = host
  function refresh() {
    const ctx = host.getHostContext()
    const insets = ctx?.safeAreaInsets
    for (const side of ['top', 'right', 'bottom', 'left'] as const)
      document.documentElement.style.setProperty('--safe-' + side, (insets?.[side] || 0) + 'px')
    useHost.setState({
      canAttach: !!host.getHostCapabilities()?.updateModelContext?.text,
      canFullscreen: !!ctx?.availableDisplayModes?.includes('fullscreen'),
      fullscreen: ctx?.displayMode === 'fullscreen',
    })
  }
  host.onhostcontextchanged = refresh
  host.ontoolresult = () => {}
  host.onteardown = async () => ({})
  host
    .connect()
    .then(() => {
      refresh()
      const c = host.getHostContext()
      const dims = c?.containerDimensions
      if (c?.displayMode === 'inline' && !(dims && 'height' in dims)) {
        return host.sendSizeChanged({ height: Math.min(620, dims?.maxHeight || 620) })
      }
    })
    .catch(() => {
      useHost.setState({ canAttach: false, canFullscreen: false })
    })
}
export async function attachContext(text: string): Promise<void> {
  if (!app || !useHost.getState().canAttach) throw Error('当前窗口不支持附加上下文。')
  // This is the only code path that hands conversation text to the model.
  await app.updateModelContext(
    { content: text ? [{ type: 'text', text }] : [] },
    { timeout: 12000 },
  )
  useHost.setState({ attached: !!text })
}
export async function toggleFullscreen() {
  if (!app) return
  const mode = useHost.getState().fullscreen ? 'inline' : 'fullscreen'
  const r = await app.requestDisplayMode({ mode })
  useHost.setState({ fullscreen: r.mode === 'fullscreen' })
}
export async function returnToChat() {
  if (inline) return closeInline()
  const api = chromeApi()
  if (!api || !useHost.getState().tab) throw Error()
  const tab = await api.tabs.update(useHost.getState().tab, { active: true })
  await api.windows.update(tab.windowId, { focused: true })
}
export async function saveHostFile(name: string, text: string, mimeType: string) {
  if (!app?.getHostCapabilities()?.downloadFile) return false
  const r = await app.downloadFile({
    contents: [
      {
        type: 'resource',
        resource: { uri: 'file:///' + encodeURIComponent(name), mimeType, text },
      },
    ],
  })
  if (r.isError) throw new Error('宿主未保存文件。')
  return true
}
// Only an explicit "打开原会话" action may focus another tab. This path never
// transfers text or tries to locate an input in a different page.
async function focusOriginal(api: BrowserApi, id: string, url: string) {
  const filter = { url: 'https://chatgpt.com/*' }
  const incognito = !!api.extension?.inIncognitoContext
  if (inline && atOriginalChat(id, currentProject())) {
    const active = await api.tabs.query({ ...filter, currentWindow: true, active: true })
    if (matchingChatTab(active, id, incognito)) return closeInline()
  }
  const match = matchingChatTab(await api.tabs.query(filter), id, incognito)
  if (match) {
    try {
      const tab = await api.tabs.update(match, { active: true })
      await api.windows.update(tab.windowId, { focused: true })
      return
    } catch {
      // The tab may have closed since the query. Open the canonical URL.
    }
  }
  await api.tabs.create({ url })
}

export function originalChat(conversationId?: string) {
  const url = originalChatUrl(conversationId)
  if (!url || !conversationId) return
  if (widget) {
    if (!app?.getHostCapabilities()?.openLinks) return Promise.reject()
    return app.openLink({ url }).then((r) => {
      if (r.isError) throw Error()
    })
  }
  const api = extension && chromeApi()
  if (api && typeof api.tabs?.query === 'function') return focusOriginal(api, conversationId, url)
  window.open(url, '_blank', 'noopener,noreferrer')
}
