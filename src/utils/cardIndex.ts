import type { ChatNode, TopicEdge } from '../types/flow'
import { isTransmitting } from './inheritance'
import { isMemory, isRoot, owner } from './projectGraph'

type Summary = {
  inputs: number
  outgoing: number
  idx: number
  count: number
  noteCount: number
}
const empty: Summary = { inputs: 0, outgoing: 0, idx: 0, count: 0, noteCount: 0 }

// Each drag produces a new node array. Index the graph once, not once per
// rendered card. Reuse equal rows so a position update doesn't redraw text.
export function cardIndex() {
  let nodes: ChatNode[] | undefined
  let edges: TopicEdge[] | undefined
  let rows = new Map<string, Summary>()
  return (state: { nodes: ChatNode[]; edges: TopicEdge[] }, id: string) => {
    if (nodes !== state.nodes || edges !== state.edges) {
      nodes = state.nodes
      edges = state.edges
      const next = new Map<string, Summary>()
      const byId = new Map(nodes.map((node) => [node.id, node]))
      const totals = new Map<string, Summary>()
      for (const node of nodes) {
        const project = owner(node)
        let total = totals.get(project)
        if (!total) {
          total = { ...empty }
          totals.set(project, total)
        }
        if (isRoot(node)) next.set(node.id, total)
        else if (isMemory(node)) {
          total.noteCount++
          next.set(node.id, { ...empty })
        } else {
          total.count++
          next.set(node.id, { ...empty, idx: total.count })
        }
      }
      for (const edge of edges) {
        const source = byId.get(edge.source)
        const target = byId.get(edge.target)
        if (source && isMemory(source)) next.get(source.id)!.outgoing++
        if (target && isTransmitting(edge, target, source)) next.get(target.id)!.inputs++
      }
      for (const [key, row] of next) {
        const last = rows.get(key)
        if (
          last &&
          row.inputs === last.inputs &&
          row.outgoing === last.outgoing &&
          row.idx === last.idx &&
          row.count === last.count &&
          row.noteCount === last.noteCount
        )
          next.set(key, last)
      }
      rows = next
    }
    return rows.get(id) ?? empty
  }
}
