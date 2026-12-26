import { nanoid } from 'nanoid'
import type { ChatNode, TopicEdge } from '../types/flow'
import type { WorkspaceData } from '../types/workspace'

export function isRoot(n: ChatNode | undefined): boolean {
  return n?.id === 'root' || n?.data.projectRoot === true
}
export function isMemory(n: ChatNode | undefined): boolean {
  return !!n?.data.memory
}

export type Direction = 'both' | 'up' | 'down'
// Walk each direction from the centre separately. An upstream project's
// other children and a descendant's other inputs are not part of this path.
export function neighborhood(edges: TopicEdge[], centre: string, direction: Direction = 'both') {
  const result = new Set([centre])
  function walk(reverse: boolean) {
    const links = new Map<string, string[]>()
    for (const { source, target } of edges) {
      const from = reverse ? target : source
      if (!links.has(from)) links.set(from, [])
      links.get(from)!.push(reverse ? source : target)
    }
    const queue = new Set([centre])
    for (const id of queue) {
      result.add(id)
      for (const neighbor of links.get(id) || []) queue.add(neighbor)
    }
  }
  if (direction !== 'down') walk(true)
  if (direction !== 'up') walk(false)
  return result
}

export function focusedGraph(
  nodes: ChatNode[],
  edges: TopicEdge[],
  centre: string,
  direction: Direction,
) {
  const ids = neighborhood(edges, centre, direction)
  return visibleGraph(
    nodes.filter((n) => ids.has(n.id)),
    edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    [],
  )
}

// Leave the saved excerpt intact if the original is removed. Clearing the
// IDs also prevents a later, unrelated import from becoming its source.
export function detachSource(node: ChatNode): ChatNode {
  const m = node.data.memory
  if (!m) return node
  const memory = { ...m }
  delete memory.sourceId
  delete memory.sourceMessageId
  return { ...node, data: { ...node.data, memory } }
}
export function owner(n: ChatNode | undefined): string {
  return n?.data.projectId ?? ''
}
export function projectRoot(nodes: ChatNode[], projectId: string) {
  return nodes.find((n) => isRoot(n) && owner(n) === projectId)
}
export function projectPair(source?: ChatNode, target?: ChatNode) {
  return !!(source && target && isRoot(source) && isRoot(target) && owner(source) &&
    owner(target) && owner(source) !== owner(target))
}
export function emptyBoard(): WorkspaceData {
  return { nodes: [], edges: [], conversations: {} }
}
export function bounds(nodes: ChatNode[]) {
  return {
    left: Math.min(...nodes.map((n) => n.position.x)),
    top: Math.min(...nodes.map((n) => n.position.y)),
    right: Math.max(...nodes.map((n) => n.position.x + 260)),
    bottom: Math.max(...nodes.map((n) => n.position.y + 148)),
  }
}

function reserve(ids: Set<string>, key: string) {
  let next = key
  while (!next || ids.has(next)) next = nanoid()
  ids.add(next)
  return next
}

// Use a separate map for each ID space. Two backups of one project may reuse
// every ID, including those referenced by selected-message wires.
export function appendGraph(
  current: WorkspaceData,
  incoming: WorkspaceData,
  singleId?: string,
  point?: { x: number; y: number },
) {
  const usedProjects = new Set(current.nodes.map(owner))
  const projects = new Map<string, string>()
  for (const n of incoming.nodes.filter(isRoot)) {
    const key = singleId || owner(n)
    projects.set(key, reserve(usedProjects, key))
  }
  const usedNodes = new Set(current.nodes.map((n) => n.id))
  const usedEdges = new Set(current.edges.map((e) => e.id))
  const usedMessages = new Set(
    Object.values(current.conversations).flatMap((c) => c.messages.map((m) => m.id)),
  )
  const nodes = new Map(incoming.nodes.map((n) => [n.id, reserve(usedNodes, n.id)]))
  const messages = new Map<string, string>()
  for (const c of Object.values(incoming.conversations))
    for (const m of c.messages) messages.set(m.id, reserve(usedMessages, m.id))

  // Move the entire incoming group by the same offset, preserving its layout.
  const box = bounds(incoming.nodes)
  let dx = 0,
    dy = 0
  if (current.nodes.length) {
    const existing = bounds(current.nodes)
    dx = existing.left - box.left
    dy = existing.bottom + 128 - box.top
  }
  if (point) {
    const x = point.x - (box.left + box.right) / 2,
      y = point.y - (box.top + box.bottom) / 2
    if (
      current.nodes.every(
        (n) =>
          n.position.x + 320 < box.left + x ||
          n.position.x > box.right + x + 60 ||
          n.position.y + 220 < box.top + y ||
          n.position.y > box.bottom + y + 72,
      )
    ) {
      dx = x
      dy = y
    }
  }
  const conversations = { ...current.conversations }
  const added = incoming.nodes.map((n) => {
    const id = nodes.get(n.id)!
    const projectId = projects.get(singleId || owner(n))
    if (!projectId) throw Error('会话缺少项目起点')
    const c = incoming.conversations[n.id]
    if (c || !isRoot(n))
      conversations[id] = {
        nodeId: id,
        isStreaming: false,
        messages: (c?.messages ?? []).map((m) => ({ ...m, id: messages.get(m.id)! })),
      }
    const fields = { ...n.data, projectId, projectRoot: isRoot(n) }
    const m = fields.memory
    if (m?.sourceId) {
      fields.memory = {
        ...m,
        sourceId: nodes.get(m.sourceId),
        sourceMessageId:
          nodes.has(m.sourceId) && m.sourceMessageId ? messages.get(m.sourceMessageId) : undefined,
      }
    }
    return {
      ...n,
      id,
      position: { x: n.position.x + dx, y: n.position.y + dy },
      data: fields,
    }
  })
  const links = incoming.edges.map((e) => ({
    ...e,
    id: reserve(usedEdges, e.id),
    source: nodes.get(e.source)!,
    target: nodes.get(e.target)!,
    data: e.data?.messageIds
      ? { ...e.data, messageIds: e.data.messageIds.map((id) => messages.get(id)!) }
      : e.data?.projectItems
        ? { ...e.data, projectItems: e.data.projectItems.map((id) => nodes.get(id)!).filter(Boolean) }
        : e.data,
  }))
  return {
    data: { nodes: [...current.nodes, ...added], edges: [...current.edges, ...links], conversations },
    projects,
  }
}

// Standalone project backups retain the v1 root convention and never include
// foreign sessions or live cross-project wires.
export function singleProject(data: WorkspaceData, projectId: string): WorkspaceData {
  const list = data.nodes.filter((n) => owner(n) === projectId)
  const root = list.find(isRoot)
  if (!root) throw Error('项目起点不存在')
  const ids = new Set(list.map((n) => n.id))
  const local = (id: string) => (id === root.id ? 'root' : id)
  const conversations: WorkspaceData['conversations'] = {}
  const nodes = list.map((n) => {
    const id = local(n.id),
      c = data.conversations[n.id]
    if (c) conversations[id] = { ...c, nodeId: id }
    const source = n.data.memory?.sourceId
    const fields = { ...(source && !ids.has(source) ? detachSource(n) : n).data }
    delete fields.projectId
    delete fields.projectRoot
    return { ...n, id, data: fields }
  })
  const edges = data.edges
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => ({ ...e, source: local(e.source) }))
  return { nodes, edges, conversations }
}
export function withoutProject(data: WorkspaceData, projectId: string): WorkspaceData {
  const nodes = data.nodes.filter((n) => owner(n) !== projectId)
  const keep = new Set(nodes.map((n) => n.id))
  return {
    nodes: nodes.map((n) =>
      n.data.memory?.sourceId && !keep.has(n.data.memory.sourceId) ? detachSource(n) : n,
    ),
    edges: data.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
    conversations: Object.fromEntries(Object.entries(data.conversations).filter(([id]) => keep.has(id))),
  }
}

// Collapsing is strictly a projection. External wires terminate at the visible
// project card, while editing, inheritance and persistence use real endpoints.
export function visibleGraph(nodes: ChatNode[], edges: TopicEdge[], folded: string[]) {
  const hidden = new Set(folded)
  const roots = new Map(nodes.filter(isRoot).map((n) => [owner(n), n.id]))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const visible = nodes.filter((n) => isRoot(n) || !hidden.has(owner(n)))
  const links: TopicEdge[] = []
  for (const e of edges) {
    const a = owner(byId.get(e.source)),
      b = owner(byId.get(e.target))
    if (a === b) {
      if (!hidden.has(a)) links.push(e)
      continue
    }
    const source = hidden.has(a) ? roots.get(a)! : e.source
    const target = hidden.has(b) ? roots.get(b)! : e.target
    const proxy = source !== e.source || target !== e.target
    links.push({
      ...e,
      source,
      target,
      targetHandle: target !== e.target ? 'folded' : e.targetHandle,
      data: { label: '', ...e.data, cross: true, proxy },
    })
  }
  // One label per coincident set. Preserve every original edge ID for
  // path highlighting even if both ends have been folded.
  const bundles = new Map<string, TopicEdge[]>()
  for (const link of links) {
    if (!link.data?.cross) continue
    const key = JSON.stringify([link.source, link.target].sort())
    if (!bundles.has(key)) bundles.set(key, [])
    bundles.get(key)!.push(link)
  }
  for (const bundle of bundles.values())
    if (bundle.length > 1) {
      bundle.forEach((link, index) => {
        link.data!.bundled = index ? -1 : bundle.length
      })
    }
  return { nodes: visible, edges: links }
}
