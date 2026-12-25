import { useLayoutEffect, useRef } from 'react'
import { duration, play, pulseCard } from './codexMotion'
import { codexView } from './host'
import { see, view } from './view'

// A transparent window expands into the conversation. Only the surrounding
// mask moves. The real map is already unmounted, text never scales, and the
// composer can receive focus and keystrokes from the first frame.
function reveal(main: HTMLElement, r: DOMRect) {
  const b = main.getBoundingClientRect()
  if (r.right <= b.left || r.bottom <= b.top || r.left >= b.right || r.top >= b.bottom) return
  const inset = [r.top - b.top, b.right - r.right, b.bottom - r.bottom, r.left - b.left]
    .map((x) => Math.max(0, x) + 'px')
    .join(' ')
  const frame = document.createElement('div')
  frame.className = 'conversation-reveal'
  frame.setAttribute('aria-hidden', 'true')
  main.append(frame)
  const a = play(
    frame,
    [
      { inset, borderRadius: '9px', opacity: 1 },
      { opacity: 1, offset: 0.72 },
      { inset: '0px', borderRadius: '0px', opacity: 0 },
    ],
    248,
    0,
    'cubic-bezier(.2,.68,.22,1)',
  )
  const remove = () => frame.remove()
  if (!a) return remove()
  void a.finished.then(remove, remove)
  return () => {
    a.cancel()
    remove()
  }
}

export function useConversationMotion(active: string) {
  const main = useRef<HTMLElement>(null)
  const origin = useRef<DOMRect | null>(null)
  const last = useRef(active)
  useLayoutEffect(() => {
    if (!codexView) return
    // Read the outgoing geometry before React swaps the two views.
    return view.subscribe((to, from) => {
      if (!to.active || from.active || !duration(1)) return
      const card = main.current?.querySelector('[data-card="' + CSS.escape(to.active) + '"]')
      origin.current = card?.getBoundingClientRect() ?? null
    })
  }, [])
  useLayoutEffect(() => {
    if (!codexView) return
    const previous = last.current
    last.current = active
    const rect = origin.current
    origin.current = null
    if (!duration(1)) return
    if (active && main.current && rect) return reveal(main.current, rect)
    if (!active && previous && see().selected === previous && !see().list) pulseCard(previous)
  }, [active])
  return main
}
