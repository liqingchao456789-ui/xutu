import { create } from 'zustand'
import { nanoid } from 'nanoid'
import { assistantLink, assistantRequest } from './assistantLink'
import { canvasVisible } from './inline'
import { widget } from './host'
import { addChats, chat, flow, readBoard } from './project'
import { isRoot, owner } from './utils/projectGraph'
import { referenceDivider, upstreamText } from './utils/inheritance'
import type { ChatMessage } from './types/chat'
import type { ChatNode } from './types/flow'
import type { WorkspaceData } from './types/workspace'
import type { AgentTranscript } from './sourceBoard'

type Thread = AgentTranscript & { busy: boolean }
type NativeResult = { thread: Thread }
type Status = {
  pending?: boolean
  locked?: boolean
  error?: string
  conflict?: boolean
  at?: number
  revision?: number
}
export const nativeState = create<{ rows: Record<string, Status> }>(() => ({ rows: {} }))
function status(id: string, value: Status) {
  nativeState.setState((s) => ({ rows: { ...s.rows, [id]: value } }))
}
const node = (id: string) => flow().nodes.find((n) => n.id === id)
export function threadId(n?: ChatNode) {
  return n?.data.external?.provider === 'codex' ? n.data.external.conversationId : undefined
}
export function nativeMode(n?: ChatNode) {
  if (widget || !n || isRoot(n) || n.data.memory) return
  if (n.data.codexSync === 'start' && !n.data.external?.conversationId) return 'start'
  if (n.data.codexSync === 'live' && threadId(n)) return 'live'
}
function visibleText(messages: ChatMessage[]) {
  return messages.map(({ role, content }) => ({ role, content }))
}
export { referenceDivider }
export function nativePrompt(data: WorkspaceData, id: string, question: string) {
  const n = data.nodes.find((row) => row.id === id)
  // The Codex thread already has its own turns. Only add other material.
  const upstream = upstreamText(data, id)
  const prior = nativeMode(n) === 'start' ? visibleText(data.conversations[id].messages) : []
  if (!upstream && !prior.length) return question
  const refs = {
    ...(upstream ? { 上游: upstream } : {}),
    ...(prior.length ? { 画布历史: prior } : {}),
  }
  return question + referenceDivider + JSON.stringify(refs, null, 2)
}
export const asNativeMessages = (items: Thread['messages']) =>
  items.map(({ role, content }) => ({
    id: nanoid(),
    timestamp: Date.now(),
    role,
    content,
    triggeredBy: 'Codex',
  }))

// Preserve every stable message id used by selected edges, memories and search.
// Refuse a rewritten, shortened or independently edited prefix, even on refresh.
export function reconcile(id: string, thread: Thread, first = false) {
  const n = node(id),
    current = chat().conversations[id]
  if (!n || !current || !thread?.id || !Array.isArray(thread.messages)) return false
  if (first ? nativeMode(n) !== 'start' : threadId(n) !== thread.id) return false
  const prefix = first ? current.messages.length : n.data.codexPrefix || 0
  const existing = current.messages.slice(prefix)
  const remote = thread.messages
  if (
    prefix > current.messages.length ||
    (!first &&
      n.data.external?.importedCount !== undefined &&
      n.data.external.importedCount !== current.messages.length) ||
    existing.some((m, i) => m.role !== remote[i]?.role || m.content !== remote[i].content)
  ) {
    status(id, { conflict: true, error: '两边的历史不同，已停止追加。可保留本块，另建同步块。' })
    return false
  }
  const more = remote.slice(existing.length)
  if (more.length)
    chat().setConversationMessages(id, [...current.messages, ...asNativeMessages(more)])
  if (first || more.length || n.data.codexSync !== 'live' || n.data.catalog?.pending) {
    flow().updateNodeData(id, {
      ...(n.data.catalog ? { catalog: { ...n.data.catalog, pending: false } } : {}),
      codexSync: 'live',
      codexPrefix: prefix,
      external: {
        provider: 'codex',
        projectId: n.data.catalog
          ? (n.data.external?.projectId ?? thread.projectId)
          : thread.projectId,
        conversationId: thread.id,
        importedCount: prefix + remote.length,
      },
    })
  }
  status(id, { locked: thread.busy, at: Date.now(), revision: thread.updatedAt })
  return true
}

const pending = new Map<string, AbortController>()
const writing = new Set<string>()
function cancel(id: string) {
  pending.get(id)?.abort()
  pending.delete(id)
}
export function setNativeMode(id: string, on: boolean) {
  if (writing.has(id)) return
  cancel(id)
  const n = node(id)
  if (!n || widget || isRoot(n) || n.data.memory) return
  if (on && threadId(n)) {
    void refreshThread(id, true)
    return
  }
  if (on && n.data.external?.conversationId) return
  flow().updateNodeData(id, { codexSync: on ? 'start' : 'off' })
  status(id, {})
}
export async function refreshThread(id: string, enable = false) {
  const n = node(id),
    ref = threadId(n)
  if (!ref || writing.has(id) || widget || (!enable && nativeMode(n) !== 'live')) return
  if (pending.has(id)) return
  const controller = new AbortController()
  pending.set(id, controller)
  status(id, { ...nativeState.getState().rows[id], pending: true })
  try {
    const { thread } = await assistantRequest<NativeResult>(
      '/api/codex/sync',
      { id: ref },
      controller.signal,
    )
    if (
      controller.signal.aborted ||
      threadId(node(id)) !== ref ||
      (!enable && nativeMode(node(id)) !== 'live')
    )
      return
    if (thread?.id !== ref) throw Error('无法核对 Codex 会话。')
    reconcile(id, thread)
  } catch (e) {
    if (!controller.signal.aborted) status(id, { error: (e as Error).message })
  } finally {
    if (pending.get(id) === controller) pending.delete(id)
  }
}

// Keep all local edits and their graph connections on the old card on divergence.
export async function separateNative(id: string) {
  const n = node(id),
    ref = threadId(n)
  if (!n || !ref || writing.has(id) || !nativeState.getState().rows[id]?.conflict) return
  cancel(id)
  const { thread } = await assistantRequest<NativeResult>('/api/codex/sync', { id: ref })
  if (thread.id !== ref || node(id)?.data !== n.data || writing.has(id))
    throw Error('会话已改变，请重新核对。')
  const [created] = addChats(
    [
      {
        title: thread.title,
        skipped: 0,
        messages: asNativeMessages(thread.messages),
        external: {
          provider: 'codex',
          projectId: thread.projectId,
          conversationId: ref,
          importedCount: thread.messages.length,
        },
      },
    ],
    owner(n),
  )
  flow().updateNodeData(id, {
    external: undefined,
    codexSync: 'off',
    codexPrefix: undefined,
    catalog: undefined,
  })
  flow().updateNodeData(created, { codexSync: 'live' })
  status(id, {})
  reconcile(created, thread)
  return created
}

export async function sendNative(id: string, text: string, signal: AbortSignal) {
  const n = node(id),
    mode = nativeMode(n),
    ref = threadId(n)
  if (!n || !mode || writing.has(id)) throw Error('请先核对绑定的 Codex 会话。')
  const state = nativeState.getState().rows[id]
  if (state?.conflict || state?.locked) throw Error('请先刷新并核对 Codex 的最新问答。')
  const original = chat().conversations[id]
  const data = readBoard()
  const prompt = nativePrompt(data, id, text)
  const expected = visibleText(original.messages.slice(n.data.codexPrefix || 0))
  const root = data.nodes.find((r) => isRoot(r) && owner(r) === owner(n))
  const destination =
    root?.data.catalog && root.data.external?.provider === 'codex'
      ? root.data.external.projectId
      : undefined
  if (mode === 'start' && root?.data.catalog?.missing)
    throw Error('Codex 中找不到这个项目，请刷新目录后重试。')
  const payload =
    mode === 'start'
      ? {
          prompt,
          ...(destination && destination !== 'codex-recent' ? { projectId: destination } : {}),
        }
      : { id: ref, expected, prompt }
  cancel(id)
  writing.add(id)
  status(id, { pending: true })
  try {
    const { thread } = await assistantRequest<NativeResult>('/api/codex/turn', payload, signal)
    if (
      signal.aborted ||
      !thread?.id ||
      (mode === 'live' && thread.id !== ref) ||
      chat().conversations[id] !== original ||
      nativeMode(node(id)) !== mode ||
      !reconcile(id, thread, mode === 'start')
    )
      throw Error('未能核对结果，请先查看 Codex 原会话。')
  } catch (e) {
    const message = signal.aborted
      ? '已停止等待，Codex 可能已记录问题，请先核对原会话。'
      : (e as Error).message
    status(id, { error: message })
    throw Error(message)
  } finally {
    writing.delete(id)
  }
}

// Reuse one app-server process for up to 20 changed cards. Discard results
// for a card whose local history, binding or sync mode changed in flight.
async function refreshBatch(cards: ChatNode[]) {
  if (!cards.length || !canvasVisible() || !assistantLink.getState().online) return
  if (cards.length === 1) return refreshThread(cards[0].id)
  const snapshots = cards.map((n) => ({
    id: n.id,
    ref: threadId(n),
    data: n.data,
    row: chat().conversations[n.id],
    previous: nativeState.getState().rows[n.id],
  }))
  const ids = [...new Set(snapshots.map((s) => s.ref))]
  try {
    const { threads } = await assistantRequest<{ threads: Thread[] }>('/api/codex/read', {
      ids,
      includeStatus: true,
    })
    if (!assistantLink.getState().online) return
    for (const { id, ref, data, row, previous } of snapshots) {
      const current = node(id)
      const thread = threads.find((t) => t.id === ref)
      if (
        current?.data !== data ||
        nativeMode(current) !== 'live' ||
        !thread ||
        pending.has(id) ||
        writing.has(id) ||
        previous !== nativeState.getState().rows[id] ||
        row !== chat().conversations[id]
      )
        continue
      reconcile(id, thread)
    }
  } catch (e) {
    // A large or recently archived conversation mustn't prevent its neighbours
    // from syncing. Retry reads only, never a submitted turn.
    if (!assistantLink.getState().online) throw e
    for (const card of cards) {
      if (!canvasVisible() || !assistantLink.getState().online) return
      if (node(card.id)?.data === card.data) await refreshThread(card.id)
    }
  }
}

// Fetch only live full grants for a direct handoff. Excerpts and snapshots
// use their authorized, local content and never trigger a full transcript read.
export async function refreshDesktopSources(cards: ChatNode[], current: () => boolean) {
  for (let i = 0; i < cards.length; i += 20) {
    if (!current()) return false
    const batch = cards.slice(i, i + 20)
    if (batch.some((n) => n.data.catalog?.missing || writing.has(n.id))) return false
    const start = Date.now()
    const available = batch.filter((n) => !pending.has(n.id))
    if (available.length) await refreshBatch(available)
    while (batch.some((n) => pending.has(n.id)) && current() && Date.now() - start < 12000)
      await new Promise((resolve) => setTimeout(resolve, 40))
    for (const n of batch) {
      const row = nativeState.getState().rows[n.id]
      if (
        !current() ||
        !row?.at ||
        row.at < start ||
        row.error ||
        row.conflict ||
        row.locked ||
        row.pending ||
        !threadId(n) ||
        threadId(node(n.id)) !== threadId(n)
      )
        return false
    }
  }
  return true
}

// Only poll locally opted-in cards. The active thread is refreshed directly;
// other threads use a lightweight index check, fetching bodies only on change.
export function observeThreads(active: () => string) {
  if (widget) return
  let stopped = false,
    running = false
  const tick = async () => {
    if (stopped || running || !canvasVisible() || !assistantLink.getState().online) return
    running = true
    const rows = flow().nodes.filter(
      (n) =>
        nativeMode(n) === 'live' &&
        !n.data.catalog?.pending &&
        !n.data.catalog?.missing &&
        !writing.has(n.id) &&
        !nativeState.getState().rows[n.id]?.conflict,
    )
    try {
      const opened = active()
      if (rows.some((n) => n.id === opened)) await refreshThread(opened)
      const rest = rows.filter((n) => n.id !== opened)
      for (let i = 0; i < rest.length; i += 50) {
        if (stopped || !canvasVisible() || !assistantLink.getState().online) return
        const group = rest.slice(i, i + 50)
        const ids = Array.from(new Set(group.map((n) => threadId(n)!)))
        const { threads } = await assistantRequest<{
          threads: { id: string; updatedAt: number }[]
        }>('/api/codex/watch', { ids })
        const changed: ChatNode[] = []
        for (const n of group) {
          if (stopped || !canvasVisible() || !assistantLink.getState().online) return
          const state = nativeState.getState().rows[n.id]
          if (
            state?.pending ||
            writing.has(n.id) ||
            node(n.id)?.data !== n.data ||
            nativeMode(n) !== 'live'
          )
            continue
          const meta = threads.find((t) => t.id === threadId(n))
          if (!meta) {
            status(n.id, { error: '原会话当前不可用，请核对 Codex 账号或归档状态。' })
            continue
          }
          if (
            !state?.at ||
            state.locked ||
            !meta.updatedAt ||
            meta.updatedAt !== state.revision ||
            Math.abs(state.at - meta.updatedAt * 1000) < 2000 ||
            Date.now() - state.at > 150000
          )
            changed.push(n)
        }
        for (let j = 0; j < changed.length; j += 20) await refreshBatch(changed.slice(j, j + 20))
      }
    } catch (e) {
      for (const n of rows)
        if (n.id !== active() && !writing.has(n.id) && !nativeState.getState().rows[n.id]?.conflict)
          status(n.id, { error: (e as Error).message })
    } finally {
      running = false
    }
  }
  const cleanup = assistantLink.subscribe((current, prior) => {
    if (current.online && !prior.online) void tick()
  })
  const interval = window.setInterval(tick, 15000)
  window.addEventListener('focus', tick)
  window.addEventListener('xutu-visible', tick)
  document.addEventListener('visibilitychange', tick)
  void tick()
  return () => {
    stopped = true
    window.clearInterval(interval)
    window.removeEventListener('focus', tick)
    window.removeEventListener('xutu-visible', tick)
    document.removeEventListener('visibilitychange', tick)
    cleanup()
  }
}
