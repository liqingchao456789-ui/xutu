import { useEffect, useRef, type RefObject } from 'react'
import { codexView } from '../../host'
import { duration, play, pulseCard } from '../../codexMotion'
import type { TopicEdge } from '../../types/flow'

// Animate arrivals near the viewport only. Polling the catalog or opening a
// project with hundreds of sessions must not replay an animation per card.
export function useCanvasEffects(
  box: RefObject<HTMLDivElement | null>,
  folds: string[],
  edges: TopicEdge[],
) {
  const previous = useRef({ folds, edges })
  useEffect(() => {
    const before = previous.current
    previous.current = { folds, edges }
    if (!codexView || !duration(1)) return
    const opened = new Set(before.folds.filter((id) => !folds.includes(id)))
    const closed = new Set(folds.filter((id) => !before.folds.includes(id)))
    const oldEdges = new Set(before.edges.map((e) => e.id))
    const added = before.edges === edges ? [] : edges.filter((e) => !oldEdges.has(e.id))
    if (!opened.size && !closed.size && (!added.length || added.length > 3)) return
    const frame = requestAnimationFrame(() => {
      const root = box.current
      if (!root) return
      const b = root.getBoundingClientRect()
      let order = 0
      for (const card of root.querySelectorAll<HTMLElement>('[data-card]')) {
        const project = card.dataset.owner!
        if (!opened.has(project) && !closed.has(project)) continue
        const r = card.getBoundingClientRect()
        if (r.left > b.right || r.top > b.bottom || r.bottom < b.top || r.right < b.left) continue
        if (card.dataset.projectRoot === 'true') {
          play(
            card.querySelector('.project-top>svg'),
            [
              { scale: 0.78, opacity: 0.45 },
              { scale: 1.08, offset: 0.6 },
              { scale: 1, opacity: 1 },
            ],
            220,
          )
        } else if (opened.has(project) && order < 42) {
          play(
            card,
            [
              { opacity: 0, translate: '-13px 0' },
              { opacity: 1, translate: '0 0' },
            ],
            178,
            Math.min(80, order++ * 14),
          )
        }
      }
      if (added.length <= 3)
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
  }, [folds, edges, box])
}
