import type { Theme } from './settings'

// A stationary illustration drawn at the actual aspect ratio. The distant
// shore and its reflection share the same sampled outline. Only small
// highlights and pointer feedback move; this layer never follows the camera.
type Brush = CanvasRenderingContext2D
type Point = [number, number]
type Stops = [number, string][]

function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
const tau = Math.PI * 2
function paint(g: Brush, w: number, h: number, theme: Theme, preview: boolean) {
  const rand = random(261223)
  const night = theme === 'night'
  const ink = (day: string, dusk: string) => (night ? dusk : day)
  const unit = Math.min(h, w * 1.2) / 800
  function gradient(x: number, y: number, right: number, bottom: number, stops: Stops) {
    const fill = g.createLinearGradient(x, y, right, bottom)
    for (const [at, color] of stops) fill.addColorStop(at, color)
    return fill
  }
  function wash(y: number, bottom: number, stops: Stops) {
    g.fillStyle = gradient(0, y, 0, bottom, stops)
    g.fillRect(0, y, w, bottom - y)
  }
  function halo(x: number, y: number, rx: number, ry: number, light: string) {
    g.save()
    g.translate(x, y)
    g.scale(rx, ry)
    const fill = g.createRadialGradient(0, 0, 0, 0, 0, 1)
    fill.addColorStop(0, light)
    fill.addColorStop(1, light.slice(0, 7) + '00')
    g.fillStyle = fill
    g.fillRect(-1, -1, 2, 2)
    g.restore()
  }
  function circle(x: number, y: number, radius: number, color: string | CanvasGradient) {
    g.fillStyle = color
    g.beginPath()
    g.arc(x, y, radius, 0, tau)
    g.fill()
  }
  function shape(pts: Point[], color: string | CanvasGradient) {
    g.fillStyle = color
    g.beginPath()
    for (const [x, y] of pts) g.lineTo(x, y)
    g.closePath()
    g.fill()
  }
  function grain(power: number) {
    if (preview) return
    // A small repeating tile of irregular luminance avoids large pixel reads.
    const chip = document.createElement('canvas')
    chip.width = chip.height = 137
    const ctx = chip.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(137, 137)
    const rng = random(801)
    for (let i = 0; i < image.data.length; i += 4) {
      const v = rng() < 0.5 ? 0 : 255
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v
      image.data[i + 3] = power * rng() ** 2
    }
    ctx.putImageData(image, 0, 0)
    const pattern = g.createPattern(chip, 'repeat')
    if (!pattern) return
    g.save()
    g.resetTransform()
    g.fillStyle = pattern
    g.fillRect(0, 0, g.canvas.width, g.canvas.height)
    g.restore()
  }

  if (theme === 'prism') {
    wash(0, h, [
      [0, '#dae8f8'],
      [0.55, '#f4f8ff'],
      [1, '#d6e3fb'],
    ])
    halo(0.89 * w, 0.28 * h, 0.43 * w, 0.72 * h, '#ffefe9d9')
    halo(0.03 * w, 0.53 * h, 0.45 * w, 0.54 * h, '#b6e8ece0')
    for (let i = 0; i < 4; i++) {
      const upper = i % 2 === 0
      const flip = i > 1
      g.save()
      if (flip) {
        g.translate(w, h)
        g.rotate(Math.PI)
      }
      const y = upper ? 0.88 : 0.96
      g.beginPath()
      g.moveTo(-0.08 * w, (y - 0.19) * h)
      g.bezierCurveTo(w * 0.21, h * (y + 0.19), w * 0.65, h * (y - 0.05), w * 1.08, h * (y - 0.39))
      g.lineTo(w * 1.08, h * 1.08)
      g.lineTo(-0.08 * w, h * 1.08)
      g.closePath()
      g.fillStyle = gradient(0, h, w, 0.72 * h, [
        [0, upper ? '#93bbf453' : '#9acde87a'],
        [0.25, '#f8fcffba'],
        [0.56, '#b6c6f261'],
        [0.85, upper ? '#ffcdaf66' : '#c3cdf390'],
        [1, '#f9fafb6d'],
      ])
      g.fill()
      g.lineWidth = 0.95 * unit
      g.strokeStyle = '#ffffffb5'
      g.stroke()
      g.restore()
    }
    grain(6)
    return
  }
  if (theme === 'paper') {
    wash(0, h, [
      [0, '#fffdf5'],
      [1, '#f5f1e6'],
    ])
    const step = preview ? w / 14 : 32
    g.fillStyle = '#b1a99144'
    for (let x = -2; x < w; x += step) g.fillRect(x, 0, 0.65, h)
    for (let y = 4; y < h; y += step) g.fillRect(0, y, w, 0.65)
    // Trim the shapes at the page edge like offset colour plates.
    circle(0.965 * w, 0.95 * h, 119 * unit, '#f9ce53aa')
    circle(0.965 * w + 6 * unit, 0.95 * h - 4 * unit, 78 * unit, '#ff987aa8')
    shape(
      [
        [0, h * 0.95],
        [0.11 * w, h],
        [0, h],
      ],
      '#83b19894',
    )
    shape(
      [
        [0, h * 0.82],
        [0.06 * w, h],
        [0, h],
      ],
      '#7595da77',
    )
    grain(12)
    return
  }

  // Air, the distant light source and a little atmospheric scattering.
  const water = h * 0.787
  const sunX = w * 0.827,
    sunY = h * (night ? 0.208 : 0.246)
  const r = unit * (night ? 25 : 31)
  wash(
    0,
    h,
    night
      ? [
          [0, '#0d1c34'],
          [0.45, '#1b3554'],
          [0.66, '#345771'],
          [0.785, '#849796'],
          [1, '#182e45'],
        ]
      : [
          [0, '#d2e8e7'],
          [0.38, '#e9f2ec'],
          [0.62, '#f5f4e9'],
          [0.786, '#ffe7c9'],
          [1, '#b5d7d0'],
        ],
  )
  halo(sunX, h * 0.54, w * 0.6, h * 0.71, ink('#ffe9cfcc', '#57669c38'))
  halo(sunX, sunY, r * 5, r * 5, ink('#fff4dbf0', '#96deff24'))
  if (night) {
    // Let the blue-green sky glow recede diagonally behind the crescent.
    g.save()
    g.translate(w * 0.91, h * 0.145)
    g.rotate(-0.42)
    halo(0, 0, w * 0.47, h * 0.155, '#52d7ce24')
    halo(w * 0.09, h * 0.006, w * 0.34, h * 0.068, '#76ddc41b')
    halo(-w * 0.09, -h * 0.088, w * 0.38, h * 0.099, '#6e8bea19')
    g.restore()
    const sky = random(68)
    for (let i = 0; i < (preview ? 45 : 165); i++) {
      const x = sky() * w,
        y = h * sky() ** 1.28 * 0.6
      if (Math.hypot(x - sunX, y - sunY) < r * 1.2) continue
      g.globalAlpha = (0.17 + sky() ** 3 * 0.63) * (1 - y / h)
      circle(x, y, (0.35 + sky() ** 4 * 0.94) * unit, '#ddf4ff')
    }
    g.globalAlpha = 1
    // The crescent is cut from a disc with two arcs, without covering up
    // any of the sky or stars with a flat background colour.
    g.save()
    g.translate(sunX, sunY)
    g.rotate(-0.66)
    g.beginPath()
    g.arc(0, 0, r, -Math.PI * 0.44, Math.PI * 0.44)
    g.bezierCurveTo(r * 0.99, r * 0.43, r * 0.99, -r * 0.43, r * 0.187, -r * 0.982)
    g.closePath()
    g.fillStyle = '#fff3cf'
    g.fill()
    g.restore()
    halo(sunX, sunY, r * 1.6, r * 1.6, '#ffecb729')
  } else {
    circle(
      sunX,
      sunY,
      r,
      gradient(0, sunY - r, 0, sunY + r, [
        [0, '#eea373'],
        [1, '#f8cd9b'],
      ]),
    )
    halo(sunX - r * 0.65, sunY + r * 0.78, r * 2.55, r * 0.24, '#fff7e9bd')
    halo(sunX + r * 0.9, sunY + r * 0.56, r * 1.8, r * 0.085, '#fffff1bc')
    // Three distant swifts, sized and tilted independently.
    if (!preview)
      for (const [x, y, size, angle] of [
        [0.738, 0.338, 1, 0.18],
        [0.715, 0.325, 0.71, -0.34],
        [0.763, 0.317, 0.52, 0.35],
      ]) {
        g.save()
        g.translate(w * x, h * y)
        g.rotate(angle)
        g.scale(unit * size, unit * size)
        g.fillStyle = '#4e706fa6'
        g.beginPath()
        g.moveTo(-10, -3)
        g.quadraticCurveTo(-4, -4, 0, 0)
        g.quadraticCurveTo(3, -6, 11, -6)
        g.quadraticCurveTo(3, -4, 0.5, 2.7)
        g.quadraticCurveTo(-4, -2, -10, -3)
        g.fill()
        g.restore()
      }
  }
  for (const [cx, cy, length, slope] of [
    [0.09, 0.34, 0.27, -0.04],
    [0.97, 0.44, 0.2, 0.058],
    [0.69, 0.485, 0.14, -0.035],
  ]) {
    g.save()
    g.translate(cx * w, cy * h)
    g.rotate(slope)
    halo(0, 0, length * w, 21 * unit, ink('#ffffff48', '#a8d7f00b'))
    halo(0.065 * w, -5 * unit, length * w * 0.7, 9 * unit, ink('#ffffff54', '#99d3de08'))
    g.restore()
  }

  // Interpolate the low-frequency silhouette, then break the ridge at three
  // scales. This also permits panoramic and portrait windows without cropping.
  function profile(points: number[], roughness: number, seed: number) {
    const rng = random(seed)
    const bands = [26, 98, 401, 930].map((n) => Array.from({ length: n }, () => rng() - 0.5))
    function at(row: number[], u: number) {
      const pos = Math.min(0.999999, Math.max(0, u)) * (row.length - 1)
      const i = Math.floor(pos),
        a = pos - i
      return row[i] + (row[i + 1] - row[i]) * a * a * (3 - 2 * a)
    }
    return (x: number) => {
      const p = x / w
      return (
        h * at(points, p) +
        unit *
          roughness *
          (at(bands[0], p) +
            0.44 * at(bands[1], p) +
            0.19 * at(bands[2], p) +
            0.09 * at(bands[3], p))
      )
    }
  }
  function ridge(
    heights: number[],
    shade: string,
    fog: string,
    rough: number,
    seed: number,
    base = water,
  ) {
    const sample = profile(heights, rough, seed)
    const first = Math.min(...heights) * h
    g.fillStyle = gradient(0, first, 0, Math.max(first + 1, base), [
      [0, shade],
      [1, fog],
    ])
    g.beginPath()
    g.moveTo(0, base)
    for (let x = 0; x <= w + 1; x += preview ? 3 : 1) g.lineTo(x, Math.min(base, sample(x)))
    g.lineTo(w + 1, base)
    g.closePath()
    g.fill()
    return sample
  }
  ridge(
    [
      0.536, 0.562, 0.559, 0.599, 0.645, 0.632, 0.654, 0.695, 0.687, 0.706, 0.686, 0.642, 0.62,
      0.585, 0.601, 0.556, 0.546,
    ],
    ink('#aacbcc', '#294566'),
    ink('#eef1df', '#798395'),
    25,
    51,
  )
  ridge(
    [
      0.61, 0.614, 0.643, 0.646, 0.682, 0.717, 0.723, 0.76, 0.735, 0.721, 0.69, 0.672, 0.666, 0.613,
      0.642, 0.615,
    ],
    ink('#9cbfc0', '#263e5c'),
    ink('#e5eadd', '#5c7885'),
    20,
    11,
  )
  halo(0.184 * w, 0.672 * h, w * 0.43, 32 * unit, ink('#fffbedac', '#b1d9ed27'))
  halo(0.836 * w, 0.684 * h, w * 0.337, 37 * unit, ink('#fff7dfc9', '#e1c0a733'))
  ridge(
    [
      0.651, 0.663, 0.695, 0.707, 0.724, 0.746, 0.761, 0.779, 0.77, 0.761, 0.742, 0.74, 0.723,
      0.694, 0.681, 0.666,
    ],
    ink('#82abae', '#213f57'),
    ink('#c8dcce', '#446772'),
    14,
    67,
  )
  halo(0.496 * w, 0.768 * h, w * 0.53, h * 0.096, ink('#fff9e5dd', '#ffdebd55'))
  halo(0.93 * w, 0.739 * h, w * 0.27, h * 0.051, ink('#fff3dcbf', '#e5baa52c'))

  wash(
    water,
    h,
    night
      ? [
          [0, '#597883'],
          [0.12, '#436577'],
          [0.52, '#24445d'],
          [1, '#142c43'],
        ]
      : [
          [0, '#f7ebd4'],
          [0.19, '#dce4d6'],
          [0.59, '#bcdad3'],
          [1, '#95bebf'],
        ],
  )
  halo(sunX, water, w * 0.15, h * 0.28, ink('#ffeac8cf', '#eaeec344'))
  const sea = random(4867)
  for (let i = 0; i < (preview ? 60 : 820); i++) {
    const d = sea(),
      x = sea() * w
    const y = water + d * (h - water),
      glow = sea() > 0.55
    g.fillStyle = glow ? ink('#ffffff63', '#a9e1ef35') : ink('#42767124', '#030c281a')
    g.fillRect(x, y, unit * (2 + sea() * (7 + 26 * d)), unit * (0.42 + sea() * 0.72))
  }
  for (let i = 0; i < 125; i++) {
    const d = sea(),
      x = sunX + (sea() - 0.5) * (sea() + 0.07) * (30 + 94 * d) * unit
    g.globalAlpha = (1 - d * 0.93) * (0.26 + sea() * 0.62)
    g.fillStyle = ink('#ffffef', '#f4e5bd')
    g.fillRect(
      x,
      water + (2 + 151 * d) * unit,
      (1 + sea() * (5 + 14 * d)) * unit,
      (0.55 + sea() * 1.19) * unit,
    )
  }
  g.globalAlpha = 1

  function pine(x: number, y: number, size: number, c: string) {
    if (size < 1) return
    const rng = rand
    g.fillStyle = c
    g.beginPath()
    g.moveTo(x, y - size)
    const count = preview || size < 16 ? 4 : 13
    const width = size * (0.11 + rng() * 0.11)
    for (let j = 1; j <= count; j++) {
      const f = j / count
      g.lineTo(x - width * f * (0.7 + 0.55 * rng()), y - size * (1 - f))
      g.lineTo(x - width * f * 0.35, y - size * (1 - f + 0.39 / count))
    }
    for (let j = count; j > 0; j--) {
      const f = j / count
      g.lineTo(x + width * f * (0.7 + 0.55 * rng()), y - size * (1 - f))
      g.lineTo(x + width * f * 0.27, y - size * (1 - f + 0.5 / count))
    }
    g.fill()
  }
  // Draw an inlet with a ragged pine line and a shorter, broken reflection.
  function bank(
    right: boolean,
    edge: number,
    high: number,
    base: number,
    col: string,
    foot: string,
    seed: number,
    trees: number,
  ) {
    g.save()
    if (right) {
      g.translate(w, 0)
      g.scale(-1, 1)
    }
    const length = w * edge,
      bottom = h * base
    const silhouette = profile([high, high + 0.009, base - 0.02, base, base], 12, seed)
    const points: Point[] = []
    const rng = random(seed)
    for (let x = 0; x <= length; x += preview ? 2 : 1) {
      const p = x / length
      const taper = (1 - p) ** 1.26
      const y =
        bottom -
        (bottom - high * h) * taper +
        ((silhouette(p * w) - h * base) * 0.12 + Math.sin(p * 16 + seed) * 5 * unit) *
          Math.sqrt(1 - p)
      points.push([x, y])
      if (rng() < 0.22)
        pine(x, y + 2 * unit, (trees * (0.2 + rng() ** 2 * 0.8) * taper + 2.2) * unit, col)
    }
    shape(
      [[0, bottom], ...points, [length, bottom]],
      gradient(0, high * h, 0, bottom, [
        [0, col],
        [1, foot],
      ]),
    )
    g.globalAlpha = 0.28
    shape(
      points
        .map(([x, y]) => [x, bottom + (bottom - y) * 0.71 + unit * (rng() - 0.5) * 2] as Point)
        .concat([[0, bottom]]),
      gradient(0, bottom, 0, bottom + (bottom - high * h) * 0.83, [
        [0, foot],
        [1, foot + '00'],
      ]),
    )
    g.globalAlpha = 1
    g.fillStyle = foot
    g.fillRect(0, bottom - 1, length, 1)
    for (let i = 0; i < 52; i++) {
      g.fillStyle = rng() < 0.52 ? ink('#32635d24', '#10172863') : ink('#f7f5ee91', '#ddeff852')
      g.fillRect(
        rng() * length,
        bottom + (rng() ** 2 * 25 + 1) * unit,
        unit * (2 + rng() * 16),
        unit * 0.81,
      )
    }
    g.restore()
  }
  bank(false, 0.394, 0.688, 0.792, ink('#749895', '#183548'), ink('#adc8bb', '#365060'), 133, 17)
  bank(true, 0.33, 0.716, 0.796, ink('#87a8a0', '#1c394f'), ink('#adc6b6', '#33495c'), 743, 12)
  bank(true, 0.185, 0.76, 0.828, ink('#427973', '#122c40'), ink('#80a397', '#243f53'), 452, 35)
  bank(false, 0.235, 0.707, 0.85, ink('#3a736d', '#142d40'), ink('#71978a', '#203f51'), 992, 54)
  if (night) {
    for (const [cx, cy] of [
      [0.109, 0.834],
      [0.128, 0.833],
      [0.938, 0.81],
      [0.957, 0.809],
    ]) {
      halo(cx * w, cy * h, 7 * unit, 6 * unit, '#ffbe6080')
      circle(cx * w, cy * h, 1.22 * unit, '#ffd190')
    }
  }
  // Close, steep banks are restricted to the two corners.
  for (const right of [false, true]) {
    g.save()
    if (right) {
      g.translate(w, 0)
      g.scale(-1, 1)
    }
    const reach = right ? 0.13 : 0.203
    const base = right ? 0.958 : 0.89
    const color = ink(right ? '#589089' : '#376b63', '#0f2539')
    function nearY(x: number) {
      const f = x / (w * reach)
      return (
        h * (base + (1.01 - base) * f) + unit * (Math.sin(f * 16) * 3 + Math.sin(f * 7 + 1) * 4)
      )
    }
    const edge: Point[] = []
    for (let x = 0; x < w * reach; x += 1.5) {
      const f = x / (w * reach)
      const y = nearY(x)
      if (rand() < 0.48)
        pine(x, y + 4 * unit, (1 - f) * unit * (right ? 45 : 95) * (0.23 + 0.85 * rand()), color)
      edge.push([x, y + unit * rand() * 3])
    }
    shape([[0, h], ...edge, [w * reach, h]], color)
    for (let j = 0; j < 38; j++) {
      const f = rand(),
        x = f * w * reach
      pine(
        x,
        nearY(x) + unit * (11 + rand() * 46),
        (1 - f) * unit * (right ? 45 : 108) * (0.34 + rand() * 0.8),
        ink(right ? '#487f7a' : '#2e5c55', '#0a1c2f'),
      )
    }
    g.restore()
  }
  grain(night ? 5 : 7)
}
export function paintVista(canvas: HTMLCanvasElement, theme: Theme, preview = false) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2700000 / (w * h)))
  const px = Math.ceil(w * ratio),
    py = Math.ceil(h * ratio)
  if (canvas.width === px && canvas.height === py && canvas.dataset.paint === theme) return
  canvas.width = px
  canvas.height = py
  const g = canvas.getContext('2d', { alpha: false })
  if (!g) return
  // Use the same virtual height for the small appearance menu thumbnails.
  const scale = py / 800
  g.setTransform(scale, 0, 0, scale, 0, 0)
  paint(g, px / scale, 800, theme, preview)
  canvas.dataset.paint = theme
}
