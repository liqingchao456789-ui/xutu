import { BackgroundCamera, cover, type Transform } from './camera'
import { software } from './software'
import { Flow, world, type Point } from './flow'
import { surface, still, type Frame, type MaterialScene } from './surface'
import type { Theme } from './settings'

export function createMotion(
  host: HTMLDivElement,
  camera: BackgroundCamera,
  theme: Theme,
  kind?: MaterialScene,
  imageUrl = kind ? still(kind, theme) : undefined,
) {
  const canvas = kind ? document.createElement('canvas') : undefined
  const poster = kind ? document.createElement('div') : host
  const light = !kind ? host.parentElement?.querySelector<HTMLCanvasElement>('.scene-light') : null
  let renderer: ReturnType<typeof surface>
  let flow: Flow | undefined
  const drops = new Float32Array(20)
  let index = 0
  let lastDrop = 0
  let previous: Point | undefined
  let lastStroke = 0
  let width = 1,
    height = 1,
    extraX = 0,
    extraY = 0
  let tick = 0,
    last = 0,
    clock = 0,
    busyUntil = 0
  let stopped = true,
    disposed = false,
    dirty = true
  let strength = 0,
    target = 0,
    padding = 0,
    first = true
  let resolution = 1,
    late = 0,
    smooth = 0
  const state = camera.pose
  const frame: Frame = { time: 0, camera: state, fit: 1, drops, flow, changed: false }

  function wake() {
    dirty = true
    if (!disposed && !tick) tick = requestAnimationFrame(render)
  }
  function ready() {
    if (!canvas || !kind) return
    try {
      renderer = surface(canvas, kind, theme, wake, imageUrl)
    } catch (error) {
      console.warn('无法绘制实时背景，使用本机静态底图。', error)
    }
    if (!renderer && kind !== 'lake' && imageUrl)
      renderer = software(canvas, kind, theme, imageUrl, wake)
    wake()
  }
  function lost(e: Event) {
    e.preventDefault()
    renderer?.dispose()
    renderer = undefined
    flow = undefined
    wake()
  }
  function buffer() {
    if (!canvas || !renderer) return
    const budget = renderer.backend === 'canvas' ? 184000 : 1720000
    const ratio = Math.min(
      1.75,
      window.devicePixelRatio || 1,
      Math.sqrt((budget * resolution) / (width * height)),
      4096 / Math.max(width, height),
    )
    const w = Math.max(1, Math.round(width * ratio)),
      h = Math.max(1, Math.round(height * ratio))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    const aspect = w / h
    if (!flow || Math.abs(aspect - width / height) > 0.01) {
      flow = kind && kind !== 'lake' && renderer ? new Flow(aspect, kind === 'ink') : undefined
      previous = undefined
    }
    width = w
    height = h
    extraX = (w - host.parentElement!.clientWidth) / 2
    extraY = (h - host.parentElement!.clientHeight) / 2
    buffer()
    wake()
  }
  function restore() {
    ready()
    resize()
  }
  if (canvas && kind) {
    poster.className = 'scene-poster'
    poster.style.backgroundImage = 'url("' + imageUrl + '")'
    canvas.className = 'scene-surface'
    canvas.hidden = true
    host.dataset.renderer = 'still'
    host.append(poster, canvas)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restore)
    ready()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  function adapt(ms: number) {
    // Back off after sustained missed frames. A single large layout or a
    // tab resuming from sleep must not permanently lower image quality.
    if (ms > 25 && ms < 175) {
      late++
      smooth = 0
    } else if (ms < 21) {
      smooth++
      late = Math.max(0, late - 1)
    }
    if (late > 13 && resolution > 0.33) {
      resolution = Math.max(0.32, resolution * 0.72)
    } else if (smooth > 240 && resolution < 1) {
      resolution = Math.min(1, resolution * 1.15)
    } else return
    late = smooth = 0
    buffer()
  }

  function render(now: number) {
    tick = 0
    if (disposed) return
    const gap = last ? Math.max(0, now - last) : 16.67
    const active = now < busyUntil
    const fast = renderer?.backend === 'webgl'
    if (!fast && renderer && !stopped && last && gap < 28) {
      tick = requestAnimationFrame(render)
      return
    }
    // While reading, ambient drift needs fewer frames. A gesture wakes
    // the full frame rate immediately, even if pointer feedback is off.
    if (!stopped && !dirty && gap < (active ? 7.5 : 31.5)) {
      tick = requestAnimationFrame(render)
      return
    }
    if (!stopped && active && fast && last) adapt(gap)
    const dt = stopped ? 0 : Math.min(0.05, gap * 0.001)
    last = now
    const ox = state.x,
      oy = state.y,
      oz = state.zoom
    const moving = !stopped && camera.advance(dt, target, width, height)
    if (!moving && !target) camera.reset()
    padding += (target - padding) * (1 - Math.exp(-dt * 19))
    if (Math.abs(target - padding) < 0.015) padding = target
    const gain = [0, 0.78, 1, 1.32][strength]
    const speed = [0, 0.58, 0.91, 1.24][strength]
    clock += dt * speed
    frame.time = clock
    frame.fit = cover(state, padding)
    frame.flow = flow
    frame.changed = !!flow?.step(dt, state.x - ox, state.y - oy, state.zoom - oz, gain)
    for (let i = 0; i < drops.length; i += 4)
      if (drops[i + 3]) {
        drops[i + 2] += dt * speed
        if (drops[i + 2] > 2.5) drops[i + 3] = 0
      }
    const drawn = renderer?.draw(frame)
    if (canvas && canvas.hidden === !!drawn) {
      canvas.hidden = !drawn
      poster.hidden = !!drawn
      host.dataset.renderer = drawn && renderer ? renderer.backend : 'still'
    }
    if (!drawn) {
      poster.style.transform =
        padding || state.x || state.y || state.zoom !== 1
          ? 'translate3d(' +
            state.x * width +
            'px,' +
            state.y * height +
            'px,0) scale(' +
            frame.fit +
            ')'
          : ''
      if (light) light.style.transform = poster.style.transform
    }
    dirty = false
    if (!stopped && (fast || flow?.active || moving || target !== padding))
      tick = requestAnimationFrame(render)
    else last = 0
  }

  function drop(x: number, y: number, tap: boolean, gain: number) {
    if (!tap && clock - lastDrop < 0.074) return
    const aspect = width / height
    const p = ((x - 0.5 - state.x) * Math.min(1, aspect / 1.5)) / frame.fit
    const depth = ((y - 0.5 - state.y) * Math.min(1, 1.5 / aspect)) / frame.fit - 0.174
    if (depth < 0.014) return
    // Intersect the pointer ray with the very same plane as the shader.
    drops[index] = (p * 1.5 * 0.62) / depth
    drops[index + 1] = (1.08 * 0.62) / depth
    drops[index + 2] = 0
    drops[index + 3] = (tap ? 2.42 : 1.04) * gain
    index = (index + 4) % drops.length
    lastDrop = clock
  }

  return {
    local(x: number, y: number) {
      const cx = width / 2 - extraX,
        cy = height / 2 - extraY
      return {
        x: cx + (x - cx - state.x * width) / frame.fit,
        y: cy + (y - cy - state.y * height) / frame.fit,
      }
    },
    update(power: number, paused: boolean, follow: number) {
      if (!first && power === strength && paused === stopped && follow === target) return
      strength = power
      target = follow
      if (first) {
        padding = power ? follow : 0
        first = false
      }
      if (!follow && paused) camera.reset()
      if (stopped !== paused) {
        last = 0
        previous = undefined
      }
      stopped = paused
      if (stopped && tick) {
        cancelAnimationFrame(tick)
        tick = 0
      }
      wake()
    },
    track(from: Transform, to: Transform, w: number, h: number) {
      if (stopped || !target) return
      camera.track(from, to, w, h)
      busyUntil = performance.now() + 1100
      wake()
    },
    move(x: number, y: number, tap = false) {
      if (!renderer || stopped) return
      const u = (x + extraX) / width,
        v = (y + extraY) / height
      const now = performance.now()
      const gain = [0, 0.78, 1, 1.32][strength]
      if (kind === 'lake') drop(u, v, tap, gain)
      if (flow) {
        const point = world(u, v, state)
        if (tap) flow.stir(point, point, gain, true)
        else if (previous && now - lastStroke < 146) flow.stir(previous, point, gain, false)
        previous = point
        lastStroke = now
      }
      busyUntil = now + 1600
      wake()
    },
    leave() {
      previous = undefined
    },
    destroy() {
      disposed = true
      observer.disconnect()
      cancelAnimationFrame(tick)
      renderer?.dispose()
      if (canvas) {
        canvas.removeEventListener('webglcontextlost', lost)
        canvas.removeEventListener('webglcontextrestored', restore)
        if (renderer?.backend === 'webgl')
          canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
        canvas.remove()
        poster.remove()
        delete host.dataset.renderer
      } else host.style.transform = ''
      if (light) light.style.transform = ''
    },
  }
}
