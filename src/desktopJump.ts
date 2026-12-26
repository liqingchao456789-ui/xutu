import { catalog, overlay } from './catalog'
import { nativeState } from './nativeThreads'
import { flow } from './project'
import { useFlowStore } from './stores/flowStore'
import { desktopId, returnThread } from './utils/codexNavigation'
import { inspect, revealNode, say, see, show } from './view'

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

export function jumpToCodex(id: string) {
  const target = destination(id)
  if (!overlay || !target) return false
  const { visit, thread } = target
  try {
    overlay.postMessage('open:' + visit + ':' + thread)
    return true
  } catch {
    say('暂时无法切回 Codex，可在画布内打开对话。')
    return false
  }
}
