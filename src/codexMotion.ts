import { create } from 'zustand'
import { codexView } from './host'

const key = 'xutu.codex.reduceMotion'
const system = codexView ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined
function preference() {
  try {
    return codexView && localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}
export const motion = create(() => ({ reduce: preference(), system: system?.matches ?? false }))
system?.addEventListener('change', (e) => motion.setState({ system: e.matches }))
export function setReduceMotion(reduce: boolean) {
  motion.setState({ reduce })
  try {
    localStorage.setItem(key, String(reduce))
  } catch {
    /* per visit */
  }
}
export function duration(ms: number) {
  const { reduce, system } = motion.getState()
  return codexView && (reduce || system) ? 0 : ms
}
export function onCanvasInteraction(stop: () => void) {
  const input = new AbortController()
  for (const event of ['pointerdown', 'wheel', 'keydown'])
    window.addEventListener(event, stop, { capture: true, signal: input.signal })
  return input
}
const pending = new Set<Animation>()
if (codexView)
  motion.subscribe(({ reduce, system }) => {
    if (reduce || system) for (const a of pending) a.cancel()
  })
export function play(
  element: Element | null | undefined,
  keyframes: Keyframe[],
  ms: number,
  delay = 0,
  easing = 'cubic-bezier(.2,.72,.22,1)',
) {
  if (!codexView || !element?.animate || !duration(ms)) return
  const result = element.animate(keyframes, {
    easing,
    duration: ms,
    delay,
    fill: 'backwards',
    iterations: 1,
  })
  pending.add(result)
  const release = () => pending.delete(result)
  void result.finished.then(release, release)
  return result
}
export function pulseCard(id: string) {
  if (!id || !codexView || !duration(1)) return
  requestAnimationFrame(() => {
    const card = document.querySelector('[data-card="' + CSS.escape(id) + '"] .locate-ring')
    card?.getAnimations().forEach((a) => a.cancel())
    play(
      card,
      [
        { opacity: 0, scale: 0.99 },
        { opacity: 0.65, scale: 1.005, offset: 0.18 },
        { opacity: 0, scale: 1.09 },
      ],
      620,
      70,
    )
  })
}

// Keep the same visual card across an arrange/undo even when the camera
// recentres. Use a short entrance instead of flying across distant screens.
export function animateArrangement() {
  if (!codexView || !duration(1)) return
  const root = document.querySelector<HTMLElement>('.mapBox')
  if (!root) return
  const box = root.getBoundingClientRect()
  const seen = new Map<string, DOMRect>()
  for (const card of root.querySelectorAll<HTMLElement>('[data-card]')) {
    const r = card.getBoundingClientRect()
    if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom)
      seen.set(card.dataset.card!, r)
  }
  const running: Animation[] = []
  function halt() {
    for (const a of running) a.cancel()
    window.removeEventListener('pointerdown', halt, true)
  }
  requestAnimationFrame(() => {
    if (!root.isConnected || !duration(1)) return
    const cards = root.querySelectorAll<HTMLElement>('[data-card]')
    let i = 0
    for (const card of cards) {
      const target = card.getBoundingClientRect()
      if (
        !target.width ||
        target.right < box.left ||
        target.left > box.right ||
        target.bottom < box.top ||
        target.top > box.bottom
      )
        continue
      const r = seen.get(card.dataset.card!)
      const zoom = target.width / 260
      const sx = r ? (r.left + r.width / 2 - target.left - target.width / 2) / zoom : 0
      const sy = r ? (r.top + r.height / 2 - target.top - target.height / 2) / zoom : 10
      const ratio = r ? r.width / target.width : 1
      if (Math.abs(sx) + Math.abs(sy) < 0.4 && Math.abs(ratio - 1) < 0.005) continue
      const track = r && Math.hypot(sx, sy) * zoom < box.width * 0.86 && ratio > 0.55 && ratio < 1.6
      const a = play(
        card,
        [
          {
            translate: track ? sx + 'px ' + sy + 'px' : '0 10px',
            scale: track ? ratio : 1,
            opacity: track ? 0.96 : 0.1,
          },
          { translate: '0 0', scale: 1, opacity: 1 },
        ],
        track ? 248 : 185,
        track ? 0 : Math.min(55, i * 7),
      )
      if (a) running.push(a)
      if (++i >= 72) break
    }
    if (!running.length) return
    const lines = play(
      root.querySelector('.react-flow__edges'),
      [{ opacity: 0.08 }, { opacity: 1 }],
      180,
      75,
    )
    if (lines) running.push(lines)
    window.addEventListener('pointerdown', halt, true)
    void Promise.allSettled(running.map((a) => a.finished)).then(() =>
      window.removeEventListener('pointerdown', halt, true),
    )
  })
}
