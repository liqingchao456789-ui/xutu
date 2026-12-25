import { nanoid } from 'nanoid'
import type { ChatNode, TopicEdge } from '../types/flow'
import type { WorkspaceData } from '../types/workspace'
import type { AgentThread } from '../sourceBoard'
import { isRoot, owner } from './projectGraph'

export type Catalog = {
  grouping: 'projects' | 'recent'
  projects: { id: string; name: string }[]
  threads: (AgentThread & { legacyProjectId?: string })[]
}

const valid = (v: string) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(v)
export function projectRef(n: ChatNode) {
  return n.data.external?.provider === 'codex' ? n.data.external.projectId : undefined
}
export function sessionRef(n: ChatNode) {
  return n.data.external?.provider === 'codex' ? n.data.external.conversationId : undefined
}
export const ignoreKey = (kind: 'project' | 'thread', id: string) => kind + '/' + id

// Metadata only. Never overwrite a local title, position, history or edited wire.
// This is an additive reconciliation; missing native items keep their local copy.
export function mergeCatalog(input: WorkspaceData, list: Catalog, hidden: Set<string> = new Set()) {
  const invalid = () => {
    throw Error('Codex 的项目列表格式有变，本次未更新。')
  }
  const projects = new Map(list.projects.map((p) => [p.id, p]))
  if (
    projects.size !== list.projects.length ||
    list.projects.some((p) => !valid(p.id) || !p.name?.trim())
  )
    invalid()
  const threads = new Map(list.threads.map((t) => [t.id, t]))
  if (
    threads.size !== list.threads.length ||
    list.threads.some((t) => !valid(t.id) || !projects.has(t.projectId) || !t.title?.trim())
  )
    invalid()
  const initial = input.nodes.length === 1 && !!input.nodes[0].data.catalog?.placeholder
  const available = list.projects.filter((p) => !hidden.has(ignoreKey('project', p.id)))
  const empty = initial && available.length > 0
  const nodes = empty ? [] : input.nodes.slice()
  const edges = empty ? [] : input.edges.slice()
  const conversations = empty ? {} : { ...input.conversations }
  const byProject = new Map<string, ChatNode>()
  const byThread = new Map<string, ChatNode>()
  let changed = !!empty
  let newThreads = 0
  let newProjects = 0
  const added: string[] = []
  const groups = new Map<string, Catalog['threads']>()
  for (const t of list.threads) {
    if (!groups.has(t.projectId)) groups.set(t.projectId, [])
    groups.get(t.projectId)!.push(t)
  }
  for (const [i, n] of nodes.entries()) {
    const root = isRoot(n)
    const ref = root ? projectRef(n) : sessionRef(n)
    if (!ref) continue
    const catalog = n.data.catalog
    let current = n
    if (catalog && !catalog.placeholder) {
      const project = root ? projects.get(ref) : undefined
      const thread = root ? undefined : threads.get(ref)
      const name = project?.name || thread?.title || catalog.name
      const missing = !project && !thread
      const updatedAt = thread?.updatedAt
      if (
        name !== catalog.name ||
        !!catalog.missing !== missing ||
        catalog.updatedAt !== updatedAt
      ) {
        current = nodes[i] = {
          ...n,
          data: {
            ...n.data,
            topic: n.data.topic === catalog.name ? name : n.data.topic,
            catalog: { ...catalog, name, missing, updatedAt },
          },
        }
        changed = true
      }
    }
    const map = root ? byProject : byThread
    if (!map.has(ref)) map.set(ref, current)
  }
  const used = (x: number, y: number) =>
    nodes.some((n) => Math.abs(n.position.x - x) < 295 && Math.abs(n.position.y - y) < 178)
  function push(n: ChatNode) {
    nodes.push(n)
    conversations[n.id] = { nodeId: n.id, messages: [], isStreaming: false }
    changed = true
  }
  for (const rows of groups.values()) rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const order = available
    .slice()
    .sort(
      (a, b) => (groups.get(b.id)?.[0]?.updatedAt || 0) - (groups.get(a.id)?.[0]?.updatedAt || 0),
    )
  const cols = available.length > 4 ? 3 : Math.min(2, Math.max(1, available.length))
  const levels = Array<number>(cols).fill(
    nodes.length ? Math.max(...nodes.map((n) => n.position.y)) + 276 : 0,
  )
  const fold: string[] = []
  const crowded = threads.size + projects.size > 20
  let first = ''
  for (const [rank, p] of order.entries()) {
    const rows = groups.get(p.id) ?? []
    let root = byProject.get(p.id)
    const existing = !!root
    if (!root) {
      const lane = levels.indexOf(Math.min(...levels))
      const position = {
        x: lane * 768,
        y: levels[lane] + Math.min(3, Math.max(0, rows.length - 1)) * 96,
      }
      // Leave room for new arrivals without shifting the user's existing layout.
      levels[lane] += Math.max(rows.length, 1) * 192 + (crowded ? 864 : 96)
      root = {
        id: nanoid(),
        type: 'chat',
        position,
        style: { width: 260, height: 148 },
        data: {
          projectRoot: true,
          projectId: nanoid(),
          icon: 'root',
          topic: p.name,
          created: Date.now(),
          external: { provider: 'codex', projectId: p.id },
          catalog: { name: p.name },
        },
      }
      push(root)
      newProjects++
      byProject.set(p.id, root)
      if (crowded && rank > 2) fold.push(owner(root))
    }
    if (!first) first = owner(root)
    const x = root.position.x + 352
    let y = root.position.y - Math.min(3, Math.max(0, rows.length - 1)) * 96
    const anchor = y
    let distance = 0
    for (const row of rows) {
      if (byThread.has(row.id) || hidden.has(ignoreKey('thread', row.id))) continue
      if (existing) {
        // Search both sides of the first row. A long project might otherwise
        // push a newly discovered conversation hundreds of rows off screen.
        y = anchor
        while (used(x, y)) {
          distance++
          y = anchor + (distance % 2 ? -1 : 1) * Math.ceil(distance / 2) * 192
        }
      } else while (used(x, y)) y += 192
      const id = nanoid()
      const card: ChatNode = {
        id,
        type: 'chat',
        position: { x, y },
        style: { width: 260, height: 148 },
        data: {
          projectId: owner(root),
          topic: row.title,
          icon: 'archive',
          created: (row.updatedAt || 0) * 1000,
          external: {
            provider: 'codex',
            conversationId: row.id,
            projectId: p.id,
            importedCount: 0,
          },
          codexSync: 'live',
          catalog: { name: row.title, pending: true, updatedAt: row.updatedAt },
        },
      }
      y += 192
      push(card)
      byThread.set(row.id, card)
      const wire: TopicEdge = {
        id: nanoid(),
        type: 'topic',
        source: root.id,
        target: id,
        sourceHandle: 'right',
        targetHandle: 'left',
        data: { label: '' },
      }
      edges.push(wire)
      added.push(id)
      newThreads++
    }
  }
  return {
    data: changed ? { nodes, edges, conversations } : input,
    first,
    initial,
    fold,
    added,
    newProjects,
    newThreads,
  }
}

export function pendingSources(nodes: ChatNode[], sources: { id: string; mode: string }[]) {
  const live = new Set(
    nodes.filter((n) => n.data.catalog?.pending && n.data.codexSync === 'live').map((n) => n.id),
  )
  return sources.filter((s) => s.mode === 'full' && live.has(s.id)).map((s) => s.id)
}
