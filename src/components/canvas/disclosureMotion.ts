import { duration, onCanvasInteraction, play } from '../../codexMotion'
import { mapFolds } from '../../folds'
import { cardTiming, cardTravel } from '../../utils/cardMotion'

const limit = 36
const onScreen = (r: DOMRect, b: DOMRect) =>
  r.width > 0 && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom

// A wire may mount after the node does (React Flow measures its ports).
// Fade only new paths, leaving existing routes and the paused style intact.
function watchWires(box: HTMLElement, signal: AbortSignal) {
  const container = box.querySelector('.react-flow__edges')
  if (!container) return
  const running: Animation[] = []
  const bounds = box.getBoundingClientRect()
  const observer = new MutationObserver((records) => {
    const visible: Element[] = []
    for (const record of records)
      for (const el of record.addedNodes) {
        if (!(el instanceof Element) || running.length + visible.length >= limit * 2) continue
        const path = el.matches('.react-flow__edge-path')
          ? el
          : el.querySelector('.react-flow__edge-path')
        if (!path || !onScreen(path.getBoundingClientRect(), bounds)) continue
        visible.push(path)
      }
    // Starting a fade invalidates style. Measure the whole batch first.
    for (const path of visible) {
      const a = play(path, [{ opacity: 0 }, { opacity: 1 }], 120, 86)
      if (a) running.push(a)
    }
  })
  observer.observe(container, { childList: true, subtree: true })
  signal.addEventListener('abort', () => {
    observer.disconnect()
    for (const a of running) a.cancel()
  })
}

function departingWires(box: HTMLElement, b: DOMRect, ids: Set<string>) {
  const ns = 'http://www.w3.org/2000/svg'
  const lines = document.createElementNS(ns, 'svg')
  for (const path of box.querySelectorAll<SVGPathElement>('.react-flow__edge-path')) {
    if (!ids.has(path.dataset.from!) && !ids.has(path.dataset.to!)) continue
    const matrix = path.getScreenCTM()
    if (!matrix || !onScreen(path.getBoundingClientRect(), b)) continue
    const line = document.createElementNS(ns, 'path')
    line.setAttribute('d', path.getAttribute('d')!)
    line.setAttribute('fill', 'none')
    const { a, b: skewY, c, d, e, f } = matrix
    line.setAttribute(
      'transform',
      'matrix(' + [a, skewY, c, d, e - b.left, f - b.top].join(' ') + ')',
    )
    line.style.stroke = path.style.stroke
    line.style.strokeDasharray = path.style.strokeDasharray
    line.style.strokeWidth = path.style.strokeWidth
    const parent = path.closest('.react-flow__edge')
    if (parent) line.style.opacity = getComputedStyle(parent).opacity
    lines.append(line)
    if (lines.childElementCount >= limit * 2) break
  }
  return lines
}

// The graph, tab order and hit targets switch immediately. Only the visible
// faces briefly remain on a non-interactive layer underneath the live graph.
function departingFace(card: HTMLElement, r: DOMRect, b: DOMRect) {
  const slot = document.createElement('div')
  const face = card.cloneNode(true) as HTMLElement
  for (const name of Object.keys(face.dataset)) delete face.dataset[name]
  for (const el of face.querySelectorAll('button,.react-flow__handle,.chosen,.locate-ring'))
    el.remove()
  if (card.dataset.codexCurrent || card.closest('.current')) slot.className = 'current'
  slot.style.left = r.left - b.left + 'px'
  slot.style.top = r.top - b.top + 'px'
  slot.style.width = r.width + 'px'
  slot.style.height = r.height + 'px'
  face.style.width = card.offsetWidth + 'px'
  face.style.height = card.offsetHeight + 'px'
  face.style.transform = 'scale(' + r.width / card.offsetWidth + ')'
  slot.append(face)
  return slot
}

function animateCards(
  box: HTMLElement,
  projects: Set<string>,
  opening: boolean,
  track: (a?: Animation) => void,
) {
  if (!projects.size) return
  const b = box.getBoundingClientRect()
  const roots = new Map<string, DOMRect>()
  for (const root of box.querySelectorAll<HTMLElement>('[data-project-root="true"]')) {
    const id = root.dataset.owner!
    if (!projects.has(id)) continue
    const r = root.getBoundingClientRect()
    roots.set(id, r)
    if (onScreen(r, b))
      track(
        play(
          root.querySelector('.project-top>svg'),
          [
            { scale: 0.8, opacity: 0.5 },
            { scale: 1.07, offset: 0.6 },
            { scale: 1, opacity: 1 },
          ],
          218,
        ),
      )
  }

  const cards = []
  for (const card of box.querySelectorAll<HTMLElement>('[data-project-root="false"]')) {
    const id = card.dataset.owner!
    const root = roots.get(id)
    if (!root) continue
    const rect = card.getBoundingClientRect()
    if (!onScreen(rect, b)) continue
    cards.push({ card, rect, id, ...cardTravel(rect, root) })
  }
  if (!cards.length) return
  const layer = document.createElement('div')
  layer.className = 'fold-departures'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  const groups = new Map<string, typeof cards>()
  const visible = cards.sort((a, b) => a.distance - b.distance).slice(0, limit)
  if (!opening) {
    const lines = departingWires(box, b, new Set(visible.map(({ card }) => card.dataset.card!)))
    if (lines.childElementCount) {
      layer.append(lines)
      track(play(lines, [{ opacity: 1 }, { opacity: 0 }], 108))
    }
  }
  for (const entry of visible) {
    const group = groups.get(entry.id) ?? []
    group.push(entry)
    groups.set(entry.id, group)
  }
  for (const group of groups.values())
    group.forEach(({ card, rect, x, y }, i) => {
      const { delay, ms } = cardTiming(i, group.length, opening)
      if (opening) {
        // Translate the wrapper, preserving React Flow's transform and keeping
        // each port at the correct offset from its node during measurement.
        const zoom = rect.width / card.offsetWidth
        track(
          play(
            card.closest('.react-flow__node'),
            [
              { translate: x / zoom + 'px ' + y / zoom + 'px', opacity: 0 },
              { translate: '0 0', opacity: card.closest('.dimmed') ? 0.67 : 1 },
            ],
            ms,
            delay,
          ),
        )
      } else {
        const slot = departingFace(card, rect, b)
        layer.append(slot)
        track(
          play(
            slot,
            [
              { translate: '0 0', scale: 1, opacity: card.closest('.dimmed') ? 0.67 : 1 },
              { translate: x + 'px ' + y + 'px', scale: 0.93, opacity: 0 },
            ],
            ms,
            delay,
            'cubic-bezier(.28,.1,.46,.94)',
          ),
        )
      }
    })
  // Keep the fading cards above the scenery but below live hit targets.
  if (layer.childElementCount) box.insertBefore(layer, box.querySelector('.react-flow'))
}

export function watchDisclosure(box: HTMLDivElement) {
  let stop = () => {}
  // Zustand notifies before React Flow removes the departing nodes. For the
  // opposite direction wait for its node container to receive the new cards.
  const off = mapFolds.subscribe((next, previous) => {
    stop()
    if (!next.animate || !duration(1) || next.ids === previous.ids) return
    if (box.classList.contains('dense') && box.classList.contains('distant')) return
    const closing = new Set(next.ids.filter((id) => !previous.ids.includes(id)))
    const opening = new Set(previous.ids.filter((id) => !next.ids.includes(id)))
    if (!opening.size && !closing.size) return
    const running: Animation[] = []
    const track = (a?: Animation) => {
      if (a) running.push(a)
    }
    let observer: MutationObserver | undefined
    let frame = 0
    const finish = () => {
      input.abort()
      observer?.disconnect()
      cancelAnimationFrame(frame)
      for (const a of running) a.cancel()
      running.length = 0
      box.querySelector('.fold-departures')?.remove()
      if (stop === finish) stop = () => {}
    }
    stop = finish
    const input = onCanvasInteraction(finish)
    const settle = () => {
      void Promise.allSettled(running.map((a) => a.finished)).then(() => {
        if (stop === finish) finish()
      })
    }
    animateCards(box, closing, false, track)
    const container = box.querySelector('.react-flow__nodes')
    if (!opening.size || !container) return settle()
    watchWires(box, input.signal)
    const enter = () => {
      observer?.disconnect()
      cancelAnimationFrame(frame)
      if (box.isConnected && duration(1)) animateCards(box, opening, true, track)
      settle()
    }
    observer = new MutationObserver(enter)
    observer.observe(container, { childList: true })
    frame = requestAnimationFrame(enter)
  })
  return () => {
    off()
    stop()
  }
}
