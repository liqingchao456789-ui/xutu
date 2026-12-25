import { nanoid } from 'nanoid'
import type { ChatNode, TopicEdge } from '../types/flow'
import type { WorkspaceData } from '../types/workspace'
import { isMemory, isRoot } from './projectGraph'

function dimensions(node: ChatNode) {
  const { width, height } = node.style ?? {}
  return {
    width: node.measured?.width || node.width || (typeof width === 'number' ? width : 260),
    height: node.measured?.height || node.height || (typeof height === 'number' ? height : 148),
  }
}

// Keep the new chain on a single clear row. Reserve both existing cards and
// crossing wires so a long retained summary/reference line stays accessible.
function placement(data: WorkspaceData, original: ChatNode, count: number) {
  const { width, height } = dimensions(original)
  const step = width + 100
  const x = original.position.x + step
  const right = x + (count - 1) * step + width
  const blocks: Array<[number, number]> = []
  const nodes = new Map(data.nodes.map((n) => [n.id, n]))
  for (const n of data.nodes) {
    const size = dimensions(n)
    if (n.position.x + size.width + 24 <= x || n.position.x >= right + 24) continue
    blocks.push([n.position.y - height - 54, n.position.y + size.height + 54])
  }
  for (const edge of data.edges) {
    // The original full outputs will leave the last new card instead.
    if (edge.source === original.id && (edge.data?.mode ?? 'full') === 'full') continue
    const a = nodes.get(edge.source)
    const b = nodes.get(edge.target)
    if (!a || !b) continue
    const ax = a.position.x + dimensions(a).width
    const bx = b.position.x
    if (Math.max(ax, bx) < x || Math.min(ax, bx) > right) continue
    const ay = a.position.y + dimensions(a).height / 2
    const by = b.position.y + dimensions(b).height / 2
    blocks.push([Math.min(ay, by) - height - 36, Math.max(ay, by) + 36])
  }
  let y = original.position.y
  for (const [top, bottom] of blocks.sort((a, b) => a[0] - b[0])) {
    if (y > top && y < bottom) y = bottom
  }
  return { width, height, step, x, y }
}

/** Each (cut, title) pair starts a new session at that zero-based message index. */
export function splitSession(
  data: WorkspaceData,
  id: string,
  cuts: number[],
  titles: string[],
): { data: WorkspaceData; ids: string[] } {
  const original = data.nodes.find((n) => n.id === id)
  if (isRoot(original)) throw new Error('项目起点不能拆分。')
  if (isMemory(original)) throw new Error('记忆块不能拆分。')
  const chat = data.conversations[id]
  if (!original || !chat || chat.nodeId !== id) throw new Error('找不到要拆分的会话。')
  const messages = chat.messages
  if (messages.length < 2) throw new Error('至少需要两条消息才能拆分。')
  if (!cuts.length || cuts.length !== titles.length)
    throw new Error('请选择切分位置并为每个新会话填写标题。')
  const boundaries = cuts
    .map((index, i) => {
      if (!Number.isInteger(index) || index < 1 || index >= messages.length) {
        throw new Error('切分位置必须在两条消息之间。')
      }
      const title = titles[i]?.trim()
      if (!title) throw new Error('新会话的标题不能为空。')
      return { index, title }
    })
    .sort((a, b) => a.index - b.index)
  const starts = [0, ...boundaries.map((b) => b.index)]
  const ids = [id, ...boundaries.map(() => nanoid())]
  const conversations = { ...data.conversations }
  const nodes = [...data.nodes]
  const edges: TopicEdge[] = []
  const owners = new Map<string, number>()
  const row = placement(data, original, cuts.length)
  for (const [i, start] of starts.entries()) {
    const segment = messages.slice(start, starts[i + 1])
    if (!segment.length) throw new Error('切分位置重复，无法创建空会话。')
    for (const m of segment) owners.set(m.id, i)
    if (i === 0) {
      conversations[id] = { ...chat, messages: segment }
      // A local split must never re-import the tail or rewrite the native history.
      if (original.data.external?.provider === 'codex' || original.data.codexSync) {
        nodes[nodes.indexOf(original)] = {
          ...original,
          data: { ...original.data, external: undefined, codexSync: 'off', codexPrefix: undefined, catalog:undefined },
        }
      }
      continue
    }
    const nodeId = ids[i]
    nodes.push({
      id: nodeId,
      type: 'chat',
      data: {
        topic: boundaries[i - 1].title,
        created: Date.now(),
        icon: original.data.icon,
        projectId: original.data.projectId,
      },
      position: { x: row.x + (i - 1) * row.step, y: row.y },
      style: { width: row.width, height: row.height },
    })
    conversations[nodeId] = { nodeId, messages: segment, isStreaming: false }
    edges.push({
      id: nanoid(),
      type: 'topic',
      source: ids[i - 1],
      target: nodeId,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: { label: '', mode: 'full' },
    })
  }

  // Retain the independent text and original attribution; only the link to
  // a message that moved must now point to a different session.
  for (const [i, node] of nodes.entries()) {
    const memory = node.data.memory
    if (memory?.sourceId !== id || !memory.sourceMessageId) continue
    const index = owners.get(memory.sourceMessageId)
    if (index === undefined || index === 0) continue
    nodes[i] = {
      ...node,
      data: { ...node.data, memory: { ...memory, sourceId: ids[index] } },
    }
  }

  for (const edge of data.edges) {
    if (edge.source !== id) {
      edges.push(edge)
    } else if ((edge.data?.mode ?? 'full') === 'full') {
      edges.push({ ...edge, source: ids[ids.length - 1] })
    } else if (edge.data?.mode === 'selected' && edge.data.messageIds?.length) {
      // Never substitute a full link for a selection. Each segment receives
      // just its own explicitly permitted message IDs, even on paused wires.
      const groups = new Map<number, string[]>()
      for (const key of edge.data.messageIds) {
        const index = owners.get(key)
        if (index === undefined) throw new Error('连线选取的消息已不存在，请先检查指定消息。')
        if (!groups.has(index)) groups.set(index, [])
        groups.get(index)!.push(key)
      }
      const policy = edge.data
      const entries = [...groups].sort(([a], [b]) => a - b)
      entries.forEach(([index, messageIds], i) =>
        edges.push({
          ...edge,
          id: i === 0 ? edge.id : nanoid(),
          source: ids[index],
          data: { ...policy, messageIds },
        }),
      )
    } else {
      edges.push(edge)
    }
  }
  return { data: { ...data, nodes, edges, conversations }, ids }
}
