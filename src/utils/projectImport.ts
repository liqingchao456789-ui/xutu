import type { WorkspaceData } from '../types/workspace'
import { samePrefix, type ImportedChat, type External } from './importChats'
import { isRoot, isMemory, owner } from './projectGraph'

export type Group = {
  key: string
  title: string
  provider: External['provider']
  id: string
  candidate: boolean
  indexes: number[]
}
export const ungrouped = 'ungrouped'

export function groupKey(row: ImportedChat) {
  if (row.candidateId) return 'candidate/' + row.candidateId
  const ref = row.external
  return ref?.projectId ? ref.provider + '/' + ref.projectId : ungrouped
}

export function sourceGroups(chats: ImportedChat[]) {
  const groups = new Map<string, Group>()
  chats.forEach((row, index) => {
    const id = row.external?.projectId || row.candidateId
    if (!id) return
    const key = groupKey(row)
    if (!groups.has(key))
      groups.set(key, {
        key,
        id,
        title: row.projectTitle || id,
        provider: row.external?.provider || 'chatgpt',
        candidate: !!row.candidateId,
        indexes: [],
      })
    groups.get(key)!.indexes.push(index)
  })
  return [...groups.values()]
}

// A plain conversation link can identify its source project only when the
// export contains an explicit project association for that same conversation.
export function initialSelection(chats: ImportedChat[], host?: External) {
  const groups = sourceGroups(chats)
  const index = host?.conversationId
    ? chats.findIndex(
        (c) =>
          c.external?.provider === host.provider &&
          c.external.conversationId === host.conversationId,
      )
    : -1
  const group = host?.projectId
    ? groups.find((g) => !g.candidate && g.provider === host.provider && g.id === host.projectId)
    : index >= 0
      ? groups.find((g) => !g.candidate && g.indexes.includes(index))
      : !host?.conversationId
        ? groups.find((g) => !g.candidate && g.indexes.length === chats.length)
        : undefined
  const one =
    index >= 0
      ? index
      : !host?.projectId && !host?.conversationId && chats.length === 1 && !chats[0].candidateId
        ? 0
        : -1
  const indexes = group?.indexes ?? (one >= 0 ? [one] : [])
  return {
    group,
    indexes: indexes.filter((i) => !chats[i].sourceConflict),
    matched: !!group && !!(host?.projectId || host?.conversationId),
  }
}

function conversationKey(ref?: External) {
  return ref?.conversationId ? ref.provider + '/' + ref.conversationId : undefined
}

// Explicitly importing into a second local project is allowed. If several
// copies exist, let the user pick which one should receive the new messages.
export function matchingTargets(board: WorkspaceData, rows: ImportedChat[], group?: Group) {
  const keys = new Set(rows.map((row) => conversationKey(row.external)).filter(Boolean))
  const projects = new Set<string>()
  for (const node of board.nodes) {
    const ref = node.data.external
    if (!ref || isMemory(node)) continue
    const sameProject =
      group && !group.candidate && ref.provider === group.provider && ref.projectId === group.id
    if (sameProject || (!isRoot(node) && keys.has(conversationKey(ref)))) projects.add(owner(node))
  }
  return [...projects]
}

type Action = 'add' | 'append' | 'unchanged' | 'conflict'
export interface ImportPlan {
  states: Map<ImportedChat, Action>
  added: ImportedChat[]
  updates: Map<string, ImportedChat>
  unchanged: number
  conflicts: number
  unidentified: number
}

export function planImport(
  board: WorkspaceData,
  target: string | undefined,
  rows: ImportedChat[],
): ImportPlan {
  const ids = new Map<string, string | null>()
  for (const n of board.nodes) {
    if (owner(n) !== target || isRoot(n) || isMemory(n)) continue
    const key = conversationKey(n.data.external)
    if (key) ids.set(key, ids.has(key) ? null : n.id)
  }
  const nodes = new Map(board.nodes.map((n) => [n.id, n]))
  const result: ImportPlan = {
    states: new Map(),
    added: [],
    updates: new Map(),
    unchanged: 0,
    conflicts: 0,
    unidentified: 0,
  }
  for (const row of rows) {
    const key = conversationKey(row.external)
    const id = key ? ids.get(key) : undefined
    if (row.sourceConflict || id === null) {
      result.conflicts++
      result.states.set(row, 'conflict')
    } else if (id === undefined) {
      result.added.push(row)
      result.states.set(row, 'add')
      if (!key) result.unidentified++
    } else {
      const local = board.conversations[id]?.messages
      const ref = nodes.get(id)?.data.external
      // A shortened prefix may be a deliberate local split. Never undo it.
      if (
        !local ||
        (!local.length && ref?.importedCount !== 0) ||
        (ref?.importedCount !== undefined && ref.importedCount !== local.length) ||
        !samePrefix(local, row.messages)
      ) {
        result.conflicts++
        result.states.set(row, 'conflict')
      } else if (local.length === row.messages.length) {
        result.unchanged++
        result.states.set(row, 'unchanged')
      } else {
        result.updates.set(id, row)
        result.states.set(row, 'append')
      }
    }
  }
  return result
}

export function applyUpdates(board: WorkspaceData, plan: ImportPlan): WorkspaceData {
  if (!plan.updates.size) return board
  const conversations = { ...board.conversations }
  const nodes = board.nodes.map((n) => {
    const row = plan.updates.get(n.id)
    if (!row) return n
    const local = conversations[n.id]
    const messages = [...local.messages, ...row.messages.slice(local.messages.length)]
    conversations[n.id] = { ...local, messages }
    const external = { ...row.external, ...n.data.external!, importedCount: messages.length }
    if (row.external?.projectId && !external.projectId) external.projectId = row.external.projectId
    return { ...n, data: { ...n.data, external } }
  })
  return { ...board, nodes, conversations }
}
