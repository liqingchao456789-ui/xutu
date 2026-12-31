import { BackgroundCamera, type Transform } from '../../src/appearance/camera'
import { createMotion } from '../../src/appearance/motion'
import { still, type MaterialScene } from '../../src/appearance/surface'
import type { Theme } from '../../src/appearance/settings'
declare const images: Record<string, string>
const pick = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document) =>
  root.querySelector<T>(selector)!
const main = pick('main')
const palette = pick<HTMLSelectElement>('#palette')
const slider = pick<HTMLInputElement>('input')
const pause = pick<HTMLButtonElement>('#pause')
const cards = pick<HTMLButtonElement>('#cards')
const tip = pick('#tip')
const system = matchMedia('(prefers-reduced-motion: reduce)')
const labels = {
  silk: ['丝绸', '珠光与细纹'],
  ink: ['水墨', '扩散与回卷'],
  lake: ['山湖', '雾气与水波'],
}
let paused = system.matches
let view: 'pair' | MaterialScene = 'pair'
let camera: Transform = [0, 0, 1]
const panels: {
  el: HTMLElement
  map: HTMLElement
  dot: HTMLElement
  layer: ReturnType<typeof createMotion>
  camera: BackgroundCamera
}[] = []
const fingers = new Map<number, { x: number; y: number }>()
let dragged = false
if (matchMedia('(prefers-color-scheme: dark)').matches) palette.value = 'night'

function update() {
  pick('output').textContent = slider.value + '%'
  pause.setAttribute('aria-pressed', String(paused))
  pause.textContent = paused ? '继续' : '暂停'
  slider.disabled = paused
  for (const p of panels) p.layer.update(1, paused || document.hidden, Number(slider.value))
  tip.textContent = paused
    ? '已暂停动态背景'
    : view === 'lake'
      ? '划过湖面看水波 · 拖动平移 · 滚轮缩放'
      : view === 'pair'
        ? '划过一侧看两种回流 · 拖动平移 · 滚轮缩放'
        : '划过看回流 · 拖动平移 · 滚轮缩放'
}
function position() {
  for (const { el, map } of panels) {
    const size = Math.min(1, el.clientWidth / 500, Math.max(0.3, (el.clientHeight - 50) / 312))
    map.style.transform =
      'translate(' +
      camera[0] * el.clientWidth +
      'px,' +
      (camera[1] * el.clientHeight + (el.clientHeight < 360 ? 21 : 0)) +
      'px) scale(' +
      camera[2] * size +
      ')'
  }
}
function draw() {
  fingers.clear()
  main.classList.remove('drag')
  for (const { layer } of panels.splice(0)) layer.destroy()
  main.replaceChildren()
  const theme = palette.value as Theme
  document.documentElement.dataset.theme = theme
  for (const button of document.querySelectorAll('button[data-view]'))
    button.setAttribute('aria-pressed', String(button.getAttribute('data-view') === view))
  const kinds: MaterialScene[] = view === 'pair' ? ['silk', 'ink'] : [view]
  for (const kind of kinds) {
    const el = pick<HTMLTemplateElement>('template').content.firstElementChild!.cloneNode(
      true,
    ) as HTMLElement
    main.append(el)
    pick('.id b', el).textContent = labels[kind][0]
    pick('.id small', el).textContent = labels[kind][1]
    el.dataset.material = kind
  }
  for (const el of main.querySelectorAll('section')) {
    const rig = new BackgroundCamera()
    const kind = el.dataset.material as MaterialScene
    const layer = createMotion(
      pick<HTMLDivElement>('.scene-art', el),
      rig,
      theme,
      kind,
      images[still(kind, theme)],
    )
    panels.push({ el, dot: pick('.pointer', el), map: pick('.map', el), layer, camera: rig })
  }
  camera = [0, 0, 1]
  update()
  position()
}
function clear() {
  for (const p of panels) {
    p.layer.leave()
    p.dot.hidden = true
  }
}
function point(e: PointerEvent, tap = false) {
  if (paused) return
  for (const p of panels) {
    const r = p.el.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      continue
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    for (const target of panels) {
      const px = x * target.el.clientWidth,
        py = y * target.el.clientHeight
      target.layer.move(px, py, tap)
      target.dot.hidden = target === p
      target.dot.style.transform = 'translate(' + px + 'px,' + py + 'px)'
    }
    return
  }
}
function move(dx: number, dy: number, ratio = 1) {
  const [x, y, z] = camera
  const zoom = Math.max(0.22, Math.min(z * ratio, 2.8))
  camera = [(x * zoom) / z + dx, (y * zoom) / z + dy, zoom]
  for (const p of panels) {
    const w = p.el.clientWidth,
      h = p.el.clientHeight
    p.layer.track(
      [w * (0.5 + x), h * (0.5 + y), z],
      [w * (0.5 + camera[0]), h * (0.5 + camera[1]), zoom],
      w,
      h,
    )
  }
  position()
}
function reset() {
  draw()
}
function center() {
  const [a, b] = [...fingers.values()]
  return b
    ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
    : { x: a.x, y: a.y, d: 1 }
}
main.onpointerdown = (e) => {
  if (e.button !== 0) return
  clear()
  main.setPointerCapture(e.pointerId)
  if (!fingers.size) dragged = false
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  main.classList.add('drag')
}
main.onpointermove = (e) => {
  if (!fingers.has(e.pointerId)) {
    if (!fingers.size) point(e)
    return
  }
  const old = center()
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  const now = center()
  const el = panels[0].el
  if (Math.abs(now.x - old.x) + Math.abs(now.y - old.y) > 0.5 || fingers.size > 1) dragged = true
  if (dragged)
    move((now.x - old.x) / el.clientWidth, (now.y - old.y) / el.clientHeight, now.d / old.d)
}
main.onpointerup =
  main.onpointercancel =
  main.onlostpointercapture =
    (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return
      if (!fingers.size) main.classList.remove('drag')
      if (!dragged && e.type === 'pointerup') point(e, true)
    }
main.onpointerleave = clear
main.ondblclick = reset
main.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    clear()
    move(0, 0, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : e.ctrlKey ? 0.011 : 0.0017)))
  },
  { passive: false },
)
main.onkeydown = (e) => {
  const commands: Record<string, () => void> = {
    ArrowDown: () => move(0, 0.1),
    ArrowUp: () => move(0, -0.1),
    ArrowLeft: () => move(-0.1, 0),
    ArrowRight: () => move(0.1, 0),
    '+': () => move(0, 0, 1.2),
    '=': () => move(0, 0, 1.2),
    '-': () => move(0, 0, 1 / 1.2),
    '0': reset,
  }
  if (Object.hasOwn(commands, e.key)) {
    e.preventDefault()
    commands[e.key]()
  }
}
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-view]'))
  b.onclick = () => {
    view = b.dataset.view as typeof view
    draw()
  }
pick('#reset').onclick = reset
pause.onclick = () => {
  paused = !paused
  clear()
  update()
}
palette.onchange = draw
cards.onclick = () => cards.setAttribute('aria-pressed', String(main.classList.toggle('show')))
slider.oninput = update
document.onvisibilitychange = update
system.addEventListener('change', () => {
  paused = system.matches
  update()
})
window.addEventListener('resize', position)
draw()
