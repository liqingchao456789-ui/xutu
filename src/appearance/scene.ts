import type { Theme, BackdropStyle } from './settings'

export type Surface = BackdropStyle | 'custom'
type Point = { x: number; y: number }
type Wave = Point & { start: number; tap: boolean; water: boolean }
type Region = { left: number; top: number; right: number; bottom: number }

// The landscape is cached separately. This transparent layer wakes only
// for the pointer, clears its own last footprint, then releases the frame
// callback. Timestamps, not a frame counter, drive the entire animation.
export function createScene(
  canvas: HTMLCanvasElement,
  theme: Theme,
  surface: Surface,
  toLocal: (x: number, y: number) => Point,
) {
  const g = canvas.getContext('2d', { alpha: true })
  if (!g) return
  const ctx = g
  const night = theme === 'night',
    dots = surface === 'dots',
    custom = surface === 'custom'
  const tau = 2 * Math.PI
  const smooth = (n: number) => n * n * (3 - 2 * n)
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  let scale = 1,
    width = 0,
    height = 0
  let power = 0,
    strength = 0,
    paused = true,
    frame = 0
  let previous = 0,
    lastMove = 0,
    inside = false,
    level = 0,
    position: Point = { x: 0, y: 0 }
  let dest: Point = { x: 0, y: 0 },
    lastTrail: Point = { x: 0, y: 0 },
    lastAt = 0
  let dirty: Region | undefined
  const waves: Wave[] = []
  function touch(x: number, y: number, r: number) {
    if (!dirty) dirty = { left: x - r, top: y - r, right: x + r, bottom: y + r }
    else {
      dirty.left = Math.min(dirty.left, x - r)
      dirty.top = Math.min(dirty.top, y - r)
      dirty.right = Math.max(dirty.right, x + r)
      dirty.bottom = Math.max(dirty.bottom, y + r)
    }
  }
  function clear() {
    if (!dirty) return
    const { left, top, right, bottom } = dirty
    dirty = undefined
    ctx.clearRect(
      Math.floor(left) - 2,
      Math.floor(top) - 2,
      Math.ceil(right - left) + 5,
      Math.ceil(bottom - top) + 5,
    )
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    scale = Math.min(1.5, devicePixelRatio || 1, Math.sqrt(1500000 / (w * h)))
    canvas.width = Math.ceil(w * scale)
    canvas.height = Math.ceil(h * scale)
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.lineCap = 'round'
    dirty = undefined
  }
  let resizeTimer = 0
  const observer = new ResizeObserver(() => {
    clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(resize, 120)
  })
  observer.observe(canvas)
  resize()
  function dot(x: number, y: number, r: number, color: string, alpha: number) {
    if (alpha < 0.01) return
    ctx.globalAlpha = clamp(alpha)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r, 0, tau)
    ctx.fill()
  }
  function line(x: number, y: number, x1: number, y1: number, color: string, alpha: number) {
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.globalAlpha = clamp(alpha)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x1, y1)
    ctx.stroke()
  }
  const lake = (p: Point) =>
    !dots &&
    !custom &&
    (theme === 'pine' || night) &&
    p.y > height * (surface === 'original' ? (night ? 0.82 : 0.56) : 0.795) &&
    p.x > width * 0.185 &&
    p.x < width * 0.966
  function highlight(x: number, y: number, opacity: number, now: number) {
    touch(x, y, 128)
    if (dots) {
      const color = night ? '#91efdf' : theme === 'prism' ? '#194ab2' : '#28544b'
      for (let i = -4; i <= 4; i++)
        for (let j = -4; j <= 4; j++) {
          const cx = (Math.floor(x / 22) + i) * 22 + 11,
            cy = (Math.floor(y / 22) + j) * 22 + 11
          const distance = Math.hypot(x - cx, y - cy)
          if (distance < 88) {
            const falloff = smooth(1 - distance / 88)
            dot(cx, cy, 1 + 1.4 * falloff, color, opacity * 0.62 * falloff)
          }
        }
      return
    }
    const water = lake(position)
    const size = water ? 88 : 112
    const color = custom ? '#ffffff' : night ? '#7adced' : theme === 'paper' ? '#ffd959' : '#ffffff'
    const halo = ctx.createRadialGradient(x, y, 0, x, y, size)
    halo.addColorStop(0, color)
    halo.addColorStop(1, color + '00')
    ctx.globalAlpha = clamp(
      opacity * (custom ? 0.12 : night ? 0.19 : theme === 'paper' ? 0.23 : 0.55),
    )
    ctx.fillStyle = halo
    ctx.fillRect(x - size, y - size, size * 2, size * 2)
    if (custom || water) return
    if (night) {
      let last: Point | undefined
      for (const [dx, dy] of [
        [-83, 8],
        [-44, -24],
        [-9, -10],
        [19, 17],
        [61, 8],
        [76, 40],
      ]) {
        const k = 0.8 + 0.1 * Math.sin(0.0015 * now + dy)
        const p = { x: x + dx * k, y: y + dy * k }
        if (last) line(last.x, last.y, p.x, p.y, '#c1eaff', opacity * 0.38)
        dot(p.x, p.y, dx === -9 ? 2.1 : 1.45, '#d7f7fc', opacity * 0.87)
        last = p
      }
    } else if (theme === 'prism') {
      for (const [i, c] of ['#4784cf', '#ffbc77', '#ffffff'].entries()) {
        ctx.strokeStyle = c
        ctx.lineWidth = 1.6
        ctx.globalAlpha = clamp(opacity * 0.66)
        ctx.beginPath()
        ctx.arc(x + i * 2 - 2, y, 29 + i * 1.6, 0.002 * now + i * 2, 0.002 * now + i * 2 + 1.6)
        ctx.stroke()
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const a = i * 2.4 + now * 0.00048,
          d = 24 + 12 * i
        dot(
          x + Math.cos(a) * d,
          y + 0.7 * Math.sin(a) * d,
          1.1 + 0.3 * i,
          theme === 'paper'
            ? ['#ba6744', '#427691', '#c4aa2f', '#7868b0', '#499268'][i]
            : '#b08846',
          opacity * 0.55,
        )
      }
    }
  }
  function pulse(wave: Wave, progress: number) {
    const { x, y, tap, water } = wave
    const spread = (tap ? 110 : 48) * (1 - (1 - progress) ** 2)
    const alpha = (1 - progress) ** 1.8 * strength
    touch(x, y, spread + 18)
    if (!custom && !dots && theme === 'paper' && tap) {
      for (let i = 0; i < 12; i++) {
        const a = (tau * i) / 12
        ctx.save()
        ctx.translate(
          x + Math.sin(a) * spread * 0.75,
          y + Math.cos(a) * spread * 0.62 + progress ** 2 * 30,
        )
        ctx.rotate(a + progress * 4)
        ctx.fillStyle = ['#5283bc', '#da7245', '#5e9b72', '#dbb426'][i % 4]
        ctx.globalAlpha = clamp(alpha)
        ctx.fillRect(-2, -4, 4, 8)
        ctx.restore()
      }
      return
    }
    for (let i = 0; i < (water && tap ? 3 : 1); i++) {
      const radius = spread - 14 * i
      if (radius <= 0.1) continue
      ctx.globalAlpha = clamp(alpha * (tap ? 0.85 : 0.46))
      ctx.lineWidth = water ? 1.5 : 1
      ctx.strokeStyle = night ? '#b1eaff' : theme === 'prism' ? '#508ada' : '#48837a'
      ctx.beginPath()
      ctx.ellipse(x, y, radius, water ? radius * 0.23 : radius, 0, 0, tau)
      ctx.stroke()
      if (water) {
        ctx.beginPath()
        ctx.ellipse(x, y + 1.5, radius, radius * 0.23, 0, 0.15, Math.PI - 0.15)
        ctx.strokeStyle = '#fffcec'
        ctx.stroke()
      }
    }
    if (!water && tap) {
      for (let i = 0; i < 10; i++) {
        const a = i * 2.4 + progress * 0.51,
          r = spread * (0.48 + (i % 4) * 0.16)
        dot(
          x + r * Math.cos(a),
          y + r * Math.sin(a),
          i % 2 ? 1.8 : 1.2,
          night ? '#e0fcfa' : i % 2 ? '#458e7d' : '#d29447',
          alpha,
        )
      }
    }
  }

  function schedule() {
    if (!frame && !paused && power && !document.hidden) frame = requestAnimationFrame(tick)
  }
  function tick(now: number) {
    frame = 0
    if (paused || !power || document.hidden) return
    const dt = previous ? Math.min(0.05, Math.max(0, now - previous) * 0.001) : 1 / 60
    previous = now
    const ease = 1 - Math.exp(-dt * 23)
    position.x += (dest.x - position.x) * ease
    position.y += (dest.y - position.y) * ease
    const active = inside ? 1 - smooth(clamp((now - lastMove - 880) / 640)) : 0
    level += (active - level) * (1 - Math.exp(-dt * (inside ? 16 : 23)))
    clear()
    if (level > 0.006) highlight(position.x, position.y, level * strength, now)
    for (let i = waves.length - 1; i >= 0; i--) {
      const item = waves[i],
        p = (now - item.start) / (item.tap ? 1230 : 645)
      if (p >= 1) waves.splice(i, 1)
      else if (p > 0) pulse(item, p)
    }
    ctx.globalAlpha = 1
    if (level > 0.006 || active || waves.length) schedule()
    else previous = 0
  }
  function move(x: number, y: number, tap = false) {
    if (paused || !power) return
    const now = performance.now()
    dest = toLocal(x, y)
    x = dest.x
    y = dest.y
    if (!inside || !frame) {
      position = { ...dest }
      lastTrail = dest
    }
    if (
      tap ||
      (lake(dest) && now - lastAt > 110 && Math.hypot(x - lastTrail.x, y - lastTrail.y) > 13)
    ) {
      waves.push({ ...dest, start: now, tap, water: lake(dest) })
      if (waves.length > 9) waves.shift()
      lastAt = now
      lastTrail = dest
    }
    inside = true
    lastMove = now
    schedule()
  }
  function reset() {
    if (frame) cancelAnimationFrame(frame)
    previous = frame = level = lastAt = 0
    inside = false
    waves.length = 0
    clear()
  }
  return {
    move,
    leave() {
      inside = false
    },
    update(value: number, blocked: boolean) {
      power = value
      strength = [0, 0.66, 0.95, 1.23][power]
      paused = blocked
      if (blocked || !value) reset()
    },
    destroy() {
      observer.disconnect()
      clearTimeout(resizeTimer)
      reset()
    },
  }
}
