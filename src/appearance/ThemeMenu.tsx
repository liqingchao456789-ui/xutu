import { useLayoutEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Contrast,
  ImageUp,
  MoonStar,
  Orbit,
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  Trees,
  Trash2,
  X,
} from 'lucide-react'
import { view, show } from '../view'
import { motion, setReduceMotion } from '../codexMotion'
import { layouts, skin, type Layout } from '../layout'
import { Vista } from './Vista'
import { still } from './surface'
import { maxTravel, maxZoom } from './camera'
import {
  backgrounds,
  defaultFollow,
  materials,
  labels,
  levels,
  themes,
  type Material,
  type BackdropStyle,
} from './settings'
import { activeTheme, appearance, configure, selectTheme, replaceBackground } from './store'
const icons = { pine: Trees, night: MoonStar, prism: Orbit, paper: Sparkles }

function Switch({
  label,
  on,
  change,
  hint,
  disabled = false,
}: {
  label: string
  on: boolean
  change: () => void
  hint?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      className="look-row look-check"
      aria-label={label}
      aria-checked={on}
      disabled={disabled}
      onClick={change}
    >
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  )
}
export function ThemeMenu() {
  const open = view((s) => s.menu === 'layout')
  const theme = appearance(activeTheme)
  const { settings: p, dark, media, busy, message } = appearance()
  const { reduce, system } = motion()
  const style = skin((s) => s.style)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const close = () => {
    show({ menu: '' })
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    function place() {
      if (!panel.current || !trigger.current) return
      const a = trigger.current.getBoundingClientRect()
      const w = panel.current.offsetWidth,
        top = Math.min(a.bottom + 10, Math.max(8, window.innerHeight - 284))
      panel.current.style.top = top + 'px'
      panel.current.style.left = Math.max(8, Math.min(innerWidth - w - 8, a.right - w)) + 'px'
      panel.current.style.maxHeight = Math.max(96, window.innerHeight - top - 10) + 'px'
    }
    setOver(false)
    place()
    const observer = new ResizeObserver(place)
    if (trigger.current) observer.observe(trigger.current)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [open, style])
  const Icon = theme ? icons[theme] : Palette
  const isAuto = p.mode === 'system'
  const name = theme ? labels[theme] : layouts[style]
  const automatic = dark ? '深色 · 夜航' : '浅色 · 松间'
  const reduced = reduce || system
  const hasCustom = !!media && p.custom && !!theme
  const canMove = !!theme && !reduced && !!p.strength
  const limit = p.follow
    ? '平移最多 ' +
      Math.round((p.follow * maxTravel) / 100) +
      ' px · 缩放 ±' +
      Number((p.follow * maxZoom).toFixed(1)) +
      '%'
    : '背景不跟随画布移动'
  return (
    <div className="menu-parent layout-switch look-menu">
      <button
        title="切换界面"
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? 'xutu-looks' : undefined}
        aria-label={'主题与背景，' + name + (isAuto ? '，跟随系统' : '')}
        onClick={() => show({ menu: open ? '' : 'layout', search: false })}
      >
        <Icon size={16} />
        <span>{name}</span>
        {isAuto && <Contrast className="auto-badge" size={12} />}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div
          id="xutu-looks"
          role="region"
          aria-label="主题与背景"
          ref={panel}
          className="dropdown look-panel"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              setOver(true)
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setOver(false)
            if (e.dataTransfer.files[0]) void replaceBackground(e.dataTransfer.files[0])
          }}
        >
          <div className="look-row look-head">
            <strong>主题与背景</strong>
            <button type="button" aria-label="收起主题设置" onClick={close}>
              <X />
            </button>
          </div>
          <Switch
            label="跟随系统"
            on={isAuto}
            hint={isAuto ? automatic : '浅色用松间，深色用夜航'}
            change={() => selectTheme(isAuto ? theme || 'pine' : 'system')}
          />
          <div className="look-tiles">
            {themes.map((k) => {
              const Picture = icons[k]
              return (
                <button
                  key={k}
                  type="button"
                  className="look-tile"
                  data-choice={k}
                  aria-label={labels[k]}
                  aria-pressed={theme === k}
                  title={'固定使用' + labels[k]}
                  onClick={() => selectTheme(k)}
                >
                  <i
                    aria-hidden="true"
                    className={'look-art art-' + k}
                    data-backdrop={p.backdrop}
                    style={
                      p.backdrop === 'fluid' || p.backdrop === 'lake'
                        ? {
                            backgroundImage:
                              'url("' +
                              still(p.backdrop === 'lake' ? 'lake' : p.material, k) +
                              '")',
                          }
                        : undefined
                    }
                  >
                    {p.backdrop === 'vista' && <Vista theme={k} preview />}
                  </i>
                  <span>
                    <Picture size={14} />
                    {labels[k]}
                    {theme === k && <Check size={15} />}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="look-row old-looks" role="group" aria-label="经典画布">
            {(Object.keys(layouts) as Layout[]).map((k) => (
              <button
                key={k}
                aria-pressed={!theme && style === k}
                onClick={() => {
                  selectTheme('classic', k)
                  close()
                }}
              >
                {k === 'studio' ? <Sun /> : <MoonStar />}
                {layouts[k]}
              </button>
            ))}
          </div>
          <hr />
          <div className="look-row">
            <b>画布底图</b>
            <div className="look-scenes" role="group" aria-label="画布底图">
              {(Object.keys(backgrounds) as BackdropStyle[]).map((choice) => (
                <button
                  key={choice}
                  data-backdrop-choice={choice}
                  aria-pressed={!!theme && !hasCustom && p.backdrop === choice}
                  onClick={() => {
                    if (!theme) selectTheme('system')
                    configure({ backdrop: choice, custom: false })
                  }}
                >
                  {backgrounds[choice]}
                </button>
              ))}
            </div>
          </div>
          {p.backdrop === 'fluid' && !hasCustom && theme && (
            <div className="look-row">
              <b>流体质感</b>
              <div className="look-materials" role="group" aria-label="流体质感">
                {(Object.keys(materials) as Material[]).map((k) => (
                  <button
                    key={k}
                    data-material-choice={k}
                    title={k === 'silk' ? '柔光与细纹，轻快回弹' : '颜料回卷，缓慢消散'}
                    aria-pressed={p.material === k}
                    onClick={() => configure({ material: k })}
                  >
                    <i
                      aria-hidden="true"
                      style={{ backgroundImage: 'url("' + still(k, theme) + '")' }}
                    />
                    {materials[k]}
                    {p.material === k && <Check size={13} />}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="look-row">
            <b>背景动效</b>
            <div className="look-levels" role="group" aria-label="背景动效">
              {levels.map((n, i) => (
                <button
                  key={n}
                  disabled={reduced || !theme}
                  aria-pressed={(!theme || reduced ? 0 : p.strength) === i}
                  onClick={() => configure({ strength: i })}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="look-travel">
            <label className="look-row look-slider">
              跟随幅度
              <input
                type="range"
                min={0}
                max={100}
                value={p.follow}
                aria-label="跟随幅度"
                aria-valuetext={limit}
                disabled={!canMove}
                onChange={(e) => configure({ follow: +e.currentTarget.value })}
              />
              <output>{p.follow}%</output>
            </label>
            <small>{canMove ? limit : '开启动效后，背景会跟随画布平移和缩放'}</small>
          </div>
          <Switch
            label="鼠标交互"
            on={!reduced && !!theme && !!p.strength && p.pointer}
            disabled={reduced || !theme || !p.strength}
            change={() => configure({ pointer: !p.pointer })}
          />
          <Switch
            label="减少动效"
            hint={system ? '已跟随系统设置' : reduce ? '暂停背景与界面动画' : undefined}
            on={reduced}
            disabled={system}
            change={() => setReduceMotion(!reduce)}
          />
          <hr />
          <div className="look-row">
            <b>自定义背景</b>
            <button
              type="button"
              title="恢复默认背景"
              className="look-restore"
              onClick={() =>
                configure({
                  opacity: 100,
                  blur: 0,
                  custom: false,
                  backdrop: 'fluid',
                  material: 'silk',
                  follow: defaultFollow,
                })
              }
            >
              <RotateCcw />
              恢复默认
            </button>
          </div>
          <input
            type="file"
            ref={input}
            hidden
            accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/heic,image/apng,video/mp4,video/webm,video/quicktime,video/x-m4v"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (f) void replaceBackground(f)
            }}
          />
          <div className="look-row look-files">
            <button
              className={'look-import' + (over ? ' drag-over' : '')}
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <ImageUp />
              {busy ? '正在检查文件…' : media ? '更换本机图片或视频' : '选择本机图片或视频'}
            </button>
            {media && (
              <button
                title="从叙图移除本机背景"
                aria-label="移除自定义背景"
                disabled={busy}
                onClick={() => void replaceBackground()}
              >
                <Trash2 />
              </button>
            )}
          </div>
          {media && (
            <Switch
              label={media.type.startsWith('video/') ? '使用本机视频' : '使用本机图片'}
              disabled={busy}
              on={hasCustom}
              change={() => {
                if (!theme) selectTheme('system')
                configure({ custom: !hasCustom })
              }}
            />
          )}
          <label className="look-row look-slider">
            背景浓度
            <input
              type="range"
              min={0}
              max={100}
              value={p.opacity}
              disabled={!theme}
              onChange={(e) => configure({ opacity: +e.currentTarget.value })}
            />
            <output>{p.opacity}%</output>
          </label>
          <label className="look-row look-slider">
            模糊程度
            <input
              type="range"
              min={0}
              max={24}
              value={p.blur}
              disabled={!theme}
              onChange={(e) => configure({ blur: +e.currentTarget.value })}
            />
            <output>{p.blur} px</output>
          </label>
          <small className="look-note" role="status">
            {message || '背景仅保存在本机，不随画布导出。视频静音循环。'}
          </small>
        </div>
      )}
    </div>
  )
}
