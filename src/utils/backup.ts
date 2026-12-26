import { z } from 'zod'
import type { WorkspaceData } from '../types/workspace'

// These identifiers also become object keys and React Flow handle selectors.
const id = z
  .string()
  .regex(/^[a-zA-Z0-9_.:-]{1,256}$/)
  .refine((key) => key !== 'prototype' && !Object.hasOwn(Object.prototype, key))
const millis = z.number().min(-8.64e15).max(8.64e15)
const message = z.object({
  id,
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
  timestamp: millis,
  triggeredBy: z.string().optional(),
})
const conversation = z.object({ nodeId: id, messages: z.array(message) })
const externalId = z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/)
const external = z.object({
  provider: z.enum(['chatgpt', 'codex', 'claude']),
  projectId: externalId.optional(),
  conversationId: externalId.optional(),
  importedCount: z.number().int().nonnegative().optional(),
})
const memory = z.object({
  text: z.string().refine((value) => value.trim().length > 0),
  // Attribution may outlive a deleted session or a single-project export.
  sourceId: id.optional(),
  sourceTitle: z.string().optional(),
  sourceProject: z.string().optional(),
  sourceMessageId: id.optional(),
})
const node = z.object({
  id,
  type: z.literal('chat').default('chat'),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z.object({
    topic: z.string(),
    projectId: z.string().optional(),
    projectRoot: z.boolean().optional(),
    external: external.optional(),
    memory: memory.optional(),
    brief: z.string().optional(),
    localOnly: z.boolean().optional(),
    icon: z.string().optional(),
    created: millis.optional(),
  }),
})
const edge = z.object({
  id,
  source: id,
  target: id,
  type: z.literal('topic').default('topic'),
  data: z
    .object({
      label: z.string().default(''),
      enabled: z.boolean().optional(),
      mode: z.enum(['full', 'reference', 'summary', 'selected', 'snapshot']).default('full'),
      messageIds: z.array(id).optional(),
      projectItems: z.array(id).optional(),
      snapshot: z.string().optional(),
    })
    .prefault({}),
})

// A positive list in both directions keeps settings, images, UI state and
// arbitrary React Flow attributes (e.g. domAttributes) out of project files.
const backup = z.object({
  type: z.enum(['xutu-project', 'xutu-canvas']),
  folded: z.array(id).optional(),
  version: z.literal(1),
  data: z.object({
    nodes: z.array(node),
    edges: z.array(edge),
    // z.record drops __proto__ silently. Reject it before normalisation too.
    conversations: z
      .unknown()
      .refine(
        (value) => value !== null && typeof value === 'object' && !Object.hasOwn(value, '__proto__'),
      )
      .pipe(z.record(id, conversation)),
  }),
})

function validated(input: unknown, canvas = false) {
  const result = backup.safeParse(input)
  if (!result.success || result.data.type !== (canvas ? 'xutu-canvas' : 'xutu-project')) {
    throw new Error('无法读取项目备份，请检查文件格式、标识符和版本。')
  }
  const { nodes, edges, conversations } = result.data.data
  const memories = new Set<string>()
  for (const node of nodes) {
    if (!node.data.memory) continue
    if (node.id === 'root' || node.data.projectRoot || !node.data.topic.trim())
      throw Error('记忆块需要独立的标题，且不能作为项目起点。')
    if (conversations[node.id]?.messages.length) throw Error('记忆块不能包含会话消息。')
    delete node.data.brief
    delete node.data.localOnly
    memories.add(node.id)
  }
  const roots = new Set<string>()
  if (canvas) {
    const projects = new Set<string>()
    for (const node of nodes) {
      const project = node.data.projectId
      if (!project || !id.safeParse(project).success || (node.id === 'root' && !node.data.projectRoot))
        throw Error('项目归属无效。')
      if (node.data.projectRoot) {
        if (projects.has(project)) throw Error('项目起点重复。')
        projects.add(project)
        roots.add(node.id)
      }
    }
    if (
      !projects.size ||
      nodes.some((n) => !projects.has(n.data.projectId!)) ||
      result.data.folded?.some((key) => !projects.has(key))
    )
      throw Error('画布中有会话缺少项目起点。')
  } else {
    roots.add('root')
    for (const node of nodes) {
      delete node.data.projectId
      delete node.data.projectRoot
    }
    delete result.data.folded
  }
  const children = new Map<string, Set<string>>()
  const incoming = new Map<string, number>()
  for (const node of nodes) {
    if (children.has(node.id)) throw new Error('项目备份中有重复的节点。')
    children.set(node.id, new Set())
    incoming.set(node.id, 0)
  }
  if (!canvas && !children.has('root')) throw new Error('备份中缺少项目根节点。')

  const messageOwners = new Map<string, string>()
  for (const [key, chat] of Object.entries(conversations)) {
    if (key !== chat.nodeId || !children.has(key)) throw new Error('会话与画布节点不匹配。')
    for (const message of chat.messages) {
      if (messageOwners.has(message.id)) throw new Error('项目备份中有重复的消息标识。')
      messageOwners.set(message.id, key)
    }
  }

  const edgeIds = new Set<string>()
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const edge of edges) {
    const { id, source, target, data } = edge
    const outgoing = children.get(source)
    if (!outgoing || !incoming.has(target)) throw new Error('有连线指向不存在的节点。')
    if (roots.has(target)) {
      const project = byId.get(source)!.data.projectId
      if (!canvas || !roots.has(source) || project === byId.get(target)!.data.projectId)
        throw new Error('只有其他项目起点能接入项目根节点。')
      if (data.mode !== 'full' || data.messageIds || data.snapshot !== undefined)
        throw new Error('项目间连线的继承方式无效。')
      const items = data.projectItems ?? []
      if (items.length !== new Set(items).size || items.some((key) =>
        roots.has(key) || byId.get(key)?.data.projectId !== project))
        throw new Error('共享内容必须是来源项目中的会话或记忆。')
    } else if (data.projectItems) throw new Error('共享内容只能保存在项目间连线上。')
    if (memories.has(target)) throw Error('记忆块不能接收连线。')
    if (memories.has(source)) {
      if (data.mode === 'selected' || data.mode === 'summary')
        throw Error('记忆块不支持指定消息或手写摘要。')
      if (data.mode === 'snapshot' && !data.snapshot?.trim()) throw Error('记忆块快照不能为空。')
    }
    if (edgeIds.has(id) || outgoing.has(target)) throw new Error('项目备份中有重复的连线。')
    if (data.mode === 'selected' && data.messageIds?.some((key) => messageOwners.get(key) !== source)) {
      throw new Error('连线选取的消息与来源会话不匹配。')
    }
    edgeIds.add(id)
    outgoing.add(target)
    incoming.set(target, incoming.get(target)! + 1)
    // A changed link should never carry an old and potentially private snapshot.
    if (data.mode !== 'snapshot') delete data.snapshot
    if (data.mode !== 'selected') delete data.messageIds
  }

  // Include isolated components and reference-only wires in the cycle check.
  const ready = nodes.filter((n) => !incoming.get(n.id)).map((n) => n.id)
  for (const key of ready) {
    for (const child of children.get(key)!) {
      const count = incoming.get(child)! - 1
      incoming.set(child, count)
      if (!count) ready.push(child)
    }
  }
  if (ready.length !== nodes.length) throw new Error('项目备份中的连线形成了循环。')
  return result.data
}

export function encodeBackup(data: WorkspaceData): string {
  if (
    new Set(data.nodes.map((n) => n.data.projectId)).size > 1 ||
    data.nodes.some((n) => n.id !== 'root' && n.data.projectRoot)
  )
    throw Error('请分别导出项目或导出整个画布。')
  return JSON.stringify(validated({ type: 'xutu-project', version: 1, data }), null, 2)
}

export function decodeBackup(input: unknown): WorkspaceData {
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input)
    } catch {
      throw new Error('无法解析项目备份，请选择有效的 JSON 文件。')
    }
  }
  return restore(validated(input).data)
}

export function encodeCanvas(data: WorkspaceData, folded: string[]) {
  const projects = new Set(data.nodes.map((n) => n.data.projectId))
  return JSON.stringify(
    validated(
      { type: 'xutu-canvas', version: 1, data, folded: folded.filter((p) => projects.has(p)) },
      true,
    ),
    null,
    2,
  )
}
export function decodeCanvas(input: unknown) {
  const saved = validated(typeof input === 'string' ? JSON.parse(input) : input, true)
  return { data: restore(saved.data), folded: saved.folded ?? [] }
}
function restore({ nodes, edges, conversations }: z.infer<typeof backup>['data']): WorkspaceData {
  const restored: WorkspaceData['conversations'] = {}
  for (const { id } of nodes) {
    if (id === 'root' && !conversations[id]) continue
    restored[id] = { nodeId: id, messages: conversations[id]?.messages ?? [], isStreaming: false }
  }
  return {
    nodes: nodes.map((n) => ({ ...n, style: { width: 260, height: 148 } })),
    edges: edges.map((e) => ({ ...e, sourceHandle: 'right', targetHandle: 'left' })),
    conversations: restored,
  }
}
