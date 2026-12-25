import { describe, expect, it } from 'vitest'
import type { TopicEdge } from '../../types/flow'
import {
  appendGraph,
  emptyBoard,
  focusedGraph,
  neighborhood,
  singleProject,
  withoutProject,
} from '../projectGraph'
import { encodeCanvas, decodeCanvas } from '../backup'
import { example, emptyProject } from '../../project'
import { useFlowStore } from '../../stores/flowStore'

const path = (source: string, target: string): TopicEdge => ({
  id: source + '-' + target,
  source,
  target,
})
const edges: TopicEdge[] = [
  path('a', 'b'),
  path('b', 'c'),
  path('c', 'd'),
  path('d', 'e'),
  path('b', 'other'),
  path('unrelated', 'd'),
  { ...path('note', 'c'), data: { label: '', enabled: false } },
  { ...path('a', 'reference'), data: { label: '', mode: 'reference' } },
]
describe('View-only focus', () => {
  it('keeps ancestors and descendants without switching directions at forks', () => {
    expect(neighborhood(edges, 'c')).toEqual(new Set(['a', 'b', 'c', 'd', 'e', 'note']))
    expect(neighborhood(edges, 'c', 'up')).toEqual(new Set(['a', 'b', 'c', 'note']))
    expect(neighborhood(edges, 'c', 'down')).toEqual(new Set(['c', 'd', 'e']))
    expect(neighborhood(edges, 'reference')).toEqual(new Set(['a', 'reference']))
    expect(neighborhood(edges, 'solo')).toEqual(new Set(['solo']))
  })
  it('handles long paths and cycles defensively', () => {
    const list = Array.from({ length: 12000 }, (_, i) => path(String(i), String(i + 1)))
    expect(neighborhood([...list, path('12000', '6000')], '6000').size).toBe(12001)
  })
  it('shows real endpoints without adding a memory’s original session as a source', () => {
    const graph = fixture()
    const saved = structuredClone(graph)
    const local = focusedGraph(graph.nodes, graph.edges, 'taste', 'up')
    expect(local.nodes.map((n) => n.id).sort()).toEqual(['memo', 'root', 'taste'])
    expect(local.edges.find((e) => e.source === 'memo')?.data?.cross).toBe(true)
    expect(graph).toEqual(saved)
  })
})

function fixture() {
  const { data } = appendGraph(emptyBoard(), example(), 'first')
  const board = appendGraph(data, emptyProject('乙'), 'second').data
  board.nodes.push({
    id: 'memo',
    type: 'chat',
    position: { x: 135, y: 100 },
    data: {
      projectId: 'second',
      topic: '摘录 01',
      memory: {
        text: '只摘选这句话',
        sourceId: 'walk',
        sourceMessageId: board.conversations.walk.messages[1].id,
        sourceTitle: '上下文继承规则',
      },
    },
  })
  board.edges.push(path('memo', 'taste'))
  return board
}
describe('Independent memory provenance', () => {
  it('isolates original and duplicate message links on whole-canvas reimport', () => {
    const board = fixture()
    const saved = decodeCanvas(encodeCanvas(board, []))
    const { data } = appendGraph(board, saved.data)
    const copy = data.nodes.find((n) => n.data.memory && n.id !== 'memo')!.data.memory!
    expect(copy.sourceId).not.toBe('walk')
    expect(copy.sourceMessageId).not.toBe(board.conversations.walk.messages[1].id)
    expect(data.conversations[copy.sourceId!].messages[1].id).toBe(copy.sourceMessageId)
  })
  it('detaches a missing source on single export or deletion, keeping its saved text', () => {
    const board = fixture()
    for (const b of [singleProject(board, 'second'), withoutProject(board, 'first')]) {
      expect(b.nodes.find((n) => n.id === 'memo')!.data.memory).toEqual({
        text: '只摘选这句话',
        sourceTitle: '上下文继承规则',
      })
    }
    expect(board.nodes.find((n) => n.id === 'memo')!.data.memory!.sourceId).toBe('walk')
  })
  it('keeps memory and its outgoing edge when deleting the original chat', () => {
    const { nodes, edges } = fixture()
    const before = useFlowStore.getState()
    try {
      useFlowStore.setState({ nodes, edges })
      useFlowStore.getState().removeNode('walk')
      const f = useFlowStore.getState()
      expect(f.nodes.find((n) => n.id === 'memo')?.data.memory).toEqual({
        text: '只摘选这句话',
        sourceTitle: '上下文继承规则',
      })
      expect(f.edges.some((e) => e.source === 'memo' && e.target === 'taste')).toBe(true)
    } finally {
      useFlowStore.setState(before)
    }
  })
})
