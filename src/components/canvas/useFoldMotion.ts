import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { noShifts } from '../../folds'
import { motion, play } from '../../codexMotion'
import type { Shifts } from '../../utils/foldLayout'
import type { ChatNode, TopicEdge } from '../../types/flow'
import { owner } from '../../utils/projectGraph'

// On large maps, repeatedly reconciling every node and SVG route costs
// more than a frame. Translate the already rendered groups together.
function slideGroups(
  box: HTMLDivElement,
  nodes: ChatNode[],
  edges: TopicEdge[],
  distances: Shifts,
) {
  const running: Animation[] = []
  const frame = requestAnimationFrame(() => {
    if (!box.isConnected) return
    const groups = new Map(nodes.map((n) => [n.id, owner(n)]))
    const links = new Map(edges.map((e) => [e.id, e]))
    function move(el: Element, id: string) {
      const d = distances.get(id)
      if (!d) return
      const a = play(el, [{ translate: d.x + 'px ' + d.y + 'px' }, { translate: '0 0' }], 215)
      if (a) running.push(a)
    }
    for (const card of box.querySelectorAll<HTMLElement>('.react-flow__node')) {
      move(card, groups.get(card.dataset.id!)!)
    }
    // React Flow draws the mini-map in the order of the visible nodes.
    box.querySelectorAll('.react-flow__minimap-node').forEach((el, i) => move(el, owner(nodes[i])))
    for (const line of box.querySelectorAll<HTMLElement>('.react-flow__edge,[data-edge-key]')) {
      const e = links.get(line.dataset.edgeKey ?? line.dataset.id!)
      if (!e) continue
      const source = groups.get(e.source)!,
        target = groups.get(e.target)!
      if (source === target) move(line, source)
      else if (distances.has(source) || distances.has(target)) {
        // A cross-project curve changes shape as well as position.
        const a = play(line, [{ opacity: 0 }, { opacity: 1 }], 145, 90)
        if (a) running.push(a)
      }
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
    window.removeEventListener('pointerdown', stop, true)
    running.length = 0
  }
  function stop() {
    cancelAnimationFrame(frame)
    for (const a of running) a.cancel()
    release()
  }
  window.addEventListener('pointerdown', stop, true)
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
) {
  const { reduce, system } = motion()
  const current = useRef(target)
  const [delta, setDelta] = useState<Shifts>(noShifts)
  useLayoutEffect(() => {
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
      return slideGroups(box.current, nodes, edges, distances)
    }
    let frame = 0
    const started = performance.now()
    function draw(now: number) {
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
      window.removeEventListener('pointerdown', stop, true)
    }
    function stop() {
      cancel()
      finish()
    }
    window.addEventListener('pointerdown', stop, true)
    draw(started)
    return cancel
  }, [target, animate, reduce, system])
  return delta
}
