import type { ChatNodeData } from '../types/flow'
import { webLink } from './openTabs'

type Identity = ChatNodeData['external']
export type ChatTab = {
  id?: number
  url?: string
  pendingUrl?: string
  incognito?: boolean
}

export function originalChatUrl(id?: string) {
  return id && /^[a-zA-Z0-9_-]{1,256}$/.test(id) ? 'https://chatgpt.com/c/' + id : undefined
}

// A project, title, current tab or partial ID cannot establish a match.
export function atOriginalChat(id: string, source: Identity) {
  return !!originalChatUrl(id) && source?.provider === 'chatgpt' && source.conversationId === id
}

export function matchingChatTab(tabs: ChatTab[], id: string, incognito: boolean) {
  if (!originalChatUrl(id)) return
  return tabs.find(
    (tab) =>
      tab.id != null &&
      tab.id > 0 &&
      !tab.pendingUrl &&
      !!tab.incognito === incognito &&
      tab.url &&
      webLink(tab.url)?.conversationId === id,
  )?.id
}
