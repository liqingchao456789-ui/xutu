import { describe, expect, it } from 'vitest'
import { atOriginalChat, matchingChatTab, originalChatUrl } from '../chatTarget'

const root = 'https://chatgpt.com'
const project = 'g-p-' + 'a'.repeat(32)
const id = 'F_9-a'

describe('ChatGPT destination', () => {
  it('accepts only an exact ChatGPT conversation, with or without the project route', () => {
    const source = { provider: 'chatgpt', projectId: project } as const
    expect(atOriginalChat(id, undefined)).toBe(false)
    expect(atOriginalChat(id, source)).toBe(false)
    expect(atOriginalChat(id, { ...source, conversationId: id.toLowerCase() })).toBe(false)
    expect(atOriginalChat(id, { provider: 'codex', conversationId: id })).toBe(false)
    expect(atOriginalChat(id, { ...source, conversationId: id })).toBe(true)
    expect(atOriginalChat(id, { provider: 'chatgpt', conversationId: id })).toBe(true)
  })

  it('refuses malformed bindings before constructing a link or matching a page', () => {
    expect(originalChatUrl(id)).toBe(root + '/c/' + id)
    for (const invalid of ['', 'foo?x=1', '../bar', 'a'.repeat(257), id + '#draft', id + '%2F']) {
      expect(originalChatUrl(invalid)).toBeUndefined()
      expect(atOriginalChat(invalid, { provider: 'chatgpt', conversationId: invalid })).toBe(false)
    }
  })

  it('skips similar IDs, pending navigations, other origins and the other browsing mode', () => {
    const url = root + '/c/' + id
    const tabs = [
      { id: 1, url: url + '-extra' },
      { id: 2, url: root + '/g/' + project + '/project?c=' + id },
      { id: 3, url: 'https://example.invalid/c/' + id },
      { id: 4, url, pendingUrl: root + '/' },
      { id: 5, url, incognito: true },
    ]
    expect(matchingChatTab(tabs, id, false)).toBeUndefined()
    expect(matchingChatTab(tabs, id, true)).toBe(5)
    const original = { id: 6, url: root + '/g/' + project + '-slug/c/' + id + '?source=x#ref' }
    expect(matchingChatTab([...tabs, original], id, false)).toBe(6)
  })
})
