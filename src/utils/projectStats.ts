import type { ChatNode, TopicEdge } from '../types/flow'
import { isMemory, isRoot, owner } from './projectGraph'

export type ProjectStats = {
  conversations: number
  memories: number
  connections: number
  linked: number
}

// Use the full saved graph. The visible map can omit entire groups or bundle
// several edges together when their projects are folded.
export function projectStats(nodes: ChatNode[], edges: TopicEdge[]) {
  const totals = new Map<string, ProjectStats>()
  const owners = new Map<string, string>()
  for (const n of nodes) {
    const id = owner(n)
    if (!id) continue
    owners.set(n.id, id)
    let stats = totals.get(id)
    if (!stats) {
      stats = { conversations: 0, memories: 0, connections: 0, linked: 0 }
      totals.set(id, stats)
    }
    if (isRoot(n)) continue
    if (isMemory(n)) stats.memories++
    else {
      stats.conversations++
      if (
        n.data.external?.provider === 'codex' &&
        n.data.external.conversationId &&
        n.data.codexSync === 'live' &&
        !n.data.catalog?.missing
      )
        stats.linked++
    }
  }
  for (const wire of edges) {
    const from = owners.get(wire.source),
      to = owners.get(wire.target)
    if (from && to && from !== to) {
      totals.get(from)!.connections++
      totals.get(to)!.connections++
    }
  }
  return totals
}
