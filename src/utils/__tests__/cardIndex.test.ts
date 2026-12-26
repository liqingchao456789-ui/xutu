import { expect, test } from 'vitest'
import type { ChatNode, ChatNodeData, TopicEdge } from '../../types/flow'
import { cardIndex } from '../cardIndex'

const item = (id: string, projectId: string, props: Partial<ChatNodeData> = {}): ChatNode => ({
  id,
  type: 'chat',
  position: { x: 0, y: 0 },
  data: { topic: '同名', projectId, ...props },
})
const link = (
  source: string,
  target: string,
  props: Partial<TopicEdge['data']> = {},
): TopicEdge => ({
  id: source + '-' + target,
  source,
  target,
  data: { label: '', ...props },
})
const a = item('a', 'A', { projectRoot: true }),
  b = item('b', 'B', { projectRoot: true })
const first = item('first', 'A'),
  next = item('next', 'A'),
  other = item('other', 'B')
const memo = item('note', 'A', { memory: { text: '笔记' } })

test('project counts and conversation numbers do not depend on root order or duplicated titles', () => {
  const get = cardIndex()
  const state = { nodes: [first, b, memo, other, a, next], edges: [] }
  expect(get(state, a.id)).toMatchObject({ count: 2, noteCount: 1 })
  expect(get(state, b.id)).toMatchObject({ count: 1, noteCount: 0 })
  expect([first, next, other, memo].map((n) => get(state, n.id).idx)).toEqual([1, 2, 1, 0])
  const reordered = { ...state, nodes: [next, first, a, b, other] }
  expect(get(reordered, first.id).idx).toBe(2)
  expect(get(reordered, a.id).noteCount).toBe(0)
  expect(get(reordered, memo.id).idx).toBe(0)
})

test('incoming counts respect context permissions while memory cards count all connections', () => {
  const get = cardIndex()
  const state = {
    nodes: [a, b, first, next, other, memo],
    edges: [
      link('a', 'b'),
      link('first', 'b'),
      link('note', 'other', { mode: 'reference' }),
      link('note', 'next', { enabled: false }),
      link('note', 'first'),
      link('first', 'other', { mode: 'snapshot' }),
      link('next', 'other'),
    ],
  }
  expect(get(state, 'b').inputs).toBe(1)
  expect(get(state, 'note').outgoing).toBe(3)
  expect(get(state, 'first').inputs).toBe(1)
  expect(get(state, 'next').inputs).toBe(0)
  expect(get(state, 'other').inputs).toBe(2)
  const paused = {
    ...state,
    nodes: [a, b, first, next, item('other', 'B', { localOnly: true }), memo],
  }
  expect(get(paused, 'other').inputs).toBe(0)
  expect(get(state, 'other').inputs).toBe(2)
})

test('a drag leaves identical rows intact and changing edges invalidates only affected rows', () => {
  const get = cardIndex()
  const state = { nodes: [a, first, next, memo], edges: [link('note', 'first')] }
  const old = state.nodes.map((n) => get(state, n.id))
  const moved = { ...state, nodes: state.nodes.map((n) => ({ ...n, position: { x: 45, y: 25 } })) }
  moved.nodes.forEach((n, i) => expect(get(moved, n.id)).toBe(old[i]))
  const changed = { ...moved, edges: [link('note', 'next')] }
  expect(get(changed, 'a')).toBe(old[0])
  expect(get(changed, 'first').inputs).toBe(0)
  expect(get(changed, 'next').inputs).toBe(1)
  expect(get(changed, 'note')).toBe(old[3])
  expect(old[1].inputs).toBe(1)
})
