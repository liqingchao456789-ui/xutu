import { catalog, overlay } from './catalog'
import { nativeMode, nativeState, refreshDesktopSources } from './nativeThreads'
import { armContext, clearContext, codexContext, contextPhase } from './codexContext'
import { desktopSources } from './utils/inheritance'
import { recentDesktopText } from './utils/desktopExcerpt'
import { flow, readBoard } from './project'
import { useFlowStore } from './stores/flowStore'
import { desktopId, returnThread } from './utils/codexNavigation'
import { dialog, inspect, revealNode, say, see, show } from './view'

// A double click belongs to the exact card under the pointer. Reading the
// selection from a previous render could open the wrong same-named thread.
export function useDesktopJump(id: string) {
  const known = catalog((s) => s.known)
  const visit = catalog((s) => s.visit)
  const verified = nativeState((s) => !!s.rows[id]?.at)
  const node = useFlowStore((s) => s.nodes.find((n) => n.id === id))
  return !!(overlay && desktopId(visit) && returnThread(node, known, verified))
}

function destination(id: string) {
  const { known, visit } = catalog.getState()
  if (!overlay || !desktopId(visit)) return
  const node = flow().nodes.find((n) => n.id === id)
  const thread = returnThread(node, known, !!nativeState.getState().rows[id]?.at)
  if (thread) return { visit, thread }
}

// Titles in the tree, search and list select the corresponding block. This
// keeps the native current-thread marker intact until the next host visit.
export function selectDesktopCard(id: string) {
  if (see().active || !destination(id)) return false
  revealNode(id)
  inspect(id)
  show({ center: id, reveal: '', projectPeek: '', projectFocus: '', edgeFocus: '', splitFocus: [] })
  return true
}

function postOpen(target: { thread: string; visit: string }) {
  if (!overlay || target.visit !== catalog.getState().visit) return false
  try {
    overlay.postMessage('open:' + target.visit + ':' + target.thread)
    return true
  } catch {
    say('暂时无法切回 Codex，可在画布内打开对话。')
    return false
  }
}

const sources = (id: string) => desktopSources(readBoard(), id)
type Sources = ReturnType<typeof sources>
const live = (entries: Sources) =>
  entries.filter((s) => s.mode === 'full' && nativeMode(s.node) === 'live')
const contents = (entries: Sources) =>
  entries
    .map((s) => s.text)
    .filter(Boolean)
    .join('\n\n')
const scope = (entries: Sources) =>
  JSON.stringify(
    entries.map((s) => [
      s.id,
      s.mode,
      s.modes,
      s.projectLink,
      s.node.data.external?.conversationId,
      s.node.data.codexSync,
      s.mode === 'full' && nativeMode(s.node) === 'live' ? '' : s.text,
    ]),
  )

let sequence = 0
async function prepare(id: string, target: { visit: string; thread: string }, excerpt?: string) {
  const token = ++sequence
  const current = () => {
    if (token !== sequence) return false
    const next = destination(id)
    return next?.visit === target.visit && next.thread === target.thread
  }
  function cancel() {
    if (!current()) return
    sequence++
    clearContext()
    codexContext.setState({ opening: '' })
  }
  const escape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cancel()
  }
  const fail = (problem: string, tooLarge = false) => {
    if (!current()) return
    cancel()
    codexContext.setState({ problem, tooLarge })
    dialog('codexContext', id)
  }
  codexContext.setState({ opening: id, problem: '', tooLarge: false })
  window.addEventListener('pointerdown', cancel, true)
  window.addEventListener('keydown', escape, true)
  const limit = window.setTimeout(() => fail('读取来源超时，请检查原会话后重试。'), 25000)
  try {
    const phase = await contextPhase()
    if (!current()) return
    const before = sources(id)
    if (phase === 'off' || !before.length) return postOpen(target)
    if (phase !== 'ready') return fail('这次还没有附上连线资料。')
    const grants = scope(before)
    const cards = live(before).map((s) => s.node)
    if (cards.length && !(await refreshDesktopSources(cards, current)))
      return fail(
        '有上游会话正在生成、无法读取或与本地记录不一致。请先核对来源，或暂停对应的连线。',
      )
    if (!current()) return
    const entries = sources(id)
    if (grants !== scope(entries)) return fail('连线或来源已改变，请重新打开。')
    const text = contents(entries)
    if (!text) return postOpen(target)
    if (excerpt && recentDesktopText(entries) !== excerpt)
      return fail('最近片段已更新，请核对后再打开。', true)
    const result = await armContext(target.thread, excerpt || text)
    if (!current()) {
      if (token === sequence && catalog.getState().visit === target.visit) clearContext()
      return
    }
    if (result === 'large') return fail('连线背景超过 48 KB。可改用指定消息、摘要或记忆块。', true)
    if (result !== 'armed') return fail('未能交给 Codex，请检查钩子状态。')
    const final = sources(id)
    if (scope(final) !== grants || contents(final) !== text)
      return fail('准备期间来源已变化，请按最新连线重新打开。')
    if (!postOpen(target)) clearContext()
  } catch {
    fail('本次未能准备好连线资料。可以检查来源后重试。')
  } finally {
    window.clearTimeout(limit)
    window.removeEventListener('pointerdown', cancel, true)
    window.removeEventListener('keydown', escape, true)
    if (token === sequence) codexContext.setState({ opening: '' })
  }
}

export function jumpToCodex(id: string, withoutContext = false, excerpt?: string) {
  const target = destination(id)
  if (!overlay || !target) return false
  const { supported, checking, phase } = codexContext.getState()
  if (withoutContext || !supported || (!checking && phase === 'off')) return postOpen(target)
  void prepare(id, target, excerpt)
  return true
}
