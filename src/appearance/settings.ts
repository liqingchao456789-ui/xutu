export const themes = ['pine', 'night', 'prism', 'paper'] as const
export type Theme = (typeof themes)[number]
export type ThemeMode = 'system' | Theme | 'classic'
export const labels = { pine: '松间', night: '夜航', prism: '折光', paper: '彩印' }
export const defaultFollow = 75
export const levels = ['关闭', '轻柔', '标准', '生动'] as const
export const materials = { silk: '丝绸', ink: '水墨' }
export type Material = keyof typeof materials
export const backgrounds = {
  fluid: '流体',
  lake: '山湖',
  vista: '轻景',
  dots: '点阵',
  original: '原画',
}
export type BackdropStyle = keyof typeof backgrounds
export interface Settings {
  mode: ThemeMode
  backdrop: BackdropStyle
  material: Material
  follow: number
  strength: number
  pointer: boolean
  opacity: number
  blur: number
  custom: boolean
}
export function resolveTheme(mode: ThemeMode, dark: boolean): Theme | undefined {
  if (mode === 'classic') return
  if (mode === 'system') return dark ? 'night' : 'pine'
  return mode
}
const range = (v: unknown, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : fallback
export function normalize(raw: unknown, fallback: ThemeMode = 'system'): Settings {
  const p = raw && typeof raw === 'object' ? (raw as Partial<Settings>) : {}
  return {
    mode: p.mode && ['system', 'classic', ...themes].includes(p.mode) ? p.mode : fallback,
    backdrop:
      typeof p.backdrop === 'string' && Object.hasOwn(backgrounds, p.backdrop)
        ? p.backdrop
        : 'fluid',
    material: p.material === 'ink' ? 'ink' : 'silk',
    follow: range(p.follow, 100, defaultFollow),
    strength: range(p.strength, 3, 1),
    pointer: p.pointer !== false,
    opacity: range(p.opacity, 100, 100),
    blur: range(p.blur, 24, 0),
    custom: p.custom === true,
  }
}
export function mediaKind(mime: string) {
  if (/^image\/(png|jpeg|gif|webp|avif|heic|apng)$/.test(mime)) return 'image'
  if (/^video\/(mp4|webm|quicktime|x-m4v)$/.test(mime)) return 'video'
  return undefined
}
