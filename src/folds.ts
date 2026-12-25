import { create } from 'zustand'
import { codexView } from './host'
import { useFlowStore } from './stores/flowStore'
import { arrivalOverlaps, foldLayout, type Shifts } from './utils/foldLayout'
import type { ChatNode } from './types/flow'
import { isRoot, owner } from './utils/projectGraph'

export const noShifts: Shifts = new Map()
const layoutKey = 'xutu.foldLayout.v1'
type State = { ids: string[]; auto: boolean; shifts: Shifts; animate: boolean }

// Old canvases only have the list of folded IDs. Save display offsets
// separately, alongside the viewport, never in the conversation graph.
function saved(): State {
  const state: State = { ids: [], auto: codexView, shifts: noShifts, animate: false }
  try {
    const items = JSON.parse(localStorage.getItem('xutu.foldedMaps') || '[]')
    if (Array.isArray(items)) state.ids = items.filter((id) => typeof id === 'string')
    if (!codexView) return state
    const layout = JSON.parse(localStorage.getItem(layoutKey) || 'null')
    state.auto = layout?.auto !== false
    if (
      state.auto &&
      Array.isArray(layout?.shifts) &&
      JSON.stringify(layout.ids) === JSON.stringify(state.ids)
    ) {
      const shifts = new Map<string, { x: number; y: number }>()
      for (const pair of layout.shifts) {
        if (!Array.isArray(pair)) continue
        const [id, d] = pair
        if (typeof id === 'string' && Number.isFinite(d?.x) && Number.isFinite(d?.y))
          shifts.set(id, { x: d.x, y: d.y })
      }
      state.shifts = shifts
    }
  } catch {
    /* In-memory preferences when storage is unavailable. */
  }
  return state
}
export const mapFolds = create<State>(saved)
function save(state: State) {
  mapFolds.setState(state)
  try {
    const { ids, auto, shifts } = state
    localStorage.setItem('xutu.foldedMaps', JSON.stringify(ids))
    if (codexView)
      localStorage.setItem(layoutKey, JSON.stringify({ ids, auto, shifts: [...shifts] }))
  } catch {
    /* In-memory preferences when storage is unavailable. */
  }
}

export function setMapFold(id: string, folded: boolean, animate = false) {
  setMapFolds([id], folded, animate)
}
export function setMapFolds(projects: string[], folded: boolean, animate = false, keep?: string) {
  const state = mapFolds.getState()
  const next = new Set(state.ids)
  const before = next.size
  for (const id of projects) {
    if (folded) next.add(id)
    else next.delete(id)
  }
  if (next.size === before) return
  const ids = [...next]
  const anchor = keep || (projects.length === 1 ? projects[0] : undefined)
  const shifts = state.auto
    ? foldLayout(useFlowStore.getState().nodes, ids, anchor, state.shifts)
    : noShifts
  save({ ...state, ids, shifts, animate })
}

export function setAutoFoldLayout(auto: boolean, anchor: string) {
  const state = mapFolds.getState()
  const shifts = auto ? foldLayout(useFlowStore.getState().nodes, state.ids, anchor) : noShifts
  save({ ...state, auto, shifts, animate: false })
}

export function showFoldSet(ids: string[], anchor: string, restore?: Shifts) {
  const state = mapFolds.getState()
  if (!restore && ids.length === state.ids.length && ids.every((id) => state.ids.includes(id)))
    return
  const shifts = state.auto
    ? (restore ?? foldLayout(useFlowStore.getState().nodes, ids, anchor, state.shifts))
    : noShifts
  save({ ...state, ids, shifts, animate: true })
}

export function makeRoomForArrivals(previous: ChatNode[], anchor: string) {
  const { auto, ids, shifts } = mapFolds.getState()
  if (auto && arrivalOverlaps(previous, useFlowStore.getState().nodes, ids, shifts))
    refreshFoldLayout(anchor)
}

// Explicit arrangement changes the underlying positions. An undo can use
// the previous projection if the user has not changed the folds since.
export function refreshFoldLayout(anchor?: string, restore?: Shifts) {
  const state = mapFolds.getState()
  if (!state.auto) return
  const shifts =
    restore ?? foldLayout(useFlowStore.getState().nodes, state.ids, anchor, state.shifts)
  save({ ...state, shifts, animate: false })
}

// On upgrade anchor the current project while closing previously empty space.
export function initializeFoldLayout(anchor: string) {
  const { ids, auto, shifts } = mapFolds.getState()
  if (!auto || !ids.length || shifts.size) return
  const nodes = useFlowStore.getState().nodes
  if (nodes.some((n) => isRoot(n) && ids.includes(owner(n)))) refreshFoldLayout(anchor)
}
