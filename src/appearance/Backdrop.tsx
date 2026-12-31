import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { useStoreApi } from '@xyflow/react'
import { BackgroundCamera } from './camera'
import { createMotion } from './motion'
import type { MaterialScene } from './surface'
import { motion } from '../codexMotion'
import { view } from '../view'
import { appearance } from './store'
import { mediaKind, type Theme } from './settings'
import './ambient.css'
import './materials.css'
import { Vista, Atmosphere } from './Vista'
import { createScene, type Surface } from './scene'

type Bind = { pause: (stopped: boolean) => void; dispose: () => void }
function localMedia(host: HTMLDivElement, blob: Blob): Bind {
  const url = URL.createObjectURL(blob)
  const video = mediaKind(blob.type) === 'video'
  const el = video ? document.createElement('video') : new Image()
  let stopped = true,
    disposed = false
  const frozen = document.createElement('canvas')
  function failed() {
    if (disposed) return
    host.classList.add('media-error')
    appearance.setState({ message: '无法播放这个本机背景，请更换文件或恢复默认背景。' })
  }
  function pause(value: boolean) {
    stopped = value
    if (el instanceof HTMLVideoElement) {
      if (value) el.pause()
      else if (el.paused) {
        el.muted = true
        void el.play().catch((e) => {
          if (!stopped && e.name !== 'AbortError') failed()
        })
      }
    } else if (
      ['image/gif', 'image/webp', 'image/apng', 'image/png', 'image/avif'].includes(blob.type)
    ) {
      // Freeze animated images too, including when reduced motion is enabled.
      if (value && el.naturalWidth && !frozen.isConnected) {
        const scale = Math.min(1, 2160 / Math.max(el.naturalWidth, el.naturalHeight))
        frozen.width = Math.max(1, Math.round(el.naturalWidth * scale))
        frozen.height = Math.max(1, Math.round(el.naturalHeight * scale))
        const ctx = frozen.getContext('2d')
        if (ctx) {
          ctx.drawImage(el, 0, 0, frozen.width, frozen.height)
          el.hidden = true
          host.append(frozen)
        }
      } else if (!value && frozen.isConnected) {
        el.hidden = false
        frozen.remove()
      }
    }
  }
  if (el instanceof HTMLVideoElement) {
    el.defaultMuted = el.muted = el.loop = el.playsInline = true
    el.disablePictureInPicture = true
    el.disableRemotePlayback = true
    el.preload = 'auto'
    el.setAttribute('muted', '')
  } else {
    el.alt = ''
    el.onload = () => pause(stopped)
  }
  el.onerror = failed
  el.draggable = false
  host.classList.remove('media-error')
  host.append(el)
  el.src = url
  return {
    pause,
    dispose() {
      disposed = true
      if (el instanceof HTMLVideoElement) el.pause()
      el.onload = el.onerror = null
      el.removeAttribute('src')
      if (el instanceof HTMLVideoElement) el.load()
      frozen.remove()
      el.remove()
      host.classList.remove('media-error')
      URL.revokeObjectURL(url)
    },
  }
}

// The wallpaper keeps its phase through a pan. Only the local pointer
// feedback yields to dragging or wheel input. Never capture a graph gesture.
function bind(
  host: HTMLDivElement,
  canvas: HTMLCanvasElement | null,
  media: Bind | undefined,
  theme: Theme,
  mode: Surface,
  material: MaterialScene | undefined,
  camera: BackgroundCamera,
  store: ReturnType<typeof useStoreApi>,
) {
  const pane = host.closest<HTMLElement>('.mapBox')!
  const parent = host.parentElement!
  const layers = createMotion(host, camera, theme, material)
  const scene = canvas ? createScene(canvas, theme, mode, layers.local) : undefined
  const surface = scene || layers
  const controls = new AbortController()
  const listeners = { capture: true, passive: true, signal: controls.signal }
  let paused: boolean | undefined
  let busy = false,
    scrolling = 0,
    stopped = false,
    enabled = false,
    strength = 0,
    follow = false,
    travel = 0,
    gestureUntil = 0,
    hidden = document.hidden
  let press: { x: number; y: number; id: number; empty: boolean } | undefined
  function arm() {
    gestureUntil = performance.now() + 730
  }
  // Observe React Flow's actual viewport. Ignore initial fit, library
  // refresh and window restoration. Never subscribe React to each frame.
  const unsubscribe = store.subscribe((next, previous) => {
    if (
      next.transform === previous.transform ||
      !enabled ||
      hidden ||
      stopped ||
      (!press && performance.now() > gestureUntil)
    )
      return
    layers.track(previous.transform, next.transform, next.width, next.height)
  })
  function sync() {
    const silent = hidden || stopped || !enabled
    const tracking = follow && !silent && !busy && !scrolling
    scene?.update(strength, !tracking)
    layers.update(strength, silent, travel)
    if (media && silent !== paused) media.pause(silent)
    paused = silent
    parent.toggleAttribute('data-paused', silent)
    parent.toggleAttribute('data-pointer', tracking)
  }
  function clear() {
    surface.leave()
  }
  function inside(e: PointerEvent) {
    const el = e.target
    return el instanceof Element && pane.contains(el) && el.classList.contains('react-flow__pane')
  }
  function move(e: PointerEvent) {
    if (!enabled || hidden || stopped) return
    if (press && e.pointerId === press.id) {
      if (!busy && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 3) {
        busy = true
        clear()
        sync()
      }
      return
    }
    if (busy || scrolling || e.buttons || !follow) return
    // Events are accepted only on the pane itself. offsetX/Y are already
    // viewport pixels, with no layout reads or card style mutation needed.
    if (inside(e)) surface.move(e.offsetX, e.offsetY)
    else clear()
  }
  function down(e: PointerEvent) {
    arm()
    if (press) {
      busy = true
      sync()
      return
    }
    if (!enabled || hidden || stopped || e.button !== 0) return
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, empty: inside(e) }
  }
  function up(e: PointerEvent) {
    if (press) arm()
    if (!press || press.id !== e.pointerId) return
    if (
      e.type === 'pointerup' &&
      !busy &&
      press.empty &&
      inside(e) &&
      follow &&
      !scrolling &&
      Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4
    ) {
      surface.move(e.offsetX, e.offsetY, true)
      if (e.pointerType === 'touch') surface.leave()
    }
    press = undefined
    if (busy) {
      busy = false
      sync()
    }
  }
  function wheel() {
    arm()
    if (!enabled || hidden || stopped) return
    clear()
    const first = !scrolling
    clearTimeout(scrolling)
    scrolling = window.setTimeout(() => {
      scrolling = 0
      sync()
    }, 165)
    if (first) sync()
  }
  function blur() {
    gestureUntil = 0
    clear()
    press = undefined
    busy = false
    clearTimeout(scrolling)
    scrolling = 0
    sync()
  }
  function visibility(e: Event) {
    hidden = e.type === 'pagehide' || document.hidden
    blur()
  }
  window.addEventListener('keydown', arm, listeners)
  pane.addEventListener('pointerdown', down, listeners)
  pane.addEventListener('pointerleave', clear, { passive: true, signal: controls.signal })
  pane.addEventListener('wheel', wheel, listeners)
  window.addEventListener('pointermove', move, listeners)
  window.addEventListener('pointerup', up, listeners)
  window.addEventListener('pointercancel', up, listeners)
  window.addEventListener('blur', blur, { signal: controls.signal })
  window.addEventListener('pagehide', visibility, listeners)
  window.addEventListener('pageshow', visibility, listeners)
  document.addEventListener('visibilitychange', visibility, listeners)
  return {
    update(power: number, pointer: boolean, blocked: boolean, amount: number) {
      travel = amount
      strength = power
      enabled = power > 0
      follow = pointer
      stopped = blocked
      if (!follow || !enabled || blocked) clear()
      sync()
    },
    dispose() {
      controls.abort()
      clearTimeout(scrolling)
      clear()
      unsubscribe()
      scene?.destroy()
      layers.destroy()
      media?.dispose()
    },
  }
}
export function Backdrop({ theme }: { theme: Theme }) {
  const store = useStoreApi()
  const camera = useRef<BackgroundCamera | null>(null)
  if (!camera.current) camera.current = new BackgroundCamera()
  const layer = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof bind> | null>(null)
  const settings = appearance((s) => s.settings)
  const media = appearance((s) => (s.settings.custom ? s.media : undefined))
  const reduced = motion((s) => s.system || s.reduce)
  const blocked = view((s) => !!s.modal || s.search || !!s.focusId || !!s.choosing)
  const level = reduced || settings.opacity === 0 ? 0 : settings.strength
  const pointer = settings.pointer
  // The media remains mounted during a change of palette, including a system switch.
  const scene = media ? 'pine' : theme
  const mode = media ? 'custom' : settings.backdrop
  const material = mode === 'fluid' ? settings.material : mode === 'lake' ? 'lake' : undefined
  useLayoutEffect(() => {
    const engine = bind(
      host.current!,
      canvas.current,
      media ? localMedia(host.current!, media) : undefined,
      scene,
      mode,
      material,
      camera.current!,
      store,
    )
    renderer.current = engine
    return () => {
      engine.dispose()
      renderer.current = null
    }
  }, [scene, media, mode, material, store])
  useLayoutEffect(() => {
    renderer.current?.update(level, pointer, blocked, settings.follow)
  }, [level, pointer, blocked, scene, media, mode, material, settings.follow])
  useLayoutEffect(() => {
    const host = layer.current
    if (!host || media || reduced || !level || !host.animate) return
    const a = host.animate([{ opacity: (0.82 * settings.opacity) / 100 }, {}], {
      duration: 220,
      easing: 'ease-out',
    })
    return () => a.cancel()
  }, [theme, media, mode, material, reduced, !!level])
  return (
    <div
      ref={layer}
      className="scene"
      aria-hidden="true"
      data-backdrop={mode}
      data-material={material}
      data-power={level}
      data-haze={!!settings.blur || undefined}
      data-custom={media ? 'true' : undefined}
      style={
        {
          '--density': settings.opacity / 100,
          '--haze': settings.blur + 'px',
          '--overscan': settings.blur * 2 + 'px',
        } as CSSProperties
      }
    >
      <div ref={host} className="scene-art">
        {!media && settings.backdrop === 'vista' && <Vista theme={theme} />}
        {!material && !media && settings.backdrop !== 'dots' && (
          <Atmosphere theme={theme} original={settings.backdrop === 'original'} />
        )}
      </div>
      {!material && <canvas ref={canvas} className="scene-light" />}
    </div>
  )
}
