import type { Viewport } from '@xyflow/react'
import type { ChatNode } from '../types/flow'
import { isRoot, owner } from './projectGraph'

export type Place = {
  project: string
  anchor: string
  x: number
  y: number
  zoom: number
  expanded: string[]
  directory: string[]
  preview: [number, number, number, number, boolean][]
}
export type Bookmark = Place & { key: string; name: string }
type Box = { width: number; height: number }
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const onMap = (n: ChatNode, open: Set<string>) => isRoot(n) || open.has(owner(n))

// Attach the view to the nearest visible card. Relative coordinates keep
// the same landmark after a resize or a subsequent manual arrangement.
export function capturePlace(
  nodes: ChatNode[],
  project: string,
  expanded: string[],
  directory: string[],
  viewport: Viewport,
  area: Box,
): Place | undefined {
  const open = new Set(expanded)
  const { width: w, height: h } = area
  const { zoom: z } = viewport
  if (!w || !h) return
  const x = (w / 2 - viewport.x) / z,
    y = (h / 2 - viewport.y) / z
  let anchor: ChatNode | undefined,
    nearest = Infinity
  const preview: Place['preview'] = []
  for (const n of nodes) {
    if (!onMap(n, open)) continue
    const d = Math.hypot(n.position.x + 130 - x, n.position.y + 74 - y)
    if (d < nearest) {
      anchor = n
      nearest = d
    }
    const l = n.position.x * z + viewport.x,
      t = n.position.y * z + viewport.y
    if (l < w && t < h && l + 260 * z > 0 && t + 148 * z > 0 && preview.length < 64)
      preview.push([
        clamp(l / w),
        clamp(t / h),
        clamp((l + 260 * z) / w),
        clamp((t + 148 * z) / h),
        owner(n) === project,
      ])
  }
  if (!anchor) return
  return {
    project,
    anchor: anchor.id,
    x: x - anchor.position.x,
    y: y - anchor.position.y,
    zoom: z,
    expanded,
    directory,
    preview,
  }
}

export function placeCamera(place: Place, nodes: ChatNode[], area: Box): Viewport | undefined {
  const open = new Set(place.expanded)
  const target = nodes.find((n) => n.id === place.anchor && onMap(n, open))
  const base =
    target ?? nodes.find((n) => isRoot(n) && owner(n) === place.project) ?? nodes.find(isRoot)
  if (!base) return
  const zoom = target ? place.zoom : Math.max(0.65, place.zoom)
  return {
    zoom,
    x: area.width / 2 - (base.position.x + (target ? place.x : 130)) * zoom,
    y: area.height / 2 - (base.position.y + (target ? place.y : 74)) * zoom,
  }
}
export function validBookmark(value: unknown): value is Bookmark {
  if (!value || typeof value !== 'object') return false
  const b = value as Bookmark
  return (
    [b.key, b.name, b.anchor, b.project].every((s) => typeof s === 'string' && s.length > 0) &&
    [b.x, b.y, b.zoom].every(Number.isFinite) &&
    b.zoom >= 0.06 &&
    b.zoom <= 2.4 &&
    [b.expanded, b.directory].every(
      (a) => Array.isArray(a) && a.every((s) => typeof s === 'string'),
    ) &&
    Array.isArray(b.preview) &&
    b.preview.length <= 64 &&
    b.preview.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 5 &&
        p.slice(0, 4).every((v) => typeof v === 'number' && v >= 0 && v <= 1) &&
        typeof p[4] === 'boolean',
    )
  )
}
