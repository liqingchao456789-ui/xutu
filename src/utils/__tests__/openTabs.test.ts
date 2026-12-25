import { describe, expect, it, vi } from 'vitest'
import {
  groupWebItems,
  openWebItems,
  preselected,
  queryWebTabs,
  webLink,
  webKey,
} from '../openTabs'

const a = 'g-p-' + 'a'.repeat(32)
const b = 'g-p-02334631-1234-4567-8877-112345678901'
const project = 'https://chatgpt.com/g/' + a + '-confidential/'
const second = 'https://chatgpt.com/g/' + b + '/'
const bare = 'https://chatgpt.com/c/'
const tabs = [
  { url: bare + 'unknown', title: '未归档' },
  { url: second + 'c/another', title: '展览初稿' },
  { url: project + 'project', title: 'ChatGPT - 书展' },
  { url: project + 'c/hall', title: '展览动线 — ChatGPT' },
  { url: bare + 'hall', title: '重复标签' },
  { url: project + 'c/poster', title: '海报设计' },
]
describe('web links from the Chrome tab picker', () => {
  it('validates canonical project and conversation paths and discards slugs, query and fragment', () => {
    expect(webLink(' ' + project + 'project/?token=private#fragment ')).toEqual({
      title: '项目 · aaaaaaaa',
      projectId: a,
    })
    expect(webLink(second + 'c/chat-abc_DEF?token=private#fragment', 'ChatGPT - 当前会话')).toEqual(
      {
        title: '当前会话',
        projectId: b,
        conversationId: 'chat-abc_DEF',
      },
    )
    expect(webLink('https://chatgpt.com/g/g-abc-long/c/one', '自定义助手')).toEqual({
      title: '自定义助手',
      conversationId: 'one',
    })
    expect(webLink(bare + 'two', bare + 'two?token=private')).toEqual({
      title: '会话 · two',
      conversationId: 'two',
    })
  })

  it('rejects non-ChatGPT origins, malformed paths, shared links and userinfo', () => {
    for (const invalid of [
      '',
      bare,
      bare + 'a/b',
      bare + 'secret%2fpart',
      bare + '%2E%2e/c/test',
      bare + '..\\c\\test',
      bare + 'x'.repeat(257),
      'http://chatgpt.com/c/a',
      'https://sub.chatgpt.com/c/a',
      'https://chatgpt.com:3000/c/a',
      'https://chatgpt.com@evil.example/c/a',
      'https://user@chatgpt.com/c/a',
      'https://chatgpt.com.evil.example/c/a',
      'https://chatgpt.com/share/abc',
      'https://chatgpt.com/g/g-p-bad-id/project',
      project + 'settings',
      second + 'c/abc/child',
      project + 'project/c/test',
    ])
      expect(webLink(invalid), invalid).toBeUndefined()
  })

  it('deduplicates by conversation ID and groups only explicitly linked items', () => {
    const items = openWebItems(tabs, { projectId: a })
    expect(items).toHaveLength(5)
    expect(items[0]).toEqual({ projectId: a, title: '书展' })
    expect(items[1]).toEqual({ projectId: a, conversationId: 'hall', title: '展览动线' })
    expect(items[2].conversationId).toBe('poster')
    expect(items.find((i) => i.conversationId === 'unknown')?.projectId).toBeUndefined()
    expect(groupWebItems(items, '书展')[0].items).toHaveLength(3)
    expect(groupWebItems(items, '  展览 ').map((g) => g.items.map(webKey))).toEqual([
      ['chat/hall'],
      ['chat/another'],
    ])
    expect(groupWebItems(items, '没有匹配')).toHaveLength(0)
  })

  it('preselects just a current chat or the open tabs of its explicit project', () => {
    const items = openWebItems(tabs)
    expect([...preselected(items, { projectId: a })]).toEqual([
      'project/' + a,
      'chat/hall',
      'chat/poster',
    ])
    expect([...preselected(items, { projectId: a, conversationId: 'hall' })]).toEqual(['chat/hall'])
    expect(preselected(items).size).toBe(0)
    expect(openWebItems([], { projectId: b })).toEqual([{ projectId: b, title: '项目 · 45678901' }])
    expect(openWebItems([], { conversationId: 'no/tab' })).toEqual([])
  })

  it('does not guess ownership from competing explicit references', () => {
    const items = openWebItems([
      { url: bare + 'repeated' },
      { url: project + 'c/repeated', title: '保留标题' },
      { url: second + 'c/repeated' },
      { url: project + 'c/repeated' },
    ])
    expect(items).toEqual([{ title: '保留标题', conversationId: 'repeated' }])
    expect(preselected(items, { projectId: a }).size).toBe(0)
  })

  it('requests only the ChatGPT origin and never mixes regular and incognito tabs', async () => {
    const regular = { url: bare + 'regular', incognito: false }
    const privateTab = { url: bare + 'private', incognito: true }
    const query = vi.fn(async () => [regular, privateTab])
    const browser = { tabs: { query } }
    expect(await queryWebTabs(browser)).toEqual([regular])
    expect(query).toHaveBeenCalledExactlyOnceWith({ url: 'https://chatgpt.com/*' })
    expect(await queryWebTabs({ ...browser, extension: { inIncognitoContext: true } })).toEqual([
      privateTab,
    ])
    await expect(queryWebTabs()).rejects.toThrow('粘贴链接')
  })
})
