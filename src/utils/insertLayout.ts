import type { ChatNode } from '../types/flow'
import { isRoot, owner } from './projectGraph'

// Hidden conversations cannot block an insertion. When their project
// header is pushed along, its contents follow it by the very same amount.
export function placeVisibleInsertion(
  nodes: ChatNode[],
  source: string,
  middle: string,
  target: string,
  folded: string[],
) {
  if (!folded.length) return placeInsertion(nodes, source, middle, target)
  const hidden = new Set(folded)
  const visible = nodes.filter((n) => isRoot(n) || !hidden.has(owner(n)))
  const changed = new Map<string, ChatNode>()
  const movedRoots = new Map<string, { x: number; y: number }>()
  placeInsertion(visible, source, middle, target).forEach((n, i) => {
    const before = visible[i]
    if (n === before) return
    changed.set(n.id, n)
    if (isRoot(n) && hidden.has(owner(n)))
      movedRoots.set(owner(n), {
        x: n.position.x - before.position.x,
        y: n.position.y - before.position.y,
      })
  })
  return nodes.map((n) => {
    const next = changed.get(n.id)
    if (next) return next
    const d = movedRoots.get(owner(n))
    return d ? { ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } } : n
  })
}

/** Return the closest free coordinate outside the open obstacle intervals. */
function nearest(ideal: number, obstacles: [number, number][], low = -Infinity, high = Infinity) {
  let best: number | undefined
  function consider(end: number) {
    if (low > end) return
    const candidate = Math.max(low, Math.min(ideal, end))
    if (best === undefined || Math.abs(ideal - candidate) <= Math.abs(ideal - best))
      best = candidate
  }
  for (const [start, end] of obstacles.sort((a, b) => a[0] - b[0])) {
    consider(Math.min(start, high))
    low = Math.max(low, end)
  }
  consider(high)
  return best
}

/** Make space for A → B → C without re-laying out the rest of the canvas. */
export function placeInsertion(
  nodes: ChatNode[],
  source: string,
  middle: string,
  target: string,
): ChatNode[] {
  const a = nodes.find((n) => n.id === source)
  const b = nodes.find((n) => n.id === middle)
  const c = nodes.find((n) => n.id === target)
  if (!a || !b || !c || new Set([source, middle, target]).size !== 3) return nodes

  // Rotate/reflect local coordinates so the target always lies ahead.
  const dx = Math.abs(c.position.x - a.position.x)
  const dy = Math.abs(c.position.y - a.position.y)
  const vertical = dy > dx || (dx < 260 && dy >= 148)
  const axis = vertical ? 'y' : 'x'
  const cross = vertical ? 'x' : 'y'
  const direction = c.position[axis] < a.position[axis] ? -1 : 1
  const length = vertical ? 148 : 260
  const breadth = vertical ? 260 : 148
  const u = (n: ChatNode) => direction * n.position[axis]
  const v = (n: ChatNode) => n.position[cross]
  const others = nodes.filter((n) => n !== a && n !== b && n !== c)

  const clearance = 20
  const gap = u(c) - u(a) - length
  const pushed = new Set<ChatNode>()
  let shift = 0
  if (gap < length + 2 * clearance) {
    // Preserve ordinary row spacing. For a nearly sufficient gap just widen
    // it enough for the handles. Move only cards hit by the growing row.
    const pad = gap < clearance ? (vertical ? 52 : 100) : gap <= length / 2 ? gap : clearance
    shift = length + 2 * pad - gap
    pushed.add(c)
    for (const current of pushed) {
      for (const n of others) {
        const ahead = u(n) - u(current)
        if (
          ahead > 0 &&
          ahead < shift + length + clearance &&
          Math.abs(v(n) - v(current)) < breadth + clearance
        ) {
          pushed.add(n)
        }
      }
    }
  }

  const start = (n: ChatNode) => u(n) + (pushed.has(n) ? shift : 0)
  const center = (u(a) + start(c)) / 2
  const row = (v(a) + v(c)) / 2
  const step = length + clearance
  const lane = breadth + clearance
  // Prefer a clear slot along the line. When a third card occupies that
  // slot, put only B on the nearest free parallel lane.
  const x = nearest(
    center,
    others
      .filter((n) => Math.abs(v(n) - row) < lane)
      .map((n) => [start(n) - step, start(n) + step]),
    u(a) + step,
    start(c) - step,
  )
  const y =
    x !== undefined
      ? row
      : nearest(
          row,
          others
            .filter((n) => Math.abs(start(n) - center) < step)
            .map((n) => [v(n) - lane, v(n) + lane]),
        )!

  return nodes.map((n) => {
    if (n === b) {
      const pos = (x ?? center) * direction
      return { ...n, dragging: false, position: vertical ? { x: y, y: pos } : { x: pos, y } }
    }
    if (!pushed.has(n)) return n
    return { ...n, position: { ...n.position, [axis]: direction * start(n) } }
  })
}
