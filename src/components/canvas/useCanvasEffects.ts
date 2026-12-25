import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { codexView } from '../../host'
import { duration, play, pulseCard } from '../../codexMotion'
import type { TopicEdge } from '../../types/flow'
import { watchDisclosure } from './disclosureMotion'

export function useCanvasEffects(
  box: RefObject<HTMLDivElement | null>,
  edges: TopicEdge[],
  focused: boolean,
) {
  useLayoutEffect(() => {
    if (codexView && !focused && box.current) return watchDisclosure(box.current)
  }, [box, focused])
  const previous = useRef(edges)
  useEffect(() => {
    const before = previous.current
    previous.current = edges
    if (!codexView || before === edges || !duration(1)) return
    const oldEdges = new Set(before.map((e) => e.id))
    const added = edges.filter((e) => !oldEdges.has(e.id))
    if (!added.length || added.length > 3) return
    const frame = requestAnimationFrame(() => {
      const root = box.current
      if (!root) return
      for (const e of added) {
        const path = root.querySelector<SVGPathElement>(
          '.react-flow__edge[data-id="' + CSS.escape(e.id) + '"] .react-flow__edge-path',
        )
        if (!path || e.data?.mode === 'reference' || e.data?.enabled === false) continue
        const length = path.getTotalLength()
        if (!length) continue
        play(
          path,
          [
            { strokeDasharray: length + ' ' + length, strokeDashoffset: length, opacity: 0.38 },
            { strokeDasharray: length + ' ' + length, strokeDashoffset: 0, opacity: 1 },
          ],
          305,
        )
        pulseCard(e.target)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [edges, box])
}
