import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { noShifts } from '../../folds'
import { motion, onCanvasInteraction, play } from '../../codexMotion'
import type { Shifts } from '../../utils/foldLayout'
import type { ChatNode, TopicEdge } from '../../types/flow'
import { owner } from '../../utils/projectGraph'
import { crossesViewport } from '../../utils/cardMotion'

// On large maps, repeatedly reconciling every node and SVG route costs
// more than a frame. Translate the already rendered groups together.
function slideGroups(
  box: HTMLDivElement,
  nodes: ChatNode[],
  edges: TopicEdge[],
  distances: Shifts,
  delay: number,
) {
  const running: Animation[] = []
  // Apply the inverse offset in the same rendering opportunity as the
  // layout update. Deferring by a frame can expose the end position first.
  const input = onCanvasInteraction(stop)
  queueMicrotask(() => {
    if (!box.isConnected || input.signal.aborted) return
    const groups = new Map(nodes.map((n) => [n.id, owner(n)]))
    const links = new Map(edges.map((e) => [e.id, e]))
    const screen = box.getBoundingClientRect()
    const viewport = box.querySelector('.react-flow__viewport')
    const zoom = viewport ? new DOMMatrix(getComputedStyle(viewport).transform).a : 1
    const moves: [Element, string][] = []
    function move(el: Element, id: string, mini = false) {
      const d = distances.get(id)
      if (!d) return
      if (!mini && !crossesViewport(el.getBoundingClientRect(), screen, d.x * zoom, d.y * zoom))
        return
      moves.push([el, d.x + 'px ' + d.y + 'px'])
    }
    for (const card of box.querySelectorAll<HTMLElement>('.react-flow__node')) {
      move(card, groups.get(card.dataset.id!)!)
    }
    // React Flow draws the mini-map in the order of the visible nodes.
    box
      .querySelectorAll('.react-flow__minimap-node')
      .forEach((el, i) => move(el, owner(nodes[i]), true))
    for (const line of box.querySelectorAll<HTMLElement>('.react-flow__edge,[data-edge-key]')) {
      const e = links.get(line.dataset.edgeKey ?? line.dataset.id!)
      if (!e) continue
      const source = groups.get(e.source)!,
        target = groups.get(e.target)!
      if (source === target) move(line, source)
      else if (distances.has(source) || distances.has(target)) {
        // A cross-project curve changes shape as well as position.
        const a = play(line, [{ opacity: 0 }, { opacity: 1 }], 145, 68 + delay)
        if (a) running.push(a)
      }
    }
    // Finish geometry reads before starting translations on visible elements.
    for (const [el, translate] of moves) {
      const a = play(el, [{ translate }, { translate: '0 0' }], 205, delay)
      if (a) running.push(a)
    }
    // Distributed overview labels have screen-space positions of their own.
    const labels = play(
      box.querySelector('.project-labels'),
      [{ opacity: 0.35 }, { opacity: 1 }],
      160,
    )
    if (labels) running.push(labels)
    void Promise.allSettled(running.map((a) => a.finished)).then(release)
  })
  function release() {
    input.abort()
    running.length = 0
  }
  function stop() {
    for (const a of running) a.cancel()
    release()
  }
  return stop
}

// Animate graph coordinates so handles, SVG wires and the mini-map travel
// with the cards. Navigation always uses the final target positions.
export function useFoldMotion(
  target: Shifts,
  animate: boolean,
  box: RefObject<HTMLDivElement | null>,
  nodes: ChatNode[],
  edges: TopicEdge[],
  foldedCount: number,
) {
  const { reduce, system } = motion()
  const current = useRef(target)
  const previousCount = useRef(foldedCount)
  const [delta, setDelta] = useState<Shifts>(noShifts)
  useLayoutEffect(() => {
    // Let the disappearing faces clear the lane before the other projects
    // use it. Expanding projects need the space immediately.
    const delay = foldedCount > previousCount.current ? 82 : 0
    previousCount.current = foldedCount
    const previous = current.current
    const finish = () => {
      current.current = target
      setDelta(noShifts)
    }
    if (previous === target || !animate || reduce || system) {
      finish()
      return
    }
    const distances = new Map<string, { x: number; y: number }>()
    for (const id of new Set([...previous.keys(), ...target.keys()])) {
      const from = previous.get(id),
        to = target.get(id)
      const x = (from?.x ?? 0) - (to?.x ?? 0),
        y = (from?.y ?? 0) - (to?.y ?? 0)
      if (x || y) distances.set(id, { x, y })
    }
    if (!distances.size) {
      finish()
      return
    }
    if (nodes.length > 90 && box.current) {
      finish()
      return slideGroups(box.current, nodes, edges, distances, delay)
    }
    let frame = 0
    const started = performance.now() + delay
    function draw(now: number) {
      if (now < started && frame) {
        frame = requestAnimationFrame(draw)
        return
      }
      const progress = Math.max(0, (now - started) / 188)
      if (progress >= 1) {
        stop()
        return
      }
      const amount = Math.pow(1 - progress, 3)
      const delta = new Map<string, { x: number; y: number }>()
      const actual = new Map(target)
      for (const [id, d] of distances) {
        const x = d.x * amount,
          y = d.y * amount
        const p = target.get(id)
        delta.set(id, { x, y })
        actual.set(id, { x: (p?.x ?? 0) + x, y: (p?.y ?? 0) + y })
      }
      current.current = actual
      setDelta(delta)
      frame = requestAnimationFrame(draw)
    }
    function cancel() {
      cancelAnimationFrame(frame)
      input.abort()
    }
    function stop() {
      cancel()
      finish()
    }
    const input = onCanvasInteraction(stop)
    draw(started)
    return cancel
  }, [target, animate, reduce, system, foldedCount])
  return delta
}
