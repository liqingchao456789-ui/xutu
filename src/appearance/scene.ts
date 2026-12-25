// Procedural effects in canvas coordinates. The artwork is an untouched, stationary CSS layer.
type Particle = { x: number; y: number; life: number; at: number }
type Trail = Particle & { dx: number; dy: number; c: number; kind: number; col: string }
type Pulse = Particle & {
  type: 'water' | 'glass' | 'print' | 'star' | 'soft'
  click: boolean
  seed: number
}
type Flying = Particle & { vx: number; vy: number; angle: number; color: string }
type Chip = Flying & { size: number; shape: number; rt: number; turn: number }
type Leaf = Flying & { length: number }
export function createScene(canvas: HTMLCanvasElement, g: CanvasRenderingContext2D) {
  const W = 1200,
    H = 868,
    TAU = 2 * Math.PI,
    { sin, cos, exp, pow, hypot, min, max, abs } = Math
  const clip = (v: number, a = 0, b = 1) => max(a, min(b, v))
  const mix = (a: number, b: number, w: number) => a + (b - a) * w
  const smooth = (n: number) => {
    n = clip(n)
    return n * n * (3 - 2 * n)
  }
  const wrap = (n: number, w: number) => ((n % w) + w) % w
  let seed = 28651
  function rand() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const list = <T>(n: number, fn: (i: number) => T) => Array.from({ length: n }, (_, i) => fn(i))
  const m = {
    x: 590,
    y: 680,
    sx: 590,
    sy: 680,
    px: 590,
    py: 680,
    inside: false,
    amp: 0,
    vx: 0,
    vy: 0,
    stamp: -9,
  }
  let t = 0,
    strength = 2,
    skin = 0,
    amount = 1,
    pace = 1,
    reactive = true,
    raf = 0,
    previous = -1,
    idleAt = -9
  let muted = false,
    still = false,
    phase = 0,
    lastWake = -5,
    lastPuff = -5,
    trail: Trail[] = [],
    impulses: Pulse[] = [],
    pieces: Chip[] = [],
    gusts: Leaf[] = []
  // Work in a stable design space. Observe the pane rather than the window:
  // changing the sidebar, inspector or window zoom also resizes it.
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const k = min(devicePixelRatio || 1, 1.5, Math.sqrt(2000000 / (w * h)))
    const width = Math.ceil(w * k),
      height = Math.ceil(h * k)
    if (width === canvas.width && height === canvas.height) return
    canvas.width = width
    canvas.height = height
    g.setTransform(width / W, 0, 0, height / H, 0, 0)
    g.lineCap = 'round'
    g.lineJoin = 'round'
  }
  function spot(x: number, y: number, r: number, color: string, a = 1, ry = r) {
    if (a < 0.009 || r < 0.05 || ry < 0.01) return
    g.save()
    g.globalAlpha = clip(a)
    g.translate(x, y)
    g.scale(r, ry)
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    grad.addColorStop(0, color)
    grad.addColorStop(1, color + '00')
    g.fillStyle = grad
    g.fillRect(-1, -1, 2, 2)
    g.restore()
  }
  function dot(x: number, y: number, r: number, color: string, a = 1) {
    if (a < 0.007 || r < 0.01) return
    g.globalAlpha = clip(a)
    g.fillStyle = color
    g.beginPath()
    g.arc(x, y, r, 0, TAU)
    g.fill()
    g.globalAlpha = 1
  }
  function ray(x: number, y: number, w: number, h: number, color: string, a: number) {
    if (a < 0.01) return
    g.save()
    g.globalAlpha = clip(a)
    g.translate(x, y)
    g.fillStyle = color
    g.beginPath()
    g.moveTo(-w, 0)
    g.quadraticCurveTo(0, 0, 0, -h)
    g.quadraticCurveTo(0, 0, w, 0)
    g.quadraticCurveTo(0, 0, 0, h)
    g.quadraticCurveTo(0, 0, -w, 0)
    g.fill()
    g.restore()
  }
  function arc(
    cx: number,
    cy: number,
    r: number,
    ry: number,
    a0: number,
    a1: number,
    w: number,
    color: string,
    alpha: number,
    rotate = 0,
  ) {
    if (alpha < 0.01 || r < 0.2 || ry < 0.1) return
    g.globalAlpha = clip(alpha)
    g.strokeStyle = color
    g.lineWidth = w
    g.beginPath()
    g.ellipse(cx, cy, r, ry, rotate, a0, a1)
    g.stroke()
    g.globalAlpha = 1
  }
  function stroked(
    x: number,
    y: number,
    x2: number,
    y2: number,
    w: number,
    color: string | CanvasGradient,
    alpha = 1,
  ) {
    if (alpha < 0.01) return
    g.globalAlpha = clip(alpha)
    g.strokeStyle = color
    g.lineWidth = w
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x2, y2)
    g.stroke()
    g.globalAlpha = 1
  }
  const seeds = list(264, (i) => ({
    u: rand(),
    v: rand(),
    f: rand() * TAU,
    k: rand(),
    c: rand(),
    i,
  }))
  const inLake = (x: number, y: number) =>
    y > 470 + max(0, 280 - x) * 0.58 &&
    x > 162 + (y - 540) * 0.5 &&
    x < 1240 - max(0, y - 605) * 0.44
  const near = (x: number, y: number, d = 125) => m.amp * clip(1 - hypot(m.sx - x, m.sy - y) / d)
  const petals = ['#e29438', '#a25c1a', '#617632', '#ebc65e', '#b06935', '#aab452', '#597943']
  function leaf(x: number, y: number, l: number, r: number, tilt: number, p: string, a = 0.9) {
    if (a < 0.01) return
    g.save()
    g.globalAlpha = clip(a)
    g.translate(x, y)
    g.rotate(r)
    const w = l * (0.32 + 0.68 * abs(cos(tilt)))
    g.fillStyle = p
    g.beginPath()
    g.moveTo(-l * 0.65, 0)
    g.bezierCurveTo(-l * 0.5, -w * 0.47, l * 0.09, -w * 0.33, l * 0.64, -w * 0.08)
    g.bezierCurveTo(l * 0.28, w * 0.25, -l * 0.3, w * 0.42, -l * 0.65, 0)
    g.fill()
    g.strokeStyle = '#7447218a'
    g.lineWidth = 0.58
    g.beginPath()
    g.moveTo(-l * 0.79, 0.4)
    g.quadraticCurveTo(-l * 0.23, -w * 0.06, l * 0.47, -w * 0.09)
    g.stroke()
    g.strokeStyle = '#fff4cbca'
    g.beginPath()
    g.moveTo(-l * 0.45, -w * 0.11)
    g.quadraticCurveTo(-l * 0.1, -w * 0.36, l * 0.35, -w * 0.14)
    g.stroke()
    g.restore()
  }
  function ripple(e: Pulse) {
    const u = t - e.at
    if (u < 0 || u > e.life) return
    const a = u / e.life,
      ry = 0.27 + clip((e.y - 475) / 390) * 0.13
    const size = e.click ? 151 : 53
    for (let j = 0; j < (e.click ? 4 : 2); j++) {
      const v = (u - j * (e.click ? 0.17 : 0.12)) / e.life
      if (v <= 0) continue
      const r = size * (1 - Math.pow(1 - v, 2.05)),
        h = r * ry
      const alpha = clip((1 - a) ** 1.38 * (e.click ? 1.17 : 0.61) * amount * (1 - j * 0.11))
      const y = e.y + u * 1.3
      arc(e.x, y + 1.3, r, h, 0, TAU, 1.7, '#3c716b', alpha * 0.65)
      arc(e.x, y, r, h, 0, TAU, 1.7, '#fffee8', alpha)
      for (let q = 0; q < 4; q++) {
        const angle = q * 1.53 + sin(e.x + j * 17 + q * 2 + u * 2.8) * 0.9
        arc(e.x, y - 0.8, r, h, angle, angle + 0.36, 2.3, '#fff8d0', alpha * 0.96)
      }
    }
    for (let j = 0; j < (e.click ? 11 : 3); j++) {
      const v = u * (1.72 + seeds[j].k)
      if (v >= 1) continue
      const x = e.x + (seeds[j].u - 0.5) * 110 * v
      const y = e.y - 4 * v * (1 - v) * (e.click ? 6 + seeds[j].v * 18 : 5)
      dot(x, y, 1.7 * (1 - v), '#fff8c2', 0.84)
    }
  }
  function pine() {
    // Warm, moving shafts in the mist and glints across the original lake.
    const k = phase
    spot(1043, 136, 166, '#fff9bf', 0.21 + 0.09 * cos(k * 0.97))
    for (let j = 0; j < 5; j++) {
      const x = wrap(117 + j * 287 + k * (4 + j * 0.7), 1620) - 215
      const y = 317 + sin(k * 0.36 + j * 1.7) * 29 + j * 14
      spot(x, y, 258, '#fffbe8', (0.2 + 0.07 * sin(k * 0.75 + j)) * amount, 32 + 11 * j)
    }
    for (let i = 0; i < 96; i++) {
      const a = seeds[i],
        x = 760 + a.u * 411 + sin(a.f + k * 0.67) * 14,
        y = 463 + 284 * a.v + sin(a.f + k * 0.8) * 2
      const opacity = pow(clip(0.43 + 0.62 * sin(a.f * 5.2 + k * (0.64 + a.k * 1.5))), 3)
      const width = 2 + (4 + 12 * a.v) * opacity
      if (x < 1098 || y < 589) {
        spot(x, y, width * 1.3, '#fffbc5', opacity * 0.55 * amount, 2.4)
        stroked(x - width * 0.52, y, x + width * 0.52, y, 1.2, '#fffbe4', opacity * 0.9 * amount)
        if (a.k > 0.68) ray(x, y, width * 0.47, 5 * opacity, '#fff8b8', opacity * 0.88 * amount)
      }
    }
    for (let i = 0; i < 62; i++) {
      const a = seeds[i],
        x = wrap(a.u * 1310 + k * (5 + a.c * 10) + 12 * sin(a.f + k * 0.67), 1310) - 50
      const y = wrap(a.v * 831 - k * (3 + a.k * 4 + 2 * sin(a.f)) + 10 * cos(a.f + k * 0.49), 831)
      const flash = (0.5 + 0.5 * sin(k * (0.95 + a.k) + a.f)) ** 2
      dot(x, y, 0.65 + a.c * 1.5, a.k > 0.57 ? '#fff6b8' : '#c89240', flash * amount * 0.78)
    }
    for (let j = 0; j < Math.round(14 * amount); j++) {
      const a = seeds[2 * j + 8]
      const x = wrap(a.u * 1460 + k * (20 + a.c * 26) + 24 * sin(a.f + k * 0.92), 1460) - 75
      const y = wrap(a.v * 950 + k * (11 + a.k * 13) + 12 * cos(a.f + k * 1.3), 950) - 48
      const q = near(x, y, 151)
      leaf(
        x + q * (x - m.sx) * 1.15 + q * 21,
        y + q * (y - m.sy) * 1.15 - q * 24,
        7 + 8 * a.v,
        0.4 + 0.76 * sin(k * 1.2 + a.f) + q * 2,
        k * (1.04 + a.c) + a.f,
        petals[j % 7],
        0.48 + 0.4 * a.c,
      )
    }
    for (const e of impulses) if (e.type === 'water') ripple(e)
    if (m.amp > 0.035) {
      const lake = inLake(m.sx, m.sy)
      spot(m.sx, m.sy, lake ? 99 : 124, '#fff6ba', m.amp * 0.3, lake ? 39 : 120)
      if (!lake)
        for (let i = 0; i < 5; i++) {
          const a = phase * 1.65 + i * 2.21,
            r = 30 + i * 12
          leaf(
            m.sx + r * cos(a),
            m.sy + r * 0.54 * sin(a),
            6 + i * 1.3,
            a * 0.85 + 0.9,
            a,
            petals[i],
            m.amp * 0.9,
          )
        }
    }
    for (const e of gusts) {
      const u = (t - e.at) / e.life
      const a = e.angle + 2.9 * u + sin(e.angle + u * 2)
      const x = e.x + u * e.vx + sin(a) * 45 * u,
        y = e.y - u * e.vy + 135 * u * u + cos(a) * 18 * u
      leaf(x, y, e.length, a + e.vx * 0.004, e.angle + u * 6, e.color, clip((1 - u) * 2.2))
    }
  }

  const stars = seeds
    .slice(0, 176)
    .map((s) => ({ x: s.u * W, y: s.v * 594, f: s.f, k: s.k, c: s.c }))
  function jewel(x: number, y: number, size: number, a: number, star = false) {
    if (a < 0.04) return
    spot(x, y, size * 5.2, '#4dd3ff', a * 0.29)
    dot(x, y, size, '#e0ffff', a)
    if (star) ray(x, y, size * 3.15, size * 4, '#eeffff', a)
  }
  function night() {
    const k = phase
    // Thin, slightly offset bands of aurora. The glow follows the sky rather than the cards.
    g.save()
    g.globalCompositeOperation = 'screen'
    for (let i = 0; i < 7; i++) {
      const offset = sin(i * 0.58 + k * 0.58) * 22
      const grad = g.createLinearGradient(0, 442, 1200, 54)
      grad.addColorStop(0, '#20f7c900')
      grad.addColorStop(0.18, '#10c8be')
      grad.addColorStop(0.44, '#1b989f')
      grad.addColorStop(0.72, '#3789ad')
      grad.addColorStop(1, '#4075ba00')
      g.globalAlpha = clip(amount * (0.019 + i * 0.0029))
      g.fillStyle = grad
      g.beginPath()
      function h(x: number) {
        return (
          440 -
          x * 0.29 +
          38 * sin(x * 0.0068 + k * 0.54) +
          i * 3.4 +
          offset +
          12 * sin(x * 0.012 - k * 0.76 + i * 0.18) +
          near(x, 412 - x * 0.29, 220) * 52
        )
      }
      for (let x = -5; x < 1210; x += 8) g.lineTo(x, h(x))
      for (let x = 1211; x >= -6; x -= 8)
        g.lineTo(x, h(x) - 18 - 20 * (0.5 + 0.5 * sin(x * 0.017 + k * 0.5 + i * 0.77)) - i * 8)
      g.closePath()
      g.fill()
    }
    for (let x = 2; x < W; x += 5) {
      const y = 450 - x * 0.3 + 45 * sin(x * 0.0068 + k * 0.54) + 18 * cos(k * 0.65 + x * 0.012)
      const len = 42 + 47 * (0.5 + 0.5 * sin(x * 0.032 + k * 0.4))
      const c = clip(0.5 + 0.5 * cos(x * 0.081 + k * 0.38)) ** 2
      const d = clip((1 - cos(x * 0.0081 + k * 0.75)) * 0.48)
      g.globalAlpha = clip(amount * (0.018 + 0.072 * c) * d)
      const gr = g.createLinearGradient(x, y, x + 12, y - len)
      gr.addColorStop(0, '#44f5ce00')
      gr.addColorStop(0.21, '#28fbd2')
      gr.addColorStop(1, '#85eacd00')
      g.lineWidth = 3.5
      g.strokeStyle = gr
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + 12, y - len)
      g.stroke()
    }
    g.restore()
    for (const s of stars) {
      const x = s.x + 2.9 * cos(k * 0.24 + s.f),
        y = s.y + 2.8 * sin(s.f + k * 0.3)
      const glow = 0.36 + 0.6 * (0.5 + 0.5 * cos(k * (1.2 + s.c * 1.5) + s.f * 3)) ** 3
      if (s.k > 0.915) jewel(x, y, 0.7 + 0.6 * s.c, glow * amount, s.c > 0.76)
      else dot(x, y, 0.46 + 0.69 * s.c, s.k < 0.4 ? '#b1deff' : '#fff7e5', glow * amount)
    }
    for (let i = 0; i < 65; i++) {
      const s = seeds[i],
        x = 120 + s.u * 885 + sin(s.f + k * 0.56) * 12,
        y = 726 + s.v * 145 + sin(s.f + 2 * k) * 2
      const f = clip(0.39 + 0.57 * sin(k * (1 + s.k) + s.f * 2)) ** 2
      stroked(x, y, x + 3 + f * 18, y, 0.7 + s.v, '#69cfea', f * amount * 0.45)
    }
    if (m.amp > 0.015) {
      const x = m.sx,
        y = m.sy
      spot(x, y, 151, '#4796d4', m.amp * amount * 0.2)
      spot(x, y, 45, '#17e6ce', m.amp * 0.24)
      const points = stars.map((s) => ({
        x: s.x + 2.9 * cos(k * 0.24 + s.f),
        y: s.y + 2.8 * sin(s.f + k * 0.3),
      }))
      const candidates = points
        .map((s) => ({ ...s, d: hypot(x - s.x, y - s.y) }))
        .filter((s) => s.d < 156 && s.d > 12)
        .sort((a, b) => a.d - b.d)
        .slice(0, 9)
      if (candidates.length < 4) {
        for (let i = 0; i < 6; i++) {
          const a = (i * TAU) / 6 + sin(i * 4) * 0.32 + k * 0.13,
            r = 40 + ((i * 29) % 68)
          candidates.push({ x: x + cos(a) * r, y: y + sin(a) * r, d: r })
        }
      }
      const set = [{ x, y, d: 0 }],
        links = []
      // Connect nearby stars without crossing lines or an all-to-all web.
      for (const s of candidates) {
        if (set.some((b) => hypot(b.x - s.x, b.y - s.y) < 23)) continue
        let start = set[0],
          best = s.d
        for (const b of set) {
          const z = hypot(b.x - s.x, b.y - s.y)
          if (z < best) {
            start = b
            best = z
          }
        }
        links.push([start, s])
        set.push(s)
        if (set.length > 5) break
      }
      for (const [u, v] of links) {
        const a = clip(m.amp * (1 - (0.5 * v.d) / 160) * amount)
        stroked(u.x, u.y, v.x, v.y, 1.06, '#8fedfa', a * 0.88)
        jewel(v.x, v.y, 1.68, a, v.d > 72)
      }
      jewel(x, y, 1.8, m.amp, true)
    }
    function comet(x: number, y: number, u: number, len: number, sw: number, dir = 1) {
      if (u < 0 || u > 1) return
      const d = 1.45 * u - 0.45 * u * u - 0.49
      const a = clip(8 * u) * clip((1 - u) * 2) * amount
      const px = x - len * d * dir,
        py = y + len * d * 0.39
      const tail = min(len * 0.42, u * len * 1.2) * (1 - 0.38 * u)
      if (tail < 0.1) return
      const gr = g.createLinearGradient(px, py, px + dir * tail, py - tail * 0.39)
      gr.addColorStop(0, '#ffffff')
      gr.addColorStop(0.22, '#a2faff')
      gr.addColorStop(0.7, '#70b6fb66')
      gr.addColorStop(1, '#58a6fe00')
      g.save()
      g.globalAlpha = clip(a)
      g.strokeStyle = gr
      g.lineWidth = sw
      g.beginPath()
      g.moveTo(px, py)
      g.lineTo(px + dir * tail, py - tail * 0.39)
      g.stroke()
      g.restore()
      jewel(px, py, sw * 1.14, a, true)
      for (let i = 0; i < 14; i++) {
        const t = seeds[i].v * tail
        dot(
          px + dir * t,
          py - 0.39 * t + sin(seeds[i].f * 2) * u * 12,
          0.6 + seeds[i].c,
          '#d3faff',
          a * (1 - t / tail) * 0.88,
        )
      }
    }
    if (!impulses.some((s) => s.type === 'star'))
      comet(740, 113, wrap(k + 6.6, 8.8) / 1.18, 360, 1.46)
    for (const s of impulses) {
      const v = (t - s.at) / s.life
      if (s.type !== 'star') continue
      comet(s.x, s.y, clip(v * 1.58), 486, 2.3, s.x < 235 ? -1 : 1)
      const a = clip(1 - v) * amount
      for (let i = 0; i < 15; i++) {
        const b = s.seed + (TAU * i) / 15,
          d = (29 + seeds[i].k * 89) * (1 - pow(1 - v, 3))
        jewel(s.x + cos(b) * d, s.y + sin(b) * d, 1.18 * seeds[i].c + 0.53, a * a, i % 6 === 0)
      }
    }
    for (const s of trail) {
      const u = (t - s.at) / s.life
      if (u > 1) continue
      const a = clip(1 - u) ** 1.22
      jewel(s.x + u * s.dx, s.y + u * s.dy, 1.03 * a + 0.48, a * 0.86, s.c > 0.92)
    }
  }

  function refraction() {
    const k = phase
    const shade = ['#c3e6ff', '#ffffff', '#edfaff', '#fff5d6']
    function elevation(x: number, i: number) {
      const f = x / 1200
      const y =
        562 +
        74 * sin(f * 4.85 - 0.64) -
        395 * max(0, f) ** 4.2 +
        i * 6.4 +
        27 * sin(k * 0.62 + f * 6 + i * 0.034)
      const delta = near(x, y, 240)
      let py = y + delta * delta * (12 + 47 * Math.tanh((y - m.sy) / 34))
      for (const e of impulses) {
        if (e.type !== 'glass') continue
        const v = (t - e.at) / e.life,
          r = hypot(x - e.x, y - e.y)
        const d = r - 311 * v
        if (abs(d) < 102) py += 18 * sin(d * 0.062) * exp((-d * d) / 1500) * (1 - v)
      }
      return py
    }
    for (let i = -12; i < 32; i++) {
      const sh = 0.5 + 0.5 * sin(k * 1.35 - i * 0.32)
      const gr = g.createLinearGradient(0, 0, W, 0)
      gr.addColorStop(0, '#91f1ff22')
      gr.addColorStop(0.18, '#e6f4ff')
      gr.addColorStop(0.56, '#ffffffb8')
      gr.addColorStop(0.8, '#ffe5c0')
      gr.addColorStop(1, '#fcfdff22')
      g.strokeStyle = gr
      g.globalAlpha = clip(amount * (0.03 + sh ** 4 * 0.54))
      g.lineWidth = 0.68 + sh * 1.22
      g.beginPath()
      for (let x = 0; x <= 1200; x += 12) g.lineTo(x, elevation(x, i))
      g.stroke()
    }
    g.globalAlpha = 1
    for (let j = 0; j < 14; j++) {
      const s = seeds[j],
        x = wrap(s.u * 1350 + k * (35 + 39 * s.c), 1350) - 74,
        y = elevation(x, Math.round(s.k * 40 - 11))
      const a = (0.5 + 0.5 * sin(s.f + k * 1.94)) ** 3 * amount
      spot(x, y, 25, shade[j % 4], a * 0.8, 12)
      ray(x, y, 5 + 8 * s.k, 7 + 12 * s.k, '#ffffff', a)
    }
    spot(900 + 260 * cos(k * 0.21), 173 + 76 * sin(k * 0.38), 285, '#ffe3be', 0.37 * amount)
    spot(240 + 183 * sin(k * 0.26), 278 + 81 * cos(k * 0.22), 238, '#ffffff', 0.3 * amount)
    const spectral = ['#398dff', '#35d4ff', '#ffffff', '#ffbf66', '#ff85a3']
    function lens(x: number, y: number, r: number, a: number, tick: number, ring: boolean) {
      if (a < 0.022) return
      const angle = tick * 0.62
      spot(x, y, 1.25 * r, '#fefdff', a * 0.44)
      for (let i = 0; i < 5; i++) {
        const z = (i - 2) * (ring ? 2.8 : 2.25)
        for (let n = 0; n < 3; n++) {
          const th = angle + (n * TAU) / 3 + i * 0.028
          arc(
            x,
            y,
            r + z,
            (r + z) * (ring ? 0.86 : 0.98),
            th,
            th + 1.22,
            ring ? 1.85 : 1.36,
            spectral[i],
            a * (i === 2 ? 0.98 : 0.5),
            -0.26,
          )
        }
      }
      const sunX = x + cos(angle + 0.5) * r,
        sunY = y + sin(angle + 0.5) * r * (ring ? 0.86 : 0.98)
      spot(sunX, sunY, 23, '#ffda9c', a * 0.8)
      ray(sunX, sunY, 9, 13, '#ffffff', a)
      arc(x, y, r, r, 0.12, TAU, 1.15, '#ffffff', 0.6 * a)
    }
    if (m.amp > 0.035) {
      const q = clip(m.amp * amount)
      const x = m.sx,
        y = m.sy,
        a = phase * 0.9
      spot(x - 22, y - 15, 92, '#70d6ff', q * 0.46)
      spot(x + 30, y + 8, 78, '#ffb692', q * 0.44)
      lens(x, y, (42 + sin(a * 1.3) * 4) * (0.68 + 0.32 * q), q * 0.94, phase, false)
      const gr = g.createLinearGradient(x - 133, y + 60, x + 133, y - 60)
      gr.addColorStop(0, '#ffffff00')
      gr.addColorStop(0.47, '#ffffff')
      gr.addColorStop(1, '#ffffff00')
      stroked(x - 133, y + 60, x + 133, y - 60, 1.3, gr, q * 0.99)
      spot(x, y, 64, '#ffffff', q * 0.83)
    }
    for (const e of impulses)
      if (e.type === 'glass') {
        const u = (t - e.at) / e.life
        for (let i = 0; i < 3; i++) {
          const v = u - i * 0.12
          if (v > 0)
            lens(
              e.x,
              e.y,
              14 + (1 - (1 - v) ** 2) * 182,
              amount * clip(1 - u) ** 1.25 * (1 - i * 0.25),
              v * 2.55 + i * 0.21,
              true,
            )
        }
      }
    for (const e of trail) {
      const u = (t - e.at) / e.life,
        v = clip(1 - u) ** 2
      if (e.c > 0.45) ray(e.x + e.dx * u, e.y + e.dy * u, v * 4, v * 7, '#ffffff', v)
      else dot(e.x, e.y, 2 * clip(1 - u), spectral[Math.floor(e.c * 10)], v)
    }
  }
  const ink = ['#ff7745', '#ffcc3f', '#5f88e8', '#8ac09b', '#ad96ed', '#f58e92']
  const chips = [
    [63, 158],
    [177, 237],
    [355, 113],
    [447, 211],
    [733, 112],
    [937, 127],
    [1145, 117],
    [119, 507],
    [322, 520],
    [786, 386],
    [1123, 700],
    [950, 739],
    [769, 683],
    [639, 801],
    [440, 711],
    [58, 753],
    [219, 774],
    [795, 273],
    [875, 403],
    [588, 392],
    [112, 279],
    [43, 386],
    [999, 412],
    [680, 677],
  ]
  function cut(
    x: number,
    y: number,
    r: number,
    kind: number,
    angle: number,
    flip: number,
    col: string,
    alpha: number,
  ) {
    if (alpha < 0.02) return
    g.save()
    g.globalAlpha = clip(alpha)
    g.translate(x, y)
    g.rotate(angle)
    g.scale(1, 0.16 + 0.84 * abs(cos(flip)))
    g.lineWidth = 1.3
    g.strokeStyle = '#38352b'
    g.fillStyle = col
    g.beginPath()
    if (kind === 0) g.arc(0, 0, r, 0, TAU)
    if (kind === 1) {
      g.moveTo(0, -r * 1.2)
      g.lineTo(r, r * 0.72)
      g.lineTo(-r, r * 0.72)
      g.closePath()
    }
    if (kind === 2) {
      g.rect(-r, -r * 0.45, r * 2, r * 0.9)
    }
    if (kind === 3) {
      for (let i = 0; i < 24; i++) {
        const a = (i * TAU) / 24,
          b = i % 2 === 0 ? r * 1.15 : r * 0.51
        g.lineTo(b * cos(a), b * sin(a))
      }
      g.closePath()
    }
    if (kind === 4) {
      g.moveTo(-r, 0)
      g.arc(0, 0, r, Math.PI, TAU)
      g.lineTo(-r, 0)
      g.closePath()
    }
    if (kind === 5) {
      g.save()
      g.strokeStyle = col
      g.lineWidth = 2.4
      g.moveTo(-r * 1.7, 0)
      g.bezierCurveTo(-r * 0.68, -r * 1.6, r * 0.28, r * 1.56, r * 1.7, 0)
      g.stroke()
      g.restore()
    } else {
      g.fill()
      g.stroke()
    }
    g.restore()
  }
  function paper() {
    const k = phase
    const speed = hypot(m.vx, m.vy),
      size = 105 + clip(speed / 770) * 28
    if (m.amp > 0.01) {
      const x = m.sx,
        y = m.sy
      const gx = Math.round((x + 4) / 26),
        gy = Math.round((y + 6) / 26)
      for (let i = gx - 5; i <= gx + 5; i++)
        for (let j = gy - 5; j <= gy + 5; j++) {
          const a = i * 26 - 4,
            b = j * 26 - 6,
            u = hypot(x - a, y - b)
          const p = clip(1 - u / size)
          if (!p) continue
          const bright = clip(p * 1.6) * m.amp
          const dx = (a - x) * p * 0.72,
            dy = (b - y) * p * 0.72
          const shade = ink[Math.abs(i * 27 + 7 * j) % ink.length]
          dot(a + dx, b + dy, 0.64 + p * 2.68, p > 0.56 ? shade : '#523d23', bright * amount)
          if (p > 0.67) stroked(a, b, a + dx, b + dy, 1, shade, bright * 0.62)
        }
    }
    chips.forEach(([x, y], i) => {
      const p = near(x, y, 145),
        s = seeds[i + 15]
      const j = 0.4 + sin(k * 0.69 + s.f) * 0.5
      const dx = sin(s.f + k * 0.46) * 4 * amount + p * (x - m.sx) * 0.52
      const dy = j * 7.2 * amount + p * (y - m.sy) * 0.42 - 17 * p
      cut(
        x + dx,
        y + dy,
        4 + s.c * 4 + p * 3,
        i % 6,
        s.f * 0.8 + k * (i % 3 === 1 ? -0.105 : 0.092) + p * 2.32,
        s.c * 0.68 + j * 0.48 + p * 1.2,
        ink[(i * 3 + Math.floor(i / 3)) % 6],
        0.73 * amount + 0.31 * p,
      )
    })
    for (const s of trail) {
      const u = (t - s.at) / s.life,
        a = clip(1 - u)
      cut(
        s.x + s.dx * u,
        s.y + s.dy * u + 16 * u * u,
        3 + 4 * a,
        s.kind,
        u * 3.8 + s.c,
        u * 3,
        s.col,
        a * 0.88,
      )
    }
    for (const e of pieces) {
      const u = (t - e.at) / e.life,
        q = t - e.at
      const x = e.x + (e.vx * (1 - exp(-1.72 * q))) / 1.72,
        y = e.y + e.vy * q + 201 * q * q
      cut(
        x,
        y,
        e.size * (0.6 + 0.4 * clip(8 * u)),
        e.shape,
        e.angle + q * e.turn,
        e.rt * q + e.angle,
        e.color,
        clip(3.3 * (1 - u)),
      )
    }
    for (const s of impulses)
      if (s.type === 'print') {
        const u = (t - s.at) / s.life,
          a = clip(1 - u)
        cut(s.x, s.y, 10 + 15 * (1 - exp(-13 * u)), 3, u * 1.4, 0, '#ffcd48', clip(a * 1.75))
        dot(s.x, s.y, 4.5, '#2d281c', clip(a * 1.75))
      }
  }
  function custom() {
    const k = phase
    for (let i = 0; i < 45; i++) {
      const a = seeds[i],
        x = wrap(a.u * W + sin(a.f + k * 0.38) * 17, W),
        y = wrap(a.v * H - k * (6 + 11 * a.k), H)
      const p = (0.5 + 0.5 * cos(k * 1.73 + a.f)) ** 1.7 * amount * 0.72
      spot(x, y, 7, '#fff6db', p * 0.36)
      dot(x, y, 1.5 * a.c + 0.5, '#fffcf1', p)
    }
    if (m.amp > 0.04) spot(m.sx, m.sy, 130, '#fffbee', m.amp * 0.34 * amount)
    for (const e of impulses)
      if (e.type === 'soft') {
        const u = (t - e.at) / e.life,
          r = 120 * (1 - (1 - u) ** 2)
        arc(e.x, e.y, r, r, 0, TAU, 1.8, '#ffffff', clip(1 - u))
        arc(e.x, e.y, 0.75 * r, 0.75 * r, 0, TAU, 1, '#ffedce', clip(1 - u) ** 1.2)
      }
  }

  const push = <T>(arr: T[], p: T, limit: number) => {
    arr.push(p)
    if (arr.length > limit) arr.splice(0, arr.length - limit)
  }
  function wave(type: Pulse['type'], x: number, y: number, life: number, click = false) {
    push(impulses, { type, x, y, at: t, life, click, seed: rand() * TAU }, 14)
  }
  function breeze(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++)
      push(
        gusts,
        {
          x,
          y,
          at: t,
          life: 1.45 + rand() * 0.72,
          vx: (rand() - 0.47) * 296,
          vy: rand() * 151 + 49,
          angle: rand() * TAU,
          color: petals[Math.floor(rand() * 7)],
          length: 8 + rand() * 9,
        },
        35,
      )
  }
  function move(x: number, y: number) {
    if (!reactive || still || muted || !strength) return
    const d = hypot(x - m.px, y - m.py)
    if (!m.inside) {
      m.amp = 0
      m.sx = x
      m.sy = y
      m.vx = m.vy = 0
      m.stamp = t
      idleAt = t
    }
    if (m.inside && d > 1.4) {
      idleAt = t
      if (skin === 0 && inLake(x, y) && t - lastWake > 0.126 && d > 5) {
        wave('water', x, y, 1.03, false)
        lastWake = t
      }
      if (
        skin !== 0 &&
        skin !== 4 &&
        t - lastPuff > (skin === 3 ? 0.082 : skin === 1 ? 0.031 : 0.019)
      ) {
        const n = skin === 3 ? 1 : skin === 1 ? min(3, Math.ceil(d / 14)) : min(5, Math.ceil(d / 6))
        for (let j = 1; j <= n; j++)
          push(
            trail,
            {
              x: mix(m.px, x, j / n),
              y: mix(m.py, y, j / n),
              at: t,
              dx: (rand() - 0.5) * 38,
              dy: (rand() - 0.52) * 32,
              c: rand(),
              life: 0.44 + rand() * 0.37,
              kind: Math.floor(rand() * 6),
              col: ink[Math.floor(rand() * ink.length)],
            },
            64,
          )
        lastPuff = t
      }
    }
    m.x = m.px = x
    m.y = m.py = y
    m.inside = true
    m.stamp = t
    schedule()
  }
  function tap(x: number, y: number) {
    if (still || !reactive || muted || !strength) return
    idleAt = t
    if (skin === 0) {
      if (inLake(x, y)) {
        wave('water', x, y, 2.32, true)
        lastWake = t
      } else breeze(x, y, Math.ceil(9 * amount))
    }
    if (skin === 1) wave('star', x, y, 1.44, true)
    if (skin === 2) wave('glass', x, y, 1.62, true)
    if (skin === 3) {
      wave('print', x, y, 1.17, true)
      for (let j = 0; j < Math.round(16 * amount); j++) {
        const a = TAU * rand(),
          p = 120 + rand() * 193
        push(
          pieces,
          {
            x,
            y,
            vx: p * cos(a),
            vy: -86 + sin(a) * p * 0.69,
            at: t,
            life: 1.1 + rand() * 0.48,
            shape: j % 6,
            angle: TAU * rand(),
            turn: (rand() - 0.5) * 14,
            rt: 1.3 + rand() * 6.55,
            color: ink[j % 6],
            size: 5 + rand() * 8,
          },
          64,
        )
      }
    }
    if (skin === 4) wave('soft', x, y, 1.5, true)
    schedule()
  }
  function leave() {
    m.inside = false
  }
  function reset() {
    m.inside = false
    m.amp = m.vx = m.vy = 0
    lastWake = lastPuff = t - 4
    idleAt = t
    trail = []
    impulses = []
    pieces = []
    gusts = []
  }
  function draw(dt: number) {
    t += dt
    phase += dt * pace
    const oldX = m.sx,
      oldY = m.sy
    const follow = 1 - exp(-dt * 25)
    m.sx = mix(oldX, m.x, follow)
    m.sy = mix(oldY, m.y, follow)
    m.vx = (m.sx - oldX) / max(0.006, dt)
    m.vy = (m.sy - oldY) / max(0.006, dt)
    const weight = m.inside && reactive && !muted ? 1 - smooth((t - m.stamp - 1.45) / 1.1) : 0
    m.amp = mix(m.amp, weight, 1 - exp(-dt * 11))
    const alive = (e: Particle) => t < e.at + e.life
    trail = trail.filter(alive)
    pieces = pieces.filter(alive)
    gusts = gusts.filter(alive)
    impulses = impulses.filter(alive)
    g.clearRect(0, 0, W, H)
    const slot = [pine, night, refraction, paper, custom][skin]
    slot()
  }
  function schedule() {
    if (!raf && !still && strength && !document.hidden && !muted) raf = requestAnimationFrame(tick)
  }
  function tick(now: number) {
    raf = 0
    if (!strength || still || muted || document.hidden) return
    const elapsed = previous < 0 ? 1 / 60 : (now - previous) / 1000
    const fps =
      t - idleAt > 5.4
        ? document.hasFocus()
          ? 15
          : 8
        : m.inside || trail.length || impulses.length || pieces.length
          ? 60
          : 24
    if (previous < 0 || elapsed >= 1 / fps - 0.002) {
      draw(clip(elapsed, 0.001, 0.12))
      previous = now
    }
    schedule()
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    previous = -1
  }
  function setPower(p: number) {
    strength = p
    still = !p
    amount = [0, 0.62, 1, 1.36][p]
    pace = [0, 0.73, 1, 1.35][p]
    stop()
    if (still) {
      reset()
      g.clearRect(0, 0, W, H)
    } else schedule()
  }
  function setSkin(s: number) {
    skin = s
    reset()
    g.clearRect(0, 0, W, H)
    if (!still && !muted) draw(0)
    schedule()
  }
  function silence(b: boolean) {
    if (b === muted) {
      if (!b) schedule()
      return
    }
    muted = b
    leave()
    if (b) {
      stop()
      reset()
      g.clearRect(0, 0, W, H)
    } else schedule()
  }
  function setFollow(v: boolean) {
    reactive = v
    if (!reactive) {
      reset()
      if (!still && !muted) draw(0)
    }
  }
  const observer = new ResizeObserver(() => {
    resize()
    schedule()
  })
  observer.observe(canvas)
  resize()
  return {
    move,
    tap,
    leave,
    setSkin,
    setPower,
    setFollow,
    silence,
    destroy() {
      observer.disconnect()
      stop()
    },
  }
}
