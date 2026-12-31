import type { Pose } from './camera'

// Material coordinates span a little more than the camera can ever see.
// Cells stay square regardless of aspect ratio. The grid travels with the
// surface, so a wake stays where it was painted when the map moves.
export const span = 1.36
export type Point = { x: number; y: number }
export function world(x: number, y: number, camera: Pose): Point {
  return { x: (x - 0.5 - camera.x) / camera.zoom, y: (y - 0.5 - camera.y) / camera.zoom }
}
const clamp = (x: number, max: number) => Math.max(-max, Math.min(max, x))

// A small incompressible flow solver, independent of rendering resolution.
// Velocity is in cells/second. The uploaded RGBA field contains accumulated
// material displacement (not velocity) and two advected pigments.
export class Flow {
  readonly w: number
  readonly h: number
  private readonly velocity: Float32Array
  private readonly scratch: Float32Array
  private readonly pressure: Float32Array
  private readonly divergence: Float32Array
  private readonly pigment: Float32Array
  private readonly pigmentScratch: Float32Array
  private readonly scale: number
  private readonly ink: boolean
  private life = 0

  constructor(aspect: number, ink: boolean) {
    const side = Math.min(ink ? 124 : 100, 212 / Math.max(aspect, 1 / aspect))
    const w = (this.w = Math.max(32, Math.round(side * Math.max(aspect, 1))))
    const h = (this.h = Math.max(32, Math.round(side * Math.max(1 / aspect, 1))))
    this.scale = Math.min(w, h) / span
    this.ink = ink
    const n = w * h
    this.velocity = new Float32Array(2 * n)
    this.scratch = new Float32Array(2 * n)
    this.pressure = new Float32Array(n)
    this.divergence = new Float32Array(n)
    this.pigment = new Float32Array(4 * n)
    this.pigmentScratch = new Float32Array(4 * n)
  }

  get field() {
    return this.pigment
  }
  get active() {
    return this.life > 0
  }
  clear() {
    this.life = 0
    this.velocity.fill(0)
    this.pressure.fill(0)
    this.pigment.fill(0)
  }

  // Integrate over a short capsule, not a dot per pointer event. Very long
  // jumps (e.g. re-entering from another monitor) never draw a diagonal.
  stir(a: Point, b: Point, gain: number, tap: boolean) {
    const { w, h, scale, velocity: v, pigment: d } = this
    const x0 = (a.x / span + 0.5) * w - 0.5,
      y0 = (a.y / span + 0.5) * h - 0.5
    const dx = ((b.x - a.x) * w) / span,
      dy = ((b.y - a.y) * h) / span
    const length = Math.hypot(dx, dy)
    if (!tap && (length < 0.04 || length > scale * 0.37)) return
    const r = Math.max(2, (tap ? 0.086 : this.ink ? 0.057 : 0.082) * scale)
    const x1 = Math.max(1, Math.floor(x0 + Math.min(0, dx) - r * 2.4))
    const x2 = Math.min(w - 2, Math.ceil(x0 + Math.max(0, dx) + r * 2.4))
    const y1 = Math.max(1, Math.floor(y0 + Math.min(0, dy) - r * 2.4))
    const y2 = Math.min(h - 2, Math.ceil(y0 + Math.max(0, dy) + r * 2.4))
    const power = (tap ? 1 : Math.min(length / r, 1.5)) * gain
    const speed = scale * (this.ink ? 0.9 : 0.58) * power
    const norm = 1 / Math.max(length, 0.01)
    for (let y = y1; y <= y2; y++)
      for (let x = x1; x <= x2; x++) {
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) * norm * norm))
        const u = (x - x0 - dx * t) / r,
          z = (y - y0 - dy * t) / r
        const l = u * u + z * z
        const fall = Math.exp(-l * 1.36)
        const spin = tap ? 1.82 : 0.24
        const i = y * w + x
        v[i * 2] += speed * fall * (dx * norm - z * spin)
        v[i * 2 + 1] += speed * fall * (dy * norm + u * spin)
        const k = i * 4
        const density = (tap ? 0.95 : 0.76) * power
        const plume = Math.exp(-l * 3.8) * density
        const edge = Math.exp(-l * 1.55) * density * (0.24 + Math.min(1, Math.abs(z + u * 0.35)))
        d[k + 2] += Math.min(1, plume) * (1 - d[k + 2])
        d[k + 3] += Math.min(1, edge) * (1 - d[k + 3])
      }
    this.life = this.ink ? 7 : 4.5
  }

  // The applied camera delta drives a slow, depth-dependent cross current.
  // At the travel limit there is no extra force, even on an endless pan.
  private current(dx: number, dy: number, dz: number, gain: number) {
    const { w, h, velocity: v } = this
    const a = ((dx * w) / span) * gain,
      b = ((dy * h) / span) * gain,
      c = dz * this.scale * gain
    if (Math.abs(a) + Math.abs(b) + Math.abs(c) < 0.001) return
    for (let y = 1; y < h - 1; y++) {
      const py = y / h - 0.5
      const shear = Math.sin(py * 8.5 + 0.7)
      for (let x = 1; x < w - 1; x++) {
        const px = x / w - 0.5
        const i = (y * w + x) * 2
        const curl = 0.6 - 5 * (px * px + py * py)
        v[i] += a * (shear * 1.45 - 1.0) + c * (px * 1.5 - py * curl * 3)
        v[i + 1] += b * (px * px * 14 - 1.4) + c * (py * 1.5 + px * curl * 3)
      }
    }
    this.life = Math.max(this.life, 3.8)
  }

  step(seconds: number, dx = 0, dy = 0, dz = 0, gain = 1) {
    this.current(dx, dy, dz, gain)
    if (!this.active || seconds <= 0) return false
    this.life -= seconds
    if (this.life <= 0) {
      this.clear()
      return true
    }
    const dt = Math.min(seconds, 1 / 24)
    const { w, h, velocity: v, scratch: q, pigment: d, pigmentScratch: f, scale } = this
    // Taper the last, nearly invisible fraction to zero continuously, even
    // at high refresh rates. The final grid clear must not pop a crease.
    const tail = this.life < 1.2 ? Math.pow(this.life / (this.life + dt), 2) : 1
    const drag = Math.exp(-(this.ink ? 1.37 : 2.5) * dt) * tail
    const recovery = Math.exp(-(this.ink ? 0.88 : 2.04) * dt) * tail
    const fade = Math.exp(-(this.ink ? 0.83 : 1.76) * dt) * tail
    const mx = span / w,
      my = span / h
    const max = scale * (this.ink ? 0.86 : 0.61)

    // Semi-Lagrangian advection of velocity and dye. Backtrace both with
    // the same velocity so the fibres bend and pigment curls in one place.
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const px = Math.max(0, Math.min(w - 1.001, x - dt * clamp(v[i * 2], max)))
        const py = Math.max(0, Math.min(h - 1.001, y - dt * clamp(v[i * 2 + 1], max)))
        const a = Math.floor(px),
          b = Math.floor(py)
        const u = px - a,
          t = py - b
        const aa = (1 - u) * (1 - t),
          ab = u * (1 - t),
          ba = (1 - u) * t,
          bb = u * t
        const j = (b * w + a) * 2,
          k = j + 2 * w
        for (let n = 0; n < 2; n++)
          q[i * 2 + n] =
            clamp(aa * v[j + n] + ab * v[j + n + 2] + ba * v[k + n] + bb * v[k + n + 2], max) * drag
        for (let n = 0; n < 4; n++)
          f[i * 4 + n] =
            aa * d[j * 2 + n] + ab * d[j * 2 + n + 4] + ba * d[k * 2 + n] + bb * d[k * 2 + n + 4]
      }
    // Restore the rotational motion lost to interpolation on a coarse grid.
    if (this.ink) this.confine(dt)
    this.project()
    const rebound = this.ink ? 0.23 : 0.146
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x,
          j = i * 4
        const ux = v[i * 2],
          uy = v[i * 2 + 1]
        d[j] = clamp(f[j] + dt * ux * mx, rebound) * recovery
        d[j + 1] = clamp(f[j + 1] + dt * uy * my, rebound) * recovery
        d[j + 2] = f[j + 2] * fade
        d[j + 3] = f[j + 3] * fade
      }
    return true
  }

  private confine(dt: number) {
    // Reuse the divergence buffer, overwritten in the next projection.
    const { w, h, scratch: q, divergence: curl } = this
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x,
          k = i * 2
        curl[i] = 0.5 * (q[k + 3] - q[k - 1] + q[k - 2 * w] - q[k + 2 * w])
      }
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x,
          k = i * 2
        const gx = Math.abs(curl[i + 1]) - Math.abs(curl[i - 1])
        const gy = Math.abs(curl[i + w]) - Math.abs(curl[i - w])
        const force = (Math.min(dt, 0.024) * 7 * curl[i]) / Math.sqrt(gx * gx + gy * gy + 0.25)
        q[k] += force * gy
        q[k + 1] -= force * gx
      }
  }

  private project() {
    const { w, h, scratch: q, velocity: v, pressure: p, divergence: b } = this
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x,
          k = i * 2
        b[i] = -0.5 * (q[k + 2] - q[k - 2] + q[k + 1 + 2 * w] - q[k + 1 - 2 * w])
        p[i] *= 0.68
      }
    // A small warm-started Poisson solve removes divergent motion. This
    // creates a pair of counter-rotating wakes on the sides of a stroke.
    for (let pass = 0; pass < 6; pass++)
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x
          p[i] = 0.25 * (b[i] + p[i - 1] + p[i + 1] + p[i - w] + p[i + w])
        }
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x,
          k = i * 2
        v[k] = q[k] - 0.5 * (p[i + 1] - p[i - 1])
        v[k + 1] = q[k + 1] - 0.5 * (p[i + w] - p[i - w])
      }
  }
}
