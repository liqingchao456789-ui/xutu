import { describe, expect, it } from 'vitest'
import type { ChatNode, TopicEdge } from '../../types/flow'
import { projectStats } from '../projectStats'

const block = (id: string, projectId: string, data: Partial<ChatNode['data']> = {}): ChatNode => ({
  id,
  type: 'chat',
  position: { x: 0, y: 0 },
  data: { projectId, topic: '同名项目', ...data },
})
const wire = (
  source: string,
  target: string,
  extra: Partial<TopicEdge['data']> = {},
): TopicEdge => ({
  id: source + '-' + target,
  source,
  target,
  data: { label: '', ...extra },
})
const codex = {
  codexSync: 'live',
  external: { provider: 'codex', conversationId: 'native' },
} as const

describe('current project overview', () => {
  it('counts by stored project ID, including empty groups and unsynced cards', () => {
    const result = projectStats(
      [
        block('root', 'a'),
        block('root2', 'b', { projectRoot: true }),
        block('empty', 'c', { projectRoot: true }),
        block('a1', 'a', codex),
        block('a2', 'a', { ...codex, codexSync: 'off' }),
        block('a3', 'a', { ...codex, catalog: { name: 'moved', missing: true } }),
        block('a4', 'a', { ...codex, memory: { text: '摘录' } }),
        block('a5', 'a', { codexSync: 'start' }),
        block('b1', 'b', { external: { provider: 'chatgpt', conversationId: 'c1' } }),
      ],
      [],
    )
    expect(result.get('a')).toEqual({ conversations: 4, memories: 1, connections: 0, linked: 1 })
    expect(result.get('b')).toEqual({ conversations: 1, memories: 0, connections: 0, linked: 0 })
    expect(result.get('c')).toEqual({ conversations: 0, memories: 0, connections: 0, linked: 0 })
  })
  it('counts cross-project connections in either direction, with pauses and references, not local or dangling edges', () => {
    const nodes = [
      block('a0', 'a', { projectRoot: true }),
      block('a1', 'a'),
      block('a2', 'a'),
      block('b0', 'b', { projectRoot: true }),
      block('b1', 'b'),
      block('c1', 'c'),
    ]
    const edges = [
      wire('a0', 'a1'),
      wire('b0', 'b1'),
      wire('a1', 'b1', { enabled: false }),
      wire('a1', 'c1', { mode: 'reference' }),
      wire('b1', 'a2'),
      wire('b1', 'missing'),
    ]
    const result = projectStats(nodes, edges)
    expect([...result.values()].map((r) => r.connections)).toEqual([3, 2, 1])
    expect(projectStats(nodes, edges.slice(0, 2)).get('a')?.connections).toBe(0)
    expect(projectStats([], edges).size).toBe(0)
  })
})
