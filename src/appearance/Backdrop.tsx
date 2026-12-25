import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { motion } from '../codexMotion'
import { view } from '../view'
import { appearance } from './store'
import { themes, mediaKind, type Theme } from './settings'
import { createScene } from './scene'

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
    appearance.setState({ message: '无法播放这个本机背景，请更换文件或恢复原图。' })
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

// Observe the pane without intercepting React Flow gestures. Only a completed
// click on empty space can launch an effect. Drags, wheel zoom and panning
// temporarily suspend the renderer without mutating any graph state.
function bind(canvas: HTMLCanvasElement, media: Bind | undefined, theme: Theme) {
  const pane = canvas.closest<HTMLElement>('.mapBox')!
  const ctx = canvas.getContext('2d', { alpha: true })
  const scene = ctx ? createScene(canvas, ctx) : undefined
  const controls = new AbortController()
  const listeners = { capture: true, passive: true, signal: controls.signal }
  let busy = false,
    scrolling = 0,
    stopped = false,
    enabled = false,
    follow = false,
    hidden = document.hidden
  let press: { x: number; y: number; id: number; empty: boolean } | undefined
  let hover: HTMLElement | null = null
  const parent = canvas.parentElement!
  function sync() {
    const silent = busy || !!scrolling || hidden || stopped
    scene?.silence(silent)
    media?.pause(silent || !enabled)
    parent.toggleAttribute('data-paused', silent || !enabled)
    parent.toggleAttribute('data-pointer', follow && enabled && !silent)
  }
  scene?.setSkin(media ? 4 : themes.indexOf(theme))
  function clear() {
    hover = null
    parent.removeAttribute('data-quiet')
    scene?.leave()
  }
  function inside(e: PointerEvent) {
    const el = e.target
    return el instanceof Element && pane.contains(el) && el.classList.contains('react-flow__pane')
  }
  function point(e: PointerEvent): [number, number] {
    const rect = canvas.getBoundingClientRect()
    return [
      ((e.clientX - rect.left) * 1200) / Math.max(1, rect.width),
      ((e.clientY - rect.top) * 868) / Math.max(1, rect.height),
    ]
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
    const card =
      e.target instanceof Element ? e.target.closest<HTMLElement>('.card[data-card]') : null
    if (card && pane.contains(card)) {
      if (hover !== card) {
        scene?.leave()
        hover = card
        parent.setAttribute('data-quiet', '')
      }
      const r = card.getBoundingClientRect()
      card.style.setProperty('--glow-x', ((e.clientX - r.left) * 100) / Math.max(1, r.width) + '%')
      card.style.setProperty('--glow-y', ((e.clientY - r.top) * 100) / Math.max(1, r.height) + '%')
      return
    }
    if (hover) clear()
    if (inside(e)) scene?.move(...point(e))
    else scene?.leave()
  }
  function down(e: PointerEvent) {
    if (press) {
      busy = true
      sync()
      return
    }
    if (!enabled || hidden || stopped || e.button !== 0) return
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, empty: inside(e) }
  }
  function up(e: PointerEvent) {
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
      const p = point(e)
      scene?.move(...p)
      scene?.tap(...p)
      if (e.pointerType === 'touch') scene?.leave()
    }
    press = undefined
    if (busy) {
      busy = false
      sync()
    }
  }
  function wheel() {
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
    update(power: number, pointer: boolean, blocked: boolean) {
      enabled = power > 0
      follow = pointer
      stopped = blocked
      if (!follow || !enabled || blocked) clear()
      scene?.setPower(power)
      scene?.setFollow(pointer)
      sync()
    },
    dispose() {
      controls.abort()
      clearTimeout(scrolling)
      clear()
      scene?.destroy()
      media?.dispose()
    },
  }
}
export function Backdrop({ theme }: { theme: Theme }) {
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
  useLayoutEffect(() => {
    const engine = bind(
      canvas.current!,
      media ? localMedia(host.current!, media) : undefined,
      scene,
    )
    renderer.current = engine
    return () => {
      engine.dispose()
      renderer.current = null
    }
  }, [scene, media])
  useLayoutEffect(() => {
    renderer.current?.update(level, pointer, blocked)
  }, [level, pointer, blocked, scene, media])
  useEffect(() => {
    const host = layer.current
    if (!host || media || reduced || !level || !host.animate) return
    const a = host.animate([{ opacity: 0.2 }, {}], {
      duration: 330,
      easing: 'ease-out',
    })
    return () => a.cancel()
  }, [theme, media, reduced, !!level])
  return (
    <div
      ref={layer}
      className="scene"
      aria-hidden="true"
      data-custom={media ? 'true' : undefined}
      style={
        {
          '--density': settings.opacity / 100,
          '--haze': settings.blur + 'px',
          '--overscan': settings.blur * 2 + 'px',
        } as CSSProperties
      }
    >
      <div ref={host} className="scene-art" />
      <canvas ref={canvas} className="scene-light" />
    </div>
  )
}
