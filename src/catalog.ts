import { create } from 'zustand'
import { assistantRequest } from './assistantLink'
import { setMapFold } from './folds'
import { codexView, plugin } from './host'
import { useModel } from './model'
import { readBoard } from './project'
import { dbState, updateCatalog } from './storage'
import { mergeCatalog, ignoreKey, projectRef, sessionRef, type Catalog } from './utils/catalogGraph'
import { isRoot } from './utils/projectGraph'
import { useFlowStore } from './stores/flowStore'
import { see, show, revealNode } from './view'

const pauseKey = 'xutu.codex.discovery'
const ignore = 'xutu.codex.ignored'
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* tab-only preference */
  }
}
const ignored = new Set<string>()
try {
  const stored = JSON.parse(read(ignore) || '[]')
  if (Array.isArray(stored)) for (const k of stored) if (typeof k === 'string') ignored.add(k)
} catch {
  /* corrupt preferences do not block the app */
}

interface CatalogState {
  enabled: boolean
  busy: boolean
  at: number
  error: string
  threads: number
  projects: number
  hidden: number
  recentOnly: boolean
  latest: string
}
export const catalog = create<CatalogState>(() => ({
  enabled: !plugin && (read(pauseKey) === 'on' || (codexView && read(pauseKey) !== 'off')),
  busy: false,
  at: 0,
  error: '',
  threads: 0,
  projects: 0,
  hidden: ignored.size,
  recentOnly: false,
  latest: '',
}))
let pending: AbortController | undefined

export function toggleDiscovery(enabled: boolean) {
  write(pauseKey, enabled ? 'on' : 'off')
  if (!enabled) {
    pending?.abort()
    pending = undefined
  }
  catalog.setState({ enabled, busy: false, error: '' })
  if (enabled) void discover(true)
}
export function recoverCatalog() {
  ignored.clear()
  write(ignore, '[]')
  catalog.setState({ hidden: 0 })
  void discover(true)
}
export function locateNew() {
  const id = catalog.getState().latest
  if (id) revealNode(id)
  catalog.setState({ latest: '' })
}
export async function discover(manual = false) {
  if (plugin || pending || (!manual && (!catalog.getState().enabled || document.hidden))) return
  if (dbState.getState().error || !dbState.getState().ready || useModel.getState().busy) return
  const controller = new AbortController()
  pending = controller
  catalog.setState({ busy: true, error: '' })
  try {
    const list = await assistantRequest<Catalog>('/api/codex/catalog', {}, controller.signal)
    if (controller.signal.aborted || useModel.getState().busy || dbState.getState().error) return
    const board = readBoard()
    if (board.nodes.some((n) => n.dragging)) return
    const merged = mergeCatalog(board, list, ignored)
    if (merged.data !== board) {
      updateCatalog(merged.data, merged.initial ? merged.first : undefined)
      for (const pid of merged.fold) setMapFold(pid, true)
      if (merged.initial && merged.first && !see().active)
        show((s) => ({
          fit: s.fit + 1,
          projectFocus: list.threads.length > 15 ? merged.first : '',
        }))
    }
    const latest =
      !merged.initial && merged.added.length ? merged.added[0] : catalog.getState().latest
    catalog.setState({
      threads: list.threads.length,
      projects: list.projects.filter((p) => p.id !== 'codex-recent').length,
      at: Date.now(),
      recentOnly: list.grouping === 'recent',
      latest,
    })
  } catch (e) {
    if (!controller.signal.aborted) catalog.setState({ error: (e as Error).message })
  } finally {
    if (pending === controller) {
      pending = undefined
      catalog.setState({ busy: false })
    }
  }
}

export function watchCatalog() {
  if (plugin) return
  const run = () => void discover()
  const timer = window.setInterval(run, 15000)
  document.addEventListener('visibilitychange', run)
  window.addEventListener('focus', run)
  window.addEventListener('xutu-resume', run)
  // If the user removes/splits a managed card, do not resurrect it on every poll.
  const unsubscribe = useFlowStore.subscribe((s, prev) => {
    if (s.nodes === prev.nodes) return
    const current = new Map(s.nodes.map((n) => [n.id, n]))
    let changed = false
    for (const n of prev.nodes) {
      if (!n.data.catalog || n.data.catalog.placeholder) continue
      const next = current.get(n.id)
      if (next?.data.catalog) continue
      const ref = isRoot(n) ? projectRef(n) : sessionRef(n)
      if (ref) {
        ignored.add(ignoreKey(isRoot(n) ? 'project' : 'thread', ref))
        changed = true
      }
    }
    if (changed) {
      write(ignore, JSON.stringify([...ignored]))
      catalog.setState({ hidden: ignored.size })
    }
  })
  run()
  return () => {
    pending?.abort()
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange', run)
    window.removeEventListener('focus', run)
    window.removeEventListener('xutu-resume', run)
    unsubscribe()
  }
}
