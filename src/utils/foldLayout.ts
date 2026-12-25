import type { ChatNode } from '../types/flow'
import { bounds, isRoot, owner } from './projectGraph'

type Point = { x: number; y: number }
type Box = ReturnType<typeof bounds>
export type Shifts = ReadonlyMap<string, Point>
type Group = { id: string; full: Box; visible: Box; cards: ChatNode[] }
type Axis = 'x' | 'y'
type Layout = { width: number; height: number; place: (x: number, y: number) => void }
const gapX = 104,
  gapY = 78

function groupsOf(nodes: ChatNode[], folded: Set<string>) {
  const members = new Map<string, ChatNode[]>()
  for (const node of nodes) {
    const id = owner(node)
    if (!members.has(id)) members.set(id, [])
    members.get(id)!.push(node)
  }
  const groups: Group[] = []
  for (const [id, cards] of members) {
    const root = cards.find(isRoot)
    if (!root) continue
    const full = bounds(cards)
    const visible = folded.has(id) ? bounds([root]) : full
    groups.push({ id, full, visible, cards })
  }
  return groups
}

const start = (b: Box, axis: Axis) => (axis === 'x' ? b.left : b.top)
const end = (b: Box, axis: Axis) => (axis === 'x' ? b.right : b.bottom)
const middle = (b: Box, axis: Axis) => (start(b, axis) + end(b, axis)) / 2

// Recover rows/columns from the *unfolded* layout. Keeping these cuts fixed
// stops neighbours swapping places when a single project changes size.
function bands(groups: Group[], axis: Axis) {
  const ordered = [...groups].sort((a, b) => start(a.full, axis) - start(b.full, axis))
  const result: Group[][] = []
  let edge = -Infinity
  for (const g of ordered) {
    if (start(g.full, axis) >= edge) result.push([])
    result[result.length - 1].push(g)
    edge = Math.max(edge, end(g.full, axis))
  }
  return result
}

function spread(groups: Group[], axis: Axis) {
  const centers = groups.map((g) => middle(g.full, axis))
  return (Math.max(...centers) - Math.min(...centers)) / (axis === 'x' ? 260 : 148)
}

function split(groups: Group[], depth: number): [Axis, Group[][]] {
  const xs = bands(groups, 'x'),
    ys = bands(groups, 'y')
  const wider = spread(groups, 'x') >= spread(groups, 'y')
  if (depth < 22) {
    if (
      xs.length > 1 &&
      (ys.length === 1 || xs.length < ys.length || (xs.length === ys.length && wider))
    )
      return ['x', xs]
    if (ys.length > 1) return ['y', ys]
  }
  // Hand-drawn groups may interleave on both axes. Bisect their centres
  // instead of moving individual cards or repeatedly pushing colliders.
  const axis = wider ? 'x' : 'y'
  const sorted = [...groups].sort((a, b) => middle(a.full, axis) - middle(b.full, axis))
  const half = Math.ceil(sorted.length / 2)
  return [axis, [sorted.slice(0, half), sorted.slice(half)]]
}

function compact(groups: Group[], out: Map<string, Point>, depth = 0): Layout {
  if (groups.length === 1) {
    const { id, visible: b } = groups[0]
    return {
      width: b.right - b.left,
      height: b.bottom - b.top,
      place(x, y) {
        out.set(id, { x: x - b.left, y: y - b.top })
      },
    }
  }
  const [axis, parts] = split(groups, depth)
  const rows = parts.map((part) => compact(part, out, depth + 1))
  const across = axis === 'x'
  const width = across
    ? rows.reduce((s, r) => s + r.width + gapX, -gapX)
    : Math.max(...rows.map((r) => r.width))
  const height = across
    ? Math.max(...rows.map((r) => r.height))
    : rows.reduce((s, r) => s + r.height + gapY, -gapY)
  // Align a shelf of centred roots. For long vertical stacks, keep the
  // leading edges together so one tall column never strands its neighbours.
  const center = across && spread(groups, 'y') < 0.5
  return {
    width,
    height,
    place(x, y) {
      for (const r of rows) {
        r.place(x, center ? y + (height - r.height) / 2 : y)
        if (across) x += r.width + gapX
        else y += r.height + gapY
      }
    },
  }
}

// Moving a collapsed group can put a hidden session under a card from
// another project. Restore the exact hand layout when it is safe to do so.
function collides(groups: Group[]) {
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i]
    for (let j = 0; j < i; j++) {
      const b = groups[j]
      if (
        a.full.left >= b.full.right ||
        b.full.left >= a.full.right ||
        a.full.top >= b.full.bottom ||
        b.full.top >= a.full.bottom
      )
        continue
      if (
        a.cards.some((n) =>
          b.cards.some(
            (m) =>
              Math.abs(n.position.x - m.position.x) < 260 &&
              Math.abs(n.position.y - m.position.y) < 148,
          ),
        )
      )
        return true
    }
  }
  return false
}

// Shifts exist only on the canvas. The graph, exports and undo receipts
// always refer to the user's own coordinates.
export function foldLayout(
  nodes: ChatNode[],
  ids: string[],
  anchor?: string,
  previous?: Shifts,
): Shifts {
  const shifts = new Map<string, Point>()
  const folded = new Set(ids)
  const groups = groupsOf(nodes, folded)
  if (groups.length < 2) return shifts
  if (groups.some((g) => folded.has(g.id)) || collides(groups)) {
    const box = bounds(nodes)
    compact(groups, shifts).place(box.left, box.top)
  }
  if (anchor && groups.some((g) => g.id === anchor)) {
    const now = shifts.get(anchor)
    const old = previous?.get(anchor)
    const dx = (old?.x ?? 0) - (now?.x ?? 0),
      dy = (old?.y ?? 0) - (now?.y ?? 0)
    if (dx || dy)
      for (const { id } of groups) {
        const p = shifts.get(id)
        shifts.set(id, { x: (p?.x ?? 0) + dx, y: (p?.y ?? 0) + dy })
      }
  }
  for (const [id, p] of shifts) if (!p.x && !p.y) shifts.delete(id)
  return shifts
}

export function unproject(point: Point, project: string, shifts: Shifts): Point {
  const d = shifts.get(project)
  return d ? { x: point.x - d.x, y: point.y - d.y } : point
}

export function shiftNodes(nodes: ChatNode[], shifts: Shifts, reverse = false): ChatNode[] {
  if (!shifts.size) return nodes
  const k = reverse ? -1 : 1
  return nodes.map((n) => {
    const d = shifts.get(owner(n))
    if (!d) return n
    return { ...n, position: { x: n.position.x + k * d.x, y: n.position.y + k * d.y } }
  })
}

// A conversation discovered in the background can be clear in the stored
// layout, yet land on a neighbour that has moved into an empty space.
export function arrivalOverlaps(
  previous: ChatNode[],
  nodes: ChatNode[],
  ids: string[],
  shifts: Shifts,
) {
  if (!shifts.size || nodes.length <= previous.length) return false
  const old = new Set(previous.map((n) => n.id))
  const folded = new Set(ids)
  const visible = nodes.filter((n) => isRoot(n) || !folded.has(owner(n)))
  if (visible.every((n) => old.has(n.id))) return false
  const shown = shiftNodes(visible, shifts)
  return shown.some(
    (n) =>
      !old.has(n.id) &&
      shown.some(
        (m) =>
          owner(m) !== owner(n) &&
          Math.abs(m.position.x - n.position.x) < 276 &&
          Math.abs(m.position.y - n.position.y) < 164,
      ),
  )
}

// Express visible obstacles in a single project's coordinate system so
// that a right-click in empty space really creates a card at that point.
export function placementNodes(nodes: ChatNode[], project: string, ids: string[], shifts: Shifts) {
  if (!shifts.size) return nodes
  const hidden = new Set(ids)
  return nodes
    .filter((n) => owner(n) === project || isRoot(n) || !hidden.has(owner(n)))
    .map((n) => {
      const d = shifts.get(owner(n))
      if (owner(n) === project) return n
      return {
        ...n,
        position: unproject(
          { x: n.position.x + (d?.x ?? 0), y: n.position.y + (d?.y ?? 0) },
          project,
          shifts,
        ),
      }
    })
}
