import type { Material, Theme } from './settings'
import { span } from './flow'
import { palettes, type Renderer } from './surface'

// No WebGL2: advect the two materials' pre-rendered colour plates with
// exactly the same velocity and pigment solver. Skip idle frames entirely.
// Never sample a local file, a video or the photographic lake this way.
export function software(
  canvas: HTMLCanvasElement,
  kind: Material,
  theme: Theme,
  url: string,
  wake: () => void,
): Renderer | undefined {
  const target = canvas.getContext('2d', { alpha: false })
  if (!target) return
  const image = new Image()
  let source: ImageData | undefined
  let output: ImageData | undefined
  const dye = parseInt(palettes[theme][kind === 'silk' ? 4 : theme === 'night' ? 2 : 0], 16)
  image.onload = () => {
    const plate = document.createElement('canvas')
    plate.width = image.naturalWidth
    plate.height = image.naturalHeight
    const ctx = plate.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    ctx.drawImage(image, 0, 0)
    source = ctx.getImageData(0, 0, plate.width, plate.height)
    wake()
  }
  image.src = url
  return {
    backend: 'canvas',
    draw({ camera, flow }) {
      if (!source || !flow) return false
      const { width: w, height: h } = canvas
      if (!output || output.width !== w || output.height !== h)
        output = target.createImageData(w, h)
      const { data, width: sw, height: sh } = source
      const dst = output.data
      const { field, w: cols, h: rows } = flow
      const sx = (sw - 2) * Math.min(1, (w * sh) / (h * sw))
      const sy = (sh - 2) * Math.min(1, (h * sw) / (w * sh))
      for (let y = 0; y < h; y++) {
        const v = ((y + 0.5) / h - 0.5 - camera.y) / camera.zoom
        const gy = (v / span + 0.5) * (rows - 1)
        const row = Math.floor(gy),
          t = gy - row
        for (let x = 0; x < w; x++) {
          const u = ((x + 0.5) / w - 0.5 - camera.x) / camera.zoom
          const gx = (u / span + 0.5) * (cols - 1)
          const col = Math.floor(gx),
            l = gx - col
          const i = 4 * (row * cols + col),
            j = i + 4 * cols
          const left = (1 - l) * (1 - t),
            right = l * (1 - t),
            low = (1 - l) * t,
            high = l * t
          const dx = left * field[i] + right * field[i + 4] + low * field[j] + high * field[j + 4]
          const dy =
            left * field[i + 1] + right * field[i + 5] + low * field[j + 1] + high * field[j + 5]
          const ink =
            left * field[i + 2] + right * field[i + 6] + low * field[j + 2] + high * field[j + 6]
          // A soft, bounded projection leaves room for the displaced edges.
          const a = u - dx,
            b = v - dy
          const fx = (sw - 2) * 0.5 + (sx * a) / Math.sqrt(1 + 2.74 * a * a)
          const fy = (sh - 2) * 0.5 + (sy * b) / Math.sqrt(1 + 2.74 * b * b)
          const xx = Math.floor(fx),
            yy = Math.floor(fy)
          const lo = 4 * (yy * sw + xx),
            hi = lo + 4 * sw
          const p = fx - xx,
            q = fy - yy,
            k = (y * w + x) * 4
          const weight = ink * (kind === 'silk' ? 0.44 : 0.94)
          for (let n = 0; n < 3; n++) {
            const value =
              (1 - q) * ((1 - p) * data[lo + n] + p * data[lo + n + 4]) +
              q * ((1 - p) * data[hi + n] + p * data[hi + n + 4])
            dst[k + n] = value * (1 - weight) + ((dye >> (16 - n * 8)) & 255) * weight
          }
          dst[k + 3] = 255
        }
      }
      target.putImageData(output, 0, 0)
      return true
    },
    dispose() {
      image.onload = null
      source = output = undefined
    },
  }
}
