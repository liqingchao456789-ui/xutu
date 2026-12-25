import { nanoid } from 'nanoid'
import { addChats, arrange, emptyProject, loadBoard, readBoard } from './project'
import { addProject, switchProject, dbState } from './storage'
import { setMapFold } from './folds'
import { isRoot, owner } from './utils/projectGraph'
import { applyUpdates, planImport } from './utils/projectImport'
import type { WebItem } from './utils/openTabs'
import type { ImportedChat } from './utils/importChats'
import type { ChatMessage } from './types/chat'

export type AgentThread = {
  id: string
  title: string
  projectId: string
  projectName: string
  updatedAt?: number
}
export type AgentTranscript = AgentThread & { messages: Pick<ChatMessage, 'role' | 'content'>[] }

export type SourceItem = WebItem & {
  provider: 'chatgpt' | 'codex'
  sync?: boolean
  excerptRole?: 'assistant' | 'user'
  pairedQuestion?: string
  projectTitle?: string
  messages?: ChatMessage[]
}
export const webItems = (items: WebItem[]): SourceItem[] =>
  items.map((item) => ({
    ...item,
    provider: 'chatgpt',
    projectTitle: items.find((p) => p.projectId === item.projectId && !p.conversationId)?.title,
  }))
export const agentItems = (items: AgentTranscript[], sync = true): SourceItem[] =>
  items.map((item) => ({
    sync,
    title: item.title,
    provider: 'codex',
    projectId: item.projectId,
    projectTitle: item.projectName,
    conversationId: item.id,
    messages: item.messages
      .filter((m) => ['user', 'assistant'].includes(m.role) && m.content?.trim())
      .map(({ role, content }) => ({
        id: nanoid(),
        role,
        content,
        timestamp: Date.now(),
        triggeredBy: 'Codex',
      })),
  }))

function webMessages(item: SourceItem, prior: ChatMessage[] = []): ChatMessage[] {
  const content = item.text?.trim()
  if (!content) return []
  const role = item.excerptRole ?? 'user'
  const question = role === 'assistant' ? item.pairedQuestion?.trim() : ''
  const last = prior.at(-1)
  if (
    question
      ? last?.role === role && last.content === content && prior.at(-2)?.content === question
      : prior.some((m) => m.role === role && m.content === content)
  )
    return []
  const result: ChatMessage[] = []
  if (question && !(last?.content === question && last.role === 'user'))
    result.push({
      id: nanoid(),
      timestamp: Date.now(),
      role: 'user',
      content: question,
      triggeredBy: '网页提问',
    })
  result.push({
    id: nanoid(),
    timestamp: Date.now(),
    role,
    content,
    triggeredBy: role === 'assistant' ? 'ChatGPT · 摘录' : '网页摘录',
  })
  return result
}

// Group by verified source IDs only. A conversation with no project goes to the
// explicitly chosen target or the current canvas project, never by title.
export function addSources(items: SourceItem[], target: string) {
  const current = dbState.getState().id
  // Resolve any ambiguous copies before making the first change.
  const nodes = readBoard().nodes
  if (target && !nodes.some((n) => isRoot(n) && owner(n) === target))
    throw Error('目标项目已变更，请重新选择。')
  if (target && !items.some((i) => i.conversationId))
    throw Error('要添加项目起点，请选择「按来源项目分组」。')
  for (const item of items) {
    const available = nodes.filter(
      (n) =>
        !isRoot(n) &&
        n.data.external?.provider === item.provider &&
        item.conversationId &&
        n.data.external.conversationId === item.conversationId &&
        (!target || owner(n) === target),
    )
    if (available.length > 1) throw Error('同一会话已存在于多个位置，请指定目标项目。')
    if (
      !target &&
      !available.length &&
      item.projectId &&
      nodes.filter(
        (n) =>
          isRoot(n) &&
          n.data.external?.provider === item.provider &&
          n.data.external.projectId === item.projectId,
      ).length > 1
    )
      throw Error('此来源对应多份本地项目，请指定目标。')
  }
  const created = new Set<string>()
  const destinations = new Map<string, string>()
  let focus = '',
    nodeId = '',
    added = 0,
    updated = 0,
    skipped = 0
  for (const item of items) {
    const { provider, projectId, conversationId } = item
    const original = readBoard()
    const prior = conversationId
      ? original.nodes.filter(
          (n) =>
            !isRoot(n) &&
            n.data.external?.provider === provider &&
            n.data.external.conversationId === conversationId,
        )
      : []
    const available = target ? prior.filter((n) => owner(n) === target) : prior
    if (available.length > 1) throw Error('同一会话已存在于多个位置，请指定目标项目。')
    let dest: string | undefined = target || (available[0] && owner(available[0]))
    if (!dest && projectId) {
      const key = provider + '/' + projectId
      dest = destinations.get(key)
      if (!dest) {
        const roots = original.nodes.filter(
          (n) =>
            isRoot(n) &&
            n.data.external?.provider === provider &&
            n.data.external.projectId === projectId,
        )
        if (roots.length > 1) throw Error('此来源对应多份本地项目，请指定目标。')
        if (roots.length) dest = owner(roots[0])
        else {
          const group = emptyProject(item.projectTitle || 'ChatGPT 项目 · ' + projectId.slice(-6))
          group.nodes[0].data.external = { provider, projectId }
          dest = addProject(group)
          created.add(dest)
        }
        destinations.set(key, dest)
      }
    }
    dest ||= current
    focus ||= dest
    if (!conversationId) continue
    if (available[0]) {
      const existing = available[0]
      const row = original.conversations[existing.id]
      nodeId ||= existing.id
      if (provider === 'chatgpt') {
        const extra = webMessages(item, row?.messages)
        if (row && extra.length) {
          loadBoard({
            ...original,
            conversations: {
              ...original.conversations,
              [existing.id]: { ...row, messages: [...row.messages, ...extra] },
            },
          })
          updated++
        } else skipped++
        continue
      }
    }
    const messages = item.messages ?? webMessages(item)
    const entry: ImportedChat = {
      title: item.title,
      external: {
        provider,
        conversationId,
        projectId,
        importedCount: provider === 'codex' ? messages.length : 0,
      },
      messages,
      skipped: 0,
    }
    const plan = planImport(readBoard(), dest, [entry])
    if (plan.updates.size) {
      loadBoard(applyUpdates(readBoard(), plan))
      updated++
    } else if (plan.added.length) {
      const [id] = addChats([entry], dest)
      nodeId ||= id
      added++
    } else skipped++
    if (provider === 'codex' && item.sync && !plan.conflicts) {
      const board = readBoard()
      const linked = board.nodes.find(
        (n) =>
          owner(n) === dest &&
          n.data.external?.provider === 'codex' &&
          n.data.external.conversationId === conversationId,
      )
      if (linked && linked.data.codexSync !== 'live') {
        loadBoard({
          ...board,
          nodes: board.nodes.map((n) =>
            n === linked ? { ...n, data: { ...n.data, codexSync: 'live' } } : n,
          ),
        })
      }
    }
  }
  for (const id of created) arrange(id)
  if (focus) {
    switchProject(focus)
    setMapFold(focus, false)
  }
  return { focus, nodeId, projects: created.size, added, updated, skipped }
}

// Bind in place. Never replace messages or move the user's existing edges.
export function bindEmpty(id: string, item: SourceItem) {
  const board = readBoard()
  const current = board.nodes.find((n) => n.id === id)
  if (
    !current ||
    isRoot(current) ||
    current.data.memory ||
    current.data.external?.conversationId ||
    !board.conversations[id] ||
    board.conversations[id].messages.length ||
    !item.conversationId
  )
    throw Error('只能为未绑定的空白对话块选择一段会话。')
  const messages: ChatMessage[] =
    item.messages ??
    (item.text?.trim()
      ? [
          {
            id: nanoid(),
            role: 'user',
            content: item.text.trim(),
            timestamp: Date.now(),
            triggeredBy: '网页摘录',
          },
        ]
      : [])
  loadBoard({
    ...board,
    nodes: board.nodes.map((n) =>
      n.id !== id
        ? n
        : {
            ...n,
            data: {
              ...n.data,
              topic: n.data.topic === '新会话' ? item.title : n.data.topic,
              external: {
                provider: item.provider,
                conversationId: item.conversationId,
                projectId: item.projectId,
                importedCount: item.provider === 'codex' ? messages.length : 0,
              },
              codexSync: item.provider === 'codex' ? 'live' : undefined,
              codexPrefix: undefined,
            },
          },
    ),
    conversations: { ...board.conversations, [id]: { ...board.conversations[id], messages } },
  })
}
