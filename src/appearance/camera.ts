// Screen-space offsets are fractions of the viewport. The map always keeps
// its own, unrestricted transform. Only the view of the material is bounded.
export type Pose = { x: number; y: number; zoom: number }
export type Transform = readonly [number, number, number]
export const neutral = (): Pose => ({ x: 0, y: 0, zoom: 1 })
export const maxTravel = 120
export const maxZoom = 0.1

export class BackgroundCamera {
  private u = 0
  private v = 0
  private z = 0
  readonly pose = neutral()

  reset() {
    this.u = this.v = this.z = 0
    Object.assign(this.pose, neutral())
  }

  track(before: Transform, after: Transform, w: number, h: number) {
    const ratio = after[2] / before[2]
    if (!(ratio > 0 && Number.isFinite(ratio) && w > 0 && h > 0)) return
    // Remove the translation caused by scaling around the screen centre.
    // A pinch off-centre still pulls the material toward the fingers.
    const dx = after[0] - w / 2 - (before[0] - w / 2) * ratio
    const dy = after[1] - h / 2 - (before[1] - h / 2) * ratio
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return
    const x = this.u + dx / (w * 0.68)
    const y = this.v + dy / (h * 0.68)
    // Discard excess travel. Even after a very long drag a small reversal
    // must leave the limit immediately, without a dead zone.
    const radius = Math.max(1, Math.hypot(x, y))
    this.u = x / radius
    this.v = y / radius
    // Log zoom is reversible across the whole finite map zoom range, even
    // if a zoom went far past where the background visually levels out.
    this.z += Math.log2(ratio)
  }

  advance(dt: number, follow: number, width: number, height: number) {
    const amount = follow * 0.01
    const r = Math.hypot(this.u, this.v)
    const soft = r ? (Math.sin((r * Math.PI) / 2) * amount) / r : 0
    const x = this.u * soft * Math.min(0.08, maxTravel / width)
    const y = this.v * soft * Math.min(0.08, maxTravel / height)
    const zoom = 1 + Math.tanh(this.z) * maxZoom * amount
    const p = this.pose
    const k = 1 - Math.exp(-dt * 19)
    p.x += (x - p.x) * k
    p.y += (y - p.y) * k
    p.zoom += (zoom - p.zoom) * k
    if (Math.max(Math.abs(x - p.x), Math.abs(y - p.y), Math.abs(zoom - p.zoom)) > 0.00001)
      return true
    p.x = x
    p.y = y
    p.zoom = zoom
    return false
  }
}

// Fit an unbounded plate into the moving camera, including at the four
// corners and at minimum zoom. Fluid itself is defined outside the frame.
export function cover(p: Pose, amount: number) {
  return Math.max(1 + 2 * Math.max(Math.abs(p.x), Math.abs(p.y)), (1 + amount * 0.0029) * p.zoom)
}
