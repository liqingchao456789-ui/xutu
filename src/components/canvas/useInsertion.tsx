import { useEffect, useRef, useState, type RefObject } from 'react'
import { type OnNodeDrag, useReactFlow, type Viewport, type XYPosition } from '@xyflow/react'
import { GitCommitHorizontal, Undo2, X } from 'lucide-react'
import { useFlowStore } from '../../stores/flowStore'
import { flow, readBoard, size } from '../../project'
import { dialog, names, say, see, show } from '../../view'
import { isMemory, isRoot, owner } from '../../utils/projectGraph'
import { spliceSession } from '../../utils/wiring'
import { placeVisibleInsertion } from '../../utils/insertLayout'
import { mapFolds } from '../../folds'
import { animateArrangement } from '../../codexMotion'
import { shiftNodes, unproject, type Shifts } from '../../utils/foldLayout'
import type { ChatNode, TopicEdge } from '../../types/flow'
import './insertion.css'

type Stroke = { edge: TopicEdge; path: Path2D; rect: DOMRect }
type Gesture = {
  id: string
  position: XYPosition
  projectPositions?: Map<string, XYPosition>
  edges: TopicEdge[]
  strokes: Stroke[]
  pen: CanvasRenderingContext2D
  cancelled: boolean
}
type Preview = { id: string; edge?: TopicEdge; issue?: string }
type Receipt = {
  ids: string[]
  edges: TopicEdge[]
  previous: TopicEdge[]
  before: Map<string, XYPosition>
  after: Map<string, XYPosition>
  camera: Viewport
  adjusted?: Viewport
}

// Record the actual SVG curves once, in graph coordinates. Neither a moving
// card nor the transparent pointer target above a wire affects its geometry.
function paths(box: HTMLElement, id: string, edges: TopicEdge[]) {
  const eligible = new Map(
    edges.filter((e) => e.source !== id && e.target !== id).map((e) => [e.id, e]),
  )
  const strokes: Stroke[] = []
  for (const el of box.querySelectorAll<SVGPathElement>('.react-flow__edge-path')) {
    if (el.closest('.proxy-wire')) continue
    const edge = eligible.get(el.closest('.react-flow__edge')?.getAttribute('data-id') ?? '')
    const d = el.getAttribute('d')
    if (edge && d) strokes.push({ edge, rect: el.getBBox(), path: new Path2D(d) })
  }
  return strokes
}
function nearest(session: Gesture, p: XYPosition, range: number, zoom: number) {
  const { pen, strokes } = session
  const radius = range / zoom
  let best = Infinity,
    runnerUp = Infinity,
    winner: TopicEdge | undefined
  for (const { edge, rect, path } of strokes) {
    if (
      p.x < rect.left - radius ||
      p.x > rect.right + radius ||
      p.y < rect.top - radius ||
      p.y > rect.bottom + radius
    )
      continue
    pen.lineWidth = 2 * radius
    if (!pen.isPointInStroke(path, p.x, p.y)) continue
    // Distance, not DOM stacking order, decides which curve is selected.
    let low = 0,
      high = radius
    for (let k = 0; k < 6; k++) {
      pen.lineWidth = low + high
      if (pen.isPointInStroke(path, p.x, p.y)) high = pen.lineWidth / 2
      else low = pen.lineWidth / 2
    }
    if (high < best) {
      runnerUp = best
      best = high
      winner = edge
    } else runnerUp = Math.min(runnerUp, high)
  }
  return winner && (runnerUp - best) * zoom < 1 ? 'overlap' : winner
}

export function useInsertion(
  box: RefObject<HTMLDivElement | null>,
  edges: TopicEdge[],
  shifts: Shifts,
) {
  const rf = useReactFlow<ChatNode, TopicEdge>()
  const session = useRef<Gesture | null>(null)
  const [candidate, paint] = useState<Preview | null>(null)
  const [moveOnly, setMoveOnly] = useState(false)
  const preview: Preview | null = candidate && moveOnly ? { id: candidate.id } : candidate
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const visible = receipt?.edges === edges && !preview ? receipt : null

  function probe(event: MouseEvent | TouchEvent, node: ChatNode, gesture: Gesture): Preview {
    const { id } = gesture
    if (gesture.cancelled || !box.current) return { id }
    const touch = 'changedTouches' in event
    const p = touch ? event.changedTouches[0] : event
    const bounds = box.current.getBoundingClientRect()
    if (
      !p ||
      p.clientX < bounds.left ||
      p.clientX > bounds.right ||
      p.clientY < bounds.top ||
      p.clientY > bounds.bottom
    )
      return { id }
    const point = rf.screenToFlowPosition({ x: p.clientX, y: p.clientY })
    const zoom = rf.getZoom()
    const hit =
      nearest(gesture, point, touch ? 17 : 12, zoom) ??
      nearest(
        gesture,
        { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 },
        6,
        zoom,
      )
    if (!hit) return { id }
    if (hit === 'overlap') return { id, issue: '多条连线重合，请沿线拖到分开的部分' }
    try {
      spliceSession(readBoard(), hit.id, id)
      return { id, edge: hit }
    } catch (e) {
      return { id, edge: hit, issue: (e as Error).message }
    }
  }
  function restore(g: Gesture) {
    flow().setNodes(
      flow().nodes.map((n) =>
        n.id === g.id || g.projectPositions?.has(n.id)
          ? { ...n, position: g.projectPositions?.get(n.id) ?? g.position, dragging: false }
          : n,
      ),
    )
  }
  useEffect(() => {
    function modifier(e: KeyboardEvent) {
      if (session.current && e.key === 'Alt') setMoveOnly(e.altKey)
    }
    function cancel(e: KeyboardEvent) {
      if (e.key !== 'Escape' || !session.current) return
      session.current.cancelled = true
      paint(null)
      e.stopPropagation()
    }
    function interrupt() {
      if (!session.current) return
      const g = session.current
      session.current = null
      paint(null)
      restore(g)
    }
    function multi(e: TouchEvent) {
      if (e.touches.length > 1) interrupt()
    }
    window.addEventListener('keydown', modifier, true)
    window.addEventListener('keyup', modifier, true)
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('touchstart', multi, true)
    window.addEventListener('blur', interrupt)
    return () => {
      window.removeEventListener('keydown', modifier, true)
      window.removeEventListener('keyup', modifier, true)
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('touchstart', multi, true)
      window.removeEventListener('blur', interrupt)
    }
  }, [])
  const start: OnNodeDrag<ChatNode> = (event, node, group) => {
    if (!box.current || isMemory(node) || group.length !== 1 || see().choosing) return
    const projects = isRoot(node)
    const roots = new Set(
      flow()
        .nodes.filter(isRoot)
        .map((n) => n.id),
    )
    // Use the original endpoints. A collapsed chat link can look exactly
    // like a project arrow, but must never grant access to a whole project.
    const eligible = flow().edges.filter((e) => roots.has(e.target) === projects)
    const strokes = paths(box.current, node.id, eligible)
    if (projects && !strokes.length) return
    const pen = document.createElement('canvas').getContext('2d')
    if (!pen) return
    pen.lineCap = 'round'
    const original = flow().nodes.find((n) => n.id === node.id)!
    const g: Gesture = {
      id: node.id,
      position: { ...original.position },
      strokes,
      projectPositions: projects
        ? new Map(
            flow()
              .nodes.filter((n) => owner(n) === owner(original))
              .map((n) => [n.id, n.position]),
          )
        : undefined,
      edges: flow().edges,
      pen,
      cancelled: false,
    }
    session.current = g
    setMoveOnly(event.altKey)
    paint(probe(event, node, g))
  }
  const move: OnNodeDrag<ChatNode> = (event, node) => {
    const g = session.current
    if (!g || g.id !== node.id || g.cancelled) return
    setMoveOnly(event.altKey)
    const next = probe(event, node, g)
    paint((prev) => (prev && prev.edge === next.edge && prev.issue === next.issue ? prev : next))
  }
  function ensureVisible(nodes: ChatNode[], ids: string[], camera: Viewport) {
    const group = nodes.filter((n) => ids.includes(n.id))
    if (!group.length || !box.current) return
    const x = Math.min(...group.map((n) => n.position.x)),
      y = Math.min(...group.map((n) => n.position.y))
    const width = Math.max(...group.map((n) => n.position.x)) + size.width - x
    const height = Math.max(...group.map((n) => n.position.y)) + size.height - y
    const { clientWidth: w, clientHeight: h } = box.current
    const { zoom: z } = camera
    if (
      x * z + camera.x >= 14 &&
      y * z + camera.y >= 14 &&
      (x + width) * z + camera.x <= w - 14 &&
      (y + height) * z + camera.y <= h - 14
    )
      return
    const zoom = Math.max(0.06, Math.min(z, (w - 62) / width, (h - 85) / height))
    const next = { x: w / 2 - (x + width / 2) * zoom, y: h / 2 - (y + height / 2) * zoom, zoom }
    rf.setViewport(next)
    return next
  }
  const end: OnNodeDrag<ChatNode> = (event, node) => {
    const g = session.current
    session.current = null
    paint(null)
    if (!g || g.id !== node.id) return
    if (g.cancelled || event.type === 'touchcancel') {
      restore(g)
      return
    }
    if (event.altKey) return
    const result = probe(event, node, g)
    if (!result.edge && !result.issue) return
    if (g.edges !== flow().edges || result.issue || !result.edge) {
      restore(g)
      say(result.issue || '连线已变化，请重新拖动')
      return
    }
    const { source, target } = result.edge
    if (g.projectPositions) {
      // No partial rewire or move before the user confirms the new scope.
      restore(g)
      dialog('insert', result.edge.id, node.id)
      return
    }
    const current = readBoard()
    const ids = [source, node.id, target]
    try {
      const next = spliceSession(current, result.edge.id, node.id)
      const projected = shiftNodes(current.nodes, shifts)
      const onMap = placeVisibleInsertion(
        projected,
        source,
        node.id,
        target,
        shifts.size ? mapFolds.getState().ids : [],
      )
      const placed = onMap.map((n, i) =>
        n === projected[i]
          ? current.nodes[i]
          : { ...n, position: unproject(n.position, n.data.projectId ?? '', shifts) },
      )
      const before = new Map(
        current.nodes.map((n) => [n.id, n.id === g.id ? g.position : n.position]),
      )
      const after = new Map(placed.map((n) => [n.id, n.position]))
      const camera = rf.getViewport()
      animateArrangement()
      useFlowStore.setState({ nodes: placed, edges: next.edges })
      show({ selected: '', toast: '', menu: '' })
      const adjusted = ensureVisible(onMap, ids, camera)
      setReceipt({
        before,
        after,
        camera,
        adjusted,
        ids,
        edges: next.edges,
        previous: current.edges,
      })
    } catch (e) {
      restore(g)
      say((e as Error).message)
    }
  }
  function undo() {
    if (!visible || visible.edges !== flow().edges) return
    const { before, after, previous, camera, adjusted } = visible
    const nodes = flow().nodes.map((n) => {
      const a = after.get(n.id),
        b = before.get(n.id)
      return b && n.position.x === a?.x && n.position.y === a.y ? { ...n, position: b } : n
    })
    animateArrangement()
    useFlowStore.setState({ nodes, edges: previous })
    const v = rf.getViewport()
    if (
      adjusted &&
      Math.abs(v.x - adjusted.x) < 1 &&
      Math.abs(v.y - adjusted.y) < 1 &&
      Math.abs(v.zoom - adjusted.zoom) < 0.005
    )
      rf.setViewport(camera)
    setReceipt(null)
    say('已恢复插入前的连线和位置')
  }
  const target = preview?.edge
  const feedback = preview ? (
    <div
      role="status"
      className={
        'link-hint' +
        (target || preview.issue ? ' splice-hint' : '') +
        (preview.issue ? ' warning' : '')
      }
    >
      {preview.issue ? (
        <b>{preview.issue}</b>
      ) : target ? (
        <>
          <span>{names(target.source)}</span> → <span>{names(preview.id)}</span> →{' '}
          <span>{names(target.target)}</span>
          <b>{session.current?.projectPositions ? '松开确认插入项目' : '松开插入'}</b>
        </>
      ) : moveOnly ? (
        '只移动卡片，保留所有连线'
      ) : session.current?.projectPositions ? (
        '拖到项目连线上插入 · 按住 Option 或 Alt 只移动'
      ) : (
        '拖到连线上插入 · 按住 Option 或 Alt 只移动'
      )}
    </div>
  ) : visible ? (
    <div className="splice-notice" role="status">
      <GitCommitHorizontal size={17} />
      <span>已插入「{names(visible.ids[1])}」</span>
      <button onClick={undo}>
        <Undo2 size={14} />
        撤销插入
      </button>
      <button className="icon" title="关闭插入提示" onClick={() => setReceipt(null)}>
        <X size={14} />
      </button>
    </div>
  ) : null
  return {
    events: { onNodeDragStart: start, onNodeDrag: move, onNodeDragStop: end },
    preview,
    feedback,
    chain: visible?.ids,
  }
}
