import { create } from 'zustand'
import { codexView } from './host'
import { validBookmark, type Bookmark, type Place } from './utils/canvasPlace'
import type { Shifts } from './utils/foldLayout'
import type { ChatNode } from './types/flow'
import { owner } from './utils/projectGraph'

const key = 'xutu.codex.views.v1'
function load() {
  if (codexView)
    try {
      const rows = JSON.parse(localStorage.getItem(key) || '[]')
      if (Array.isArray(rows)) return rows.filter(validBookmark) as Bookmark[]
    } catch {
      /* No durable storage. */
    }
  return []
}
// Keep one transient return point. Never attach node data or messages to
// it. Reuse exact offsets only if the user has not edited the geometry.
type ReturnPoint = {
  place: Place
  shifts?: Shifts
  points: Map<string, { x: number; y: number; project: string }>
}
export function returnPoint(
  place: Place | undefined,
  nodes: ChatNode[],
  shifts?: Shifts,
): ReturnPoint | undefined {
  if (!place) return
  const points = new Map(nodes.map((n) => [n.id, { ...n.position, project: owner(n) }]))
  return { place, shifts, points }
}
export function priorShifts(point: ReturnPoint, nodes: ChatNode[]) {
  if (!point.shifts || nodes.length !== point.points.size) return
  return nodes.every((n) => {
    const old = point.points.get(n.id)
    return old && old.x === n.position.x && old.y === n.position.y && old.project === owner(n)
  })
    ? point.shifts
    : undefined
}
type Places = { saved: Bookmark[]; previous?: ReturnPoint; solo?: string }
export const places = create<Places>(() => ({ saved: load() }))
export function saveBookmarks(saved: Bookmark[]) {
  places.setState({ saved })
  try {
    localStorage.setItem(key, JSON.stringify(saved))
    return true
  } catch {
    return false
  }
}
export function onlyProject(solo: string) {
  places.setState({ solo })
}
