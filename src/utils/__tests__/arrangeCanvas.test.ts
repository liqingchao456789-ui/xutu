import { describe, expect, it } from 'vitest'
import type { ChatNode, TopicEdge } from '../../types/flow'
import { applyPositions, planArrangement, colStep, rowStep, gridWire } from '../arrangeCanvas'
import { mergeCatalog } from '../catalogGraph'
import { bounds, emptyBoard, isRoot, owner } from '../projectGraph'
import { resolveContext } from '../inheritance'

const build = (...sizes: number[]) => {
  const projects = sizes.map((_, i) => ({ id: 'group' + i, name: '同名项目' }))
  const threads = projects.flatMap((project, i) =>
    Array.from({ length: sizes[i] }, (_, j) => ({
      id: project.id + '-' + j,
      title: '同名会话',
      projectId: project.id,
      projectName: project.name,
      updatedAt: j + 1,
    })),
  )
  return mergeCatalog(emptyBoard(), { grouping: 'projects', projects, threads }).data
}

function ensureSeparate(nodes: ChatNode[]) {
  for (const [i, a] of nodes.entries()) {
    expect(Number.isFinite(a.position.x) && Number.isFinite(a.position.y)).toBe(true)
    for (const b of nodes.slice(0, i)) {
      if (
        Math.abs(a.position.x - b.position.x) < 260 &&
        Math.abs(a.position.y - b.position.y) < 148
      )
        throw Error('overlap ' + a.id + ' ' + b.id)
    }
  }
}
describe('arrange canvas', () => {
  it('orders project chains and merges top to bottom, without repacking an unrelated group into the chain', () => {
    const { nodes, edges } = build(12, 5, 11, 4, 3, 7)
    const [end, right, left, beginning, first] = nodes.filter(isRoot)
    const arrows = [
      [beginning, left],
      [beginning, right],
      [right, end],
      [left, end],
      [first, beginning],
    ]
    for (const [source, target] of arrows)
      edges.push({ id: source.id + target.id, source: source.id, target: target.id })
    const result = applyPositions(nodes, planArrangement(nodes, edges))
    ensureSeparate(result)
    const box = (root: ChatNode) => bounds(result.filter((n) => owner(n) === owner(root)))
    for (const [a, b] of arrows) expect(box(a).bottom).toBeLessThan(box(b).top)
    expect(box(left).top).toBe(box(right).top)
    expect(planArrangement(result, edges).size).toBe(0)
  })
  it('keeps large catalogs compact, stable, collision-free and deterministic, including empty groups', () => {
    const { nodes, edges } = build(266, 22, 17, 13, 8, 7, 6, 2, 1, 0, 0)
    const original = structuredClone(nodes)
    const changes = planArrangement(nodes, edges)
    expect(changes.size).toBeGreaterThan(300)
    const arranged = applyPositions(nodes, changes)
    ensureSeparate(arranged)
    expect(nodes).toEqual(original)
    expect(planArrangement(arranged, edges).size).toBe(0)
    expect(applyPositions(arranged, changes, true)).toEqual(original)
    const group = arranged.filter((n) => owner(n) === owner(arranged[0]))
    expect(bounds(group).bottom - bounds(group).top).toBeLessThan(20 * rowStep)
    const topics = group
      .filter((n) => !isRoot(n))
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    expect(topics[0].data.catalog?.updatedAt).toBe(266)
    expect(topics[1].position.x - topics[0].position.x).toBe(colStep)
    expect(planArrangement(nodes, edges, 'not-in-board').size).toBe(0)
    expect(planArrangement([], []).size).toBe(0)
  })
  it('preserves left-to-right inheritance, paused and cross-project wires and memory text', () => {
    const graph = build(14, 8)
    const [a, b, c, d, m] = graph.nodes.filter((n) => !isRoot(n))
    m.data.memory = { text: '该记忆链接到两个项目' }
    graph.edges = graph.edges.filter(
      (e) => e.target !== m.id && e.target !== c.id && e.target !== d.id,
    )
    graph.conversations[a.id].messages = [
      { id: 'a', role: 'user', content: '旧的讨论', timestamp: 1 },
    ]
    const wire = (u: ChatNode, v: ChatNode, data: TopicEdge['data'] = { label: '' }) =>
      graph.edges.push({
        id: u.id + '-' + v.id,
        source: u.id,
        target: v.id,
        data,
      })
    wire(a, c)
    wire(b, c, { label: '暂停', enabled: false })
    wire(m, c)
    wire(c, d)
    wire(m, graph.nodes.at(-1)!)
    wire(graph.nodes.at(-2)!, d, { label: '保留快照', mode: 'snapshot', snapshot: '跨项目的讨论' })
    const old = structuredClone(graph)
    const after = applyPositions(graph.nodes, planArrangement(graph.nodes, graph.edges))
    ensureSeparate(after)
    const x = (n: ChatNode) => after.find((row) => row.id === n.id)!.position.x
    expect(Math.max(x(a), x(b), x(m))).toBeLessThan(x(c))
    expect(x(c)).toBeLessThan(x(d))
    expect(resolveContext({ ...graph, nodes: after }, d.id)).toEqual(resolveContext(old, d.id))
    expect(graph).toEqual(old)
  })
  it('makes space around other projects and does not move those blocks', () => {
    const { nodes, edges } = build(5, 25, 4)
    const pid = owner(nodes[0])
    const scoped = applyPositions(nodes, planArrangement(nodes, edges, pid))
    expect(scoped.filter((n) => owner(n) !== pid)).toEqual(nodes.filter((n) => owner(n) !== pid))
    ensureSeparate(scoped)
    expect(planArrangement(scoped, edges, pid).size).toBe(0)
    const large = owner(nodes.find((n) => owner(n) !== pid)!)
    const replanned = applyPositions(nodes, planArrangement(nodes, edges, large))
    ensureSeparate(replanned)
    expect(planArrangement(replanned, edges, large).size).toBe(0)
    expect(replanned.filter((n) => owner(n) !== large)).toEqual(
      nodes.filter((n) => owner(n) !== large),
    )
  })
  it('undo never overwrites a later manual move, a new title, a new node or a deletion', () => {
    const { nodes, edges } = build(10)
    const delta = planArrangement(nodes, edges)
    const output = applyPositions(nodes, delta).filter((n) => delta.has(n.id))
    const [moved, renamed, deleted] = output
    moved.position = { x: 781, y: 781 }
    renamed.data = { ...renamed.data, topic: '同步后的标题' }
    const extra = { ...deleted, id: 'new' }
    const after = applyPositions([...output.filter((n) => n !== deleted), extra], delta, true)
    expect(after[0]).toBe(moved)
    expect(after[1].data).toBe(renamed.data)
    expect(after[1].position).toEqual(delta.get(renamed.id)!.before)
    expect(after.at(-1)).toBe(extra)
    expect(after.some((n) => n.id === deleted.id)).toBe(false)
  })
  it('routes long project wires through the upper row gutter in either direction', () => {
    for (const y of [-300, 0, 101, 302]) {
      const [path, x, center] = gridWire(260, 0, 704, y)
      expect(path).toMatch(/^M260 0 .* H704$/)
      expect(path).not.toMatch(/NaN|Infinity/)
      expect(center).toBe(y - rowStep / 2)
      expect(x).toBeGreaterThan(260)
      expect(x).toBeLessThan(704)
    }
  })
})
