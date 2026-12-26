import type { ChatNode, TopicEdge } from '../types/flow'
import { calculateAutoLayoutPositions } from './nodeLayout'
import { owner, isRoot, isMemory } from './projectGraph'

type Point = { x: number; y: number }
const w = 260,
  h = 148
export const colStep = 352,
  rowStep = 202
const gapX = 136,
  gapY = 122
type Group = { root: ChatNode; points: Map<string, Point>; width: number; height: number }
export type Movement = { before: Point; after: Point }
export type PositionChanges = Map<string, Movement>
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y

function groupLayout(root: ChatNode, nodes: ChatNode[], edges: TopicEdge[]): Group {
  const wired = new Set<string>()
  for (const e of edges)
    if (e.source !== root.id) {
      wired.add(e.source)
      wired.add(e.target)
    }
  // Only collateral, independent leaves can wrap across rows. A real chain
  // always runs left to right, including merges, memory inputs and paused edges.
  const leaves = nodes.filter((n) => n !== root && !wired.has(n.id))
  const compact = leaves.length >= 6
  const graph = compact ? nodes.filter((n) => n === root || wired.has(n.id)) : nodes
  const points = new Map<string, Point>()
  let bottom = 0,
    width = 0
  function place(n: ChatNode, x: number, y: number) {
    points.set(n.id, { x, y })
    width = Math.max(width, x + w)
    bottom = Math.max(bottom, y + h)
  }
  if (graph.length > 1) {
    // Seed with stable board order, never with a previous layout's geometry.
    const ordered = graph.map((n, i) => ({
      ...n,
      style: { width: w, height: h },
      position: { x: 0, y: n === root ? -rowStep : i * rowStep },
    }))
    const positions = calculateAutoLayoutPositions(ordered, edges, {
      horizontalGap: colStep - w,
      verticalGap: rowStep - h,
      componentGap: rowStep - h,
    })
    for (const n of graph) place(n, positions[n.id].x, positions[n.id].y)
  } else if (!compact) place(root, 0, 0)
  if (compact) {
    const cols = Math.ceil(Math.sqrt(leaves.length * 0.84))
    const rows = Math.ceil(leaves.length / cols)
    const start = bottom ? bottom + rowStep - h + 34 : 0
    if (!points.has(root.id)) place(root, 0, ((rows - 1) * rowStep) / 2)
    const ordered = leaves
      .slice()
      .sort(
        (a, b) =>
          Number(isMemory(a)) - Number(isMemory(b)) ||
          (b.data.catalog?.updatedAt ?? 0) - (a.data.catalog?.updatedAt ?? 0),
      )
    for (const [i, n] of ordered.entries()) {
      place(n, colStep * (1 + (i % cols)), start + rowStep * Math.floor(i / cols))
    }
  }
  return { root, points, width, height: bottom }
}

// Project arrows run down the canvas. Keep the session chains within each
// project horizontal and pack unrelated components independently as before.
function projectStacks(groups: Group[], links: TopicEdge[]) {
  if (!links.length) return groups
  const byRoot = new Map(groups.map((g) => [g.root.id, g]))
  const neighbors = new Map(groups.map((g) => [g, new Set<Group>()]))
  const next = new Map(groups.map((g) => [g, new Set<Group>()]))
  const incoming = new Map(groups.map((g) => [g, 0]))
  for (const link of links) {
    const a = byRoot.get(link.source),
      b = byRoot.get(link.target)
    if (!a || !b || next.get(a)!.has(b)) continue
    neighbors.get(a)!.add(b)
    neighbors.get(b)!.add(a)
    next.get(a)!.add(b)
    incoming.set(b, incoming.get(b)! + 1)
  }
  const seen = new Set<Group>()
  const stacks: Group[] = []
  for (const first of groups) {
    if (seen.has(first)) continue
    const component = new Set([first])
    for (const g of component) {
      seen.add(g)
      for (const adjacent of neighbors.get(g)!) component.add(adjacent)
    }
    if (component.size === 1) {
      stacks.push(first)
      continue
    }
    let row = [...component].filter((g) => !incoming.get(g))
    const stack: Group = { root: first.root, points: new Map(), width: 0, height: 0 }
    let count = 0
    while (row.length) {
      const below: Group[] = []
      const top = count ? stack.height + gapY : 0
      let x = 0
      for (const g of row) {
        count++
        for (const [id, p] of g.points) stack.points.set(id, { x: x + p.x, y: top + p.y })
        stack.height = Math.max(stack.height, top + g.height)
        stack.width = Math.max(stack.width, x + g.width)
        x += g.width + gapX
        for (const child of next.get(g)!) {
          const pending = incoming.get(child)! - 1
          incoming.set(child, pending)
          if (!pending) below.push(child)
        }
      }
      row = below
    }
    if (count === component.size) stacks.push(stack)
    else stacks.push(...component)
  }
  return stacks
}

// Pack the biggest groups first into rows with a width close to a desktop
// aspect ratio. Reserve hidden cards too, so expansion cannot cause collisions.
function pack(groups: Group[]) {
  const total = groups.reduce((sum, g) => sum + (g.width + gapX) * (g.height + gapY), 0)
  const limit = Math.max(Math.sqrt(total * 1.55), ...groups.map((g) => g.width + gapX))
  const shelves: { x: number; y: number; height: number }[] = []
  let bottom = 0
  const origins = new Map<Group, Point>()
  for (const g of groups.slice().sort((a, b) => b.height - a.height || b.width - a.width)) {
    let shelf = shelves.find((s) => s.x + g.width + gapX <= limit)
    if (!shelf) {
      shelf = { x: 0, y: bottom, height: g.height }
      shelves.push(shelf)
      bottom += g.height + gapY
    }
    origins.set(g, { x: shelf.x, y: shelf.y + (shelf.height - g.height) / 2 })
    shelf.x += g.width + gapX
  }
  return origins
}

// For a single project, leave every other node exactly where the user put it.
// Search nearby gaps first instead of appending a small group below a huge map.
function nearRoot(g: Group, others: ChatNode[]): Point {
  const root = g.points.get(g.root.id)!
  const start = { x: g.root.position.x - root.x, y: g.root.position.y - root.y }
  const xs = new Set([start.x])
  for (const { position: p } of others) {
    xs.add(p.x + w + gapX)
    xs.add(p.x - g.width - gapX)
  }
  let best = start,
    score = Infinity
  const sorted = others.map((n) => n.position).sort((a, b) => a.y - b.y)
  for (const x of [...xs].sort((a, b) => Math.abs(a - start.x) - Math.abs(b - start.x))) {
    if ((x - start.x) ** 2 >= score) break
    let lower = -Infinity
    function consider(y: number) {
      const distance = (x - start.x) ** 2 + (y - start.y) ** 2
      if (distance < score) {
        best = { x, y }
        score = distance
      }
    }
    for (const p of sorted) {
      if (p.x + w + 56 <= x || p.x >= x + g.width + 56) continue
      const upper = p.y - g.height - 64
      if (lower <= upper) consider(Math.max(lower, Math.min(start.y, upper)))
      lower = p.y + h + 64
    }
    consider(Math.max(lower, start.y))
  }
  return best
}

export function planArrangement(
  nodes: ChatNode[],
  edges: TopicEdge[],
  only?: string,
): PositionChanges {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const members = new Map<string, ChatNode[]>(),
    wires = new Map<string, TopicEdge[]>()
  for (const n of nodes) {
    const id = owner(n)
    if (only !== undefined && id !== only) continue
    if (!members.has(id)) {
      members.set(id, [])
      wires.set(id, [])
    }
    members.get(id)!.push(n)
  }
  const links: TopicEdge[] = []
  const joined = new Set<string>()
  for (const e of edges) {
    const a = byId.get(e.source),
      b = byId.get(e.target)
    if (a && b && owner(a) === owner(b)) wires.get(owner(a))?.push(e)
    else if (isRoot(a) && isRoot(b)) {
      links.push(e)
      joined.add(e.source)
      joined.add(e.target)
    }
  }
  const layouts: Group[] = []
  for (const [id, rows] of members) {
    const root = rows.find(isRoot)
    if (!root) continue
    const g = groupLayout(root, rows, wires.get(id)!)
    // An independent memory would normally share the first column.
    // Leave that lane clear for the arrows between project cards.
    if (joined.has(root.id) && [...g.points].some(([key, p]) => key !== root.id && p.x < w)) {
      for (const [key, point] of g.points) if (key !== root.id) point.x += colStep
      g.width += colStep
    }
    layouts.push(g)
  }
  const groups = only === undefined ? projectStacks(layouts, links) : layouts
  const origins = pack(groups)
  const changes: PositionChanges = new Map()
  for (const g of groups) {
    const base =
      only === undefined
        ? origins.get(g)!
        : nearRoot(
            g,
            nodes.filter((n) => owner(n) !== only),
          )
    for (const [id, p] of g.points) {
      const before = byId.get(id)!.position
      const after = { x: p.x + base.x, y: p.y + base.y }
      if (!same(before, after)) changes.set(id, { before: { ...before }, after })
    }
  }
  return changes
}

// Reconcile just the coordinates. Sync, drafts, deletions and later manual
// moves are independent changes, none of which an undo should roll back.
export function applyPositions(
  nodes: ChatNode[],
  changes: PositionChanges,
  undo = false,
): ChatNode[] {
  return nodes.map((n) => {
    const pair = changes.get(n.id)
    if (!pair || !same(n.position, undo ? pair.after : pair.before)) return n
    return { ...n, position: { ...(undo ? pair.before : pair.after) } }
  })
}

// A long edge into a wrapped row runs through its upper gutter. Leave both
// ports and the last segment clear for hit testing and drag-to-insert.
export function gridWire(sx: number, sy: number, tx: number, ty: number): [string, number, number] {
  const a = sx + 38,
    b = tx - 30,
    y = ty - rowStep / 2,
    sign = Math.sign(y - sy)
  const r = Math.min(9, Math.abs(y - sy) / 2)
  const first =
    sign === 0
      ? 'H' + (a + 9)
      : 'H' +
        (a - r) +
        ' Q' +
        a +
        ' ' +
        sy +
        ' ' +
        a +
        ' ' +
        (sy + sign * r) +
        ' V' +
        (y - sign * r) +
        ' Q' +
        a +
        ' ' +
        y +
        ' ' +
        (a + r) +
        ' ' +
        y
  const path =
    'M' +
    sx +
    ' ' +
    sy +
    ' ' +
    first +
    ' H' +
    (b - 9) +
    ' Q' +
    b +
    ' ' +
    y +
    ' ' +
    b +
    ' ' +
    (y + 9) +
    ' V' +
    (ty - 9) +
    ' Q' +
    b +
    ' ' +
    ty +
    ' ' +
    (b + 9) +
    ' ' +
    ty +
    ' H' +
    tx
  return [path, (a + b) / 2, y]
}
