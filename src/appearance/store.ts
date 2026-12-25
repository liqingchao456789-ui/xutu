import { create } from 'zustand'
import { codexView } from '../host'
import { changeLayout, skin, type Layout } from '../layout'
import { mediaKind, normalize, resolveTheme, type Settings, type ThemeMode } from './settings'

const key = 'xutu.codex.appearance.v1'
const system = codexView ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined
function read() {
  if (!codexView) return normalize({}, 'classic')
  // Preserve the deliberately selected alternative graph layout on upgrade.
  const fallback = skin.getState().style === 'graph' ? 'classic' : 'system'
  try {
    return normalize(JSON.parse(localStorage.getItem(key) || 'null'), fallback)
  } catch {
    return normalize({}, fallback)
  }
}
interface Appearance {
  settings: Settings
  dark: boolean
  media?: Blob
  busy: boolean
  message: string
}
export const appearance = create<Appearance>(() => ({
  settings: read(),
  dark: !!system?.matches,
  busy: false,
  message: '',
}))
export const activeTheme = ({ settings, dark }: Appearance) => resolveTheme(settings.mode, dark)
system?.addEventListener('change', (e) => appearance.setState({ dark: e.matches }))
// Recheck when the user comes back from the desktop after an overnight sleep.
function checkSystem() {
  if (system) appearance.setState({ dark: system.matches })
}
if (codexView) {
  window.addEventListener('xutu-resume', checkSystem)
  window.addEventListener('focus', checkSystem)
  document.addEventListener('visibilitychange', checkSystem)
}

export function configure(patch: Partial<Settings>) {
  if (!codexView) return
  const settings = normalize({ ...appearance.getState().settings, ...patch })
  appearance.setState({ settings })
  try {
    localStorage.setItem(key, JSON.stringify(settings))
  } catch {
    appearance.setState({ message: '主题设置仅在本次打开期间有效。' })
  }
}
export function selectTheme(mode: ThemeMode, layout: Layout = 'studio') {
  if (!codexView) return
  changeLayout(mode === 'classic' ? layout : 'studio')
  configure({ mode })
}

// A separate single-record database. Neither the file name nor a blob URL
// belongs in the project, its backups, the sync model or a request to Codex.
function backgroundFile(op: 'read' | 'write' | 'remove', value?: Blob) {
  return new Promise<Blob | undefined>((resolve, reject) => {
    const req = indexedDB.open('xutu-appearance', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('local-media')
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(Error('Storage busy'))
    req.onsuccess = () => {
      const db = req.result
      try {
        const tx = db.transaction('local-media', op === 'read' ? 'readonly' : 'readwrite')
        const store = tx.objectStore('local-media')
        const item =
          op === 'read'
            ? store.get('background')
            : op === 'write'
              ? store.put(value, 'background')
              : store.delete('background')
        tx.oncomplete = () => resolve(op === 'read' ? (item.result as Blob | undefined) : undefined)
        tx.onabort = () => reject(tx.error)
      } catch (err) {
        reject(err)
      } finally {
        db.close()
      }
    }
  })
}
let request = 0
if (codexView) {
  const ticket = request
  void backgroundFile('read')
    .then((blob) => {
      if (ticket !== request || !(blob instanceof Blob) || !mediaKind(blob.type)) return
      appearance.setState({ media: blob })
    })
    .catch(() => {
      if (ticket === request && appearance.getState().settings.custom)
        appearance.setState({ message: '本机背景暂时无法读取，先使用主题原图。' })
    })
}

async function verify(blob: Blob, video: boolean) {
  const url = URL.createObjectURL(blob)
  let movie: HTMLVideoElement | undefined
  let timer = 0
  try {
    if (!video) {
      const img = new Image()
      img.src = url
      await img.decode()
      if (!img.naturalWidth) throw Error('empty')
      return
    }
    movie = document.createElement('video')
    movie.defaultMuted = movie.muted = movie.playsInline = true
    movie.preload = 'auto'
    const el = movie
    await new Promise<void>((ok, fail) => {
      timer = window.setTimeout(() => fail(Error('timeout')), 14000)
      el.onloadeddata = () => (el.videoWidth && el.videoHeight ? ok() : fail(Error('empty')))
      el.onerror = () => fail(Error('decode'))
      el.src = url
    })
  } finally {
    clearTimeout(timer)
    if (movie) {
      movie.onloadeddata = movie.onerror = null
      movie.removeAttribute('src')
      movie.load()
    }
    URL.revokeObjectURL(url)
  }
}
export async function replaceBackground(file?: File) {
  if (!codexView || appearance.getState().busy) return
  const kind = file && mediaKind(file.type)
  if (file && !kind) {
    appearance.setState({ message: '请选择 JPG、PNG、GIF、WebP 等图片或 MP4、WebM 等视频。' })
    return
  }
  if (file && file.size > 256 * 1024 * 1024) {
    appearance.setState({ message: '这个文件超过 256 MB，请换一张图片或剪短视频。' })
    return
  }
  request++
  appearance.setState({ busy: true, message: '' })
  let checked = false
  try {
    // slice drops the File's original name and lastModified metadata.
    const blob = file?.slice(0, file.size, file.type)
    if (blob) await verify(blob, kind === 'video')
    checked = true
    await backgroundFile(blob ? 'write' : 'remove', blob)
    appearance.setState({ media: blob })
    if (blob && appearance.getState().settings.mode === 'classic') selectTheme('system')
    configure({
      custom: !!blob,
      opacity: blob ? (kind === 'video' ? 72 : 82) : 100,
      blur: blob ? 1 : 0,
    })
  } catch {
    appearance.setState({
      message: checked
        ? '无法保存更改，请检查本机可用空间。'
        : kind === 'video'
          ? '视频无法播放，请换用 H.264 编码的 MP4。'
          : '图片无法打开，请换用 JPG 或 PNG。',
    })
  } finally {
    appearance.setState({ busy: false })
  }
}
