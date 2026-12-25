import { describe, expect, it } from 'vitest'
import type { ChatNode } from '../../types/flow'
import { desktopId, findDesktopCard, localThread, returnThread } from '../codexNavigation'

const a = '01df2382-f21a-7442-8123-142330000001'
const b = '01df2382-f21a-7442-8123-142330000002'
function card(id: string, conversationId: string): ChatNode {
  return {
    id,
    type: 'chat',
    position: { x: 10, y: 10 },
    data: {
      topic: '同名的会话',
      external: { provider: 'codex', conversationId },
    },
  }
}

describe('desktop navigation', () => {
  it('requires a canonical local UUID without paths, query strings or products', () => {
    expect(desktopId(a.toUpperCase())).toBe(a)
    for (const input of [
      null,
      4,
      'codex://threads/' + a,
      a + '?x',
      a + '/part',
      a + '\n',
      a + ' ',
      {},
      '../' + a,
      a.slice(1),
      '同名的会话',
    ]) {
      expect(desktopId(input)).toBe('')
    }
    const other = card('g', a)
    other.data.external!.provider = 'chatgpt'
    expect(localThread(other)).toBe('')
    expect(localThread()).toBe('')
    const local = card('local', a)
    local.data.projectRoot = true
    expect(localThread(local)).toBe('')
    local.data.projectRoot = false
    local.data.memory = { text: '摘录' }
    expect(localThread(local)).toBe('')
  })
  it('ignores titles, prefers the managed block and skips ambiguous copies', () => {
    const first = card('first', a),
      second = card('second', b),
      copy = card('copy', a)
    const nodes = [first, second, copy]
    expect(findDesktopCard(nodes, b.toUpperCase())).toBe(second)
    expect(findDesktopCard(nodes, a)).toBeUndefined()
    first.data.codexSync = 'live'
    expect(findDesktopCard(nodes, a)).toBe(first)
    copy.data.catalog = { name: '原会话' }
    expect(findDesktopCard(nodes, a)).toBe(copy)
    first.data.catalog = { name: '原会话' }
    expect(findDesktopCard(nodes, a)).toBeUndefined()
    second.data.catalog = { name: '已归档', missing: true }
    expect(findDesktopCard(nodes, b)).toBeUndefined()
    expect(returnThread(second, new Set([b]), true)).toBe('')
  })
  it('validates desktop return against the catalog, including paused discovery and locally confirmed new sessions', () => {
    const n = card('1', a)
    expect(returnThread(n, undefined, false)).toBe('')
    expect(returnThread(n, new Set([b]), false)).toBe('')
    expect(returnThread(n, new Set([a]), false)).toBe(a)
    expect(returnThread(undefined, new Set([a]), true)).toBe('')
    n.data.catalog = { name: '同名的会话' }
    expect(returnThread(n, undefined, false)).toBe(a)
    expect(returnThread(n, new Set([b]), false)).toBe('')
    n.data.codexSync = 'live'
    expect(returnThread(n, new Set([b]), true)).toBe(a)
  })
})
