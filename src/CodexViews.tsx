import { useEffect, useState, useRef } from 'react'
import { useReactFlow, useStore } from '@xyflow/react'
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  CornerUpLeft,
  FolderOpen,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import { nanoid } from 'nanoid'
import { dbState, switchProject } from './storage'
import { flow } from './project'
import { closePanel, say, see, show, view } from './view'
import { mapFolds, showFoldSet } from './folds'
import { applyTreeFolds, isTreeFolded } from './projectTree'
import { shiftNodes } from './utils/foldLayout'
import { owner } from './utils/projectGraph'
import { capturePlace, placeCamera, type Place, type Bookmark as Saved } from './utils/canvasPlace'
import { places, saveBookmarks, onlyProject, returnPoint, priorShifts } from './codexPlaces'
import { useModel } from './model'
import { setNav } from './layout'
import { duration, play } from './codexMotion'
import './codexViews.css'

function Preview({ place }: { place: Place }) {
  return (
    <svg className="place-preview" viewBox="0 0 54 34" aria-hidden="true">
      {place.preview.map(([x, y, r, b, own], i) => (
        <rect
          key={i}
          x={3 + x * 48}
          y={3 + y * 28}
          width={Math.max(1, (r - x) * 48 - 0.5)}
          height={Math.max(1, (b - y) * 28 - 0.5)}
          rx={1.1}
          fill={own ? 'var(--accent)' : 'var(--muted)'}
          opacity={own ? 0.77 : 0.35}
        />
      ))}
    </svg>
  )
}

export function CodexViews() {
  const { id, projects } = dbState()
  const { saved, previous, solo } = places()
  const busy = useModel((s) => !!s.busy)
  const opened = view((s) => s.menu === 'places')
  const width = useStore((s) => s.width),
    height = useStore((s) => s.height)
  const rf = useReactFlow()
  const [editor, edit] = useState<Saved>()
  const [remove, confirmRemove] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const name = projects.find((p) => p.id === id)?.name
  const ids = projects.map((p) => p.id)
  const folded = mapFolds((s) => s.ids)
  const visible = ids.filter((pid) => !folded.includes(pid))
  function capture() {
    const { shifts } = mapFolds.getState()
    return capturePlace(
      shiftNodes(flow().nodes, shifts),
      id,
      visible,
      ids.filter((pid) => !isTreeFolded(pid)),
      rf.getViewport(),
      { width, height },
    )
  }
  function leave() {
    closePanel()
    show({
      popup: null,
      projectFocus: '',
      projectPeek: '',
      center: '',
      reveal: '',
      edgeFocus: '',
      splitFocus: [],
    })
  }
  function remember() {
    const { auto, shifts } = mapFolds.getState()
    return returnPoint(capture(), flow().nodes, auto ? shifts : undefined)
  }
  function restore(place: Place, back = false) {
    if (busy) return
    const before = back ? undefined : remember()
    const current = ids.includes(place.project)
      ? place.project
      : ids.find((k) => place.expanded.includes(k)) || ids[0]
    if (!current) return
    leave()
    switchProject(current)
    const close = ids.filter((k) => !place.expanded.includes(k))
    const anchor = owner(flow().nodes.find((n) => n.id === place.anchor)) || current
    showFoldSet(close, anchor, back && previous ? priorShifts(previous, flow().nodes) : undefined)
    applyTreeFolds(Object.fromEntries(ids.map((k) => [k, !place.directory.includes(k)])))
    const nodes = shiftNodes(flow().nodes, mapFolds.getState().shifts)
    const camera = placeCamera(place, nodes, { width, height })
    if (camera) {
      const v = rf.getViewport()
      const near =
        Math.hypot(
          (camera.x / camera.zoom - v.x / v.zoom) * v.zoom,
          (camera.y / camera.zoom - v.y / v.zoom) * v.zoom,
        ) <
        width * 1.6
      rf.setViewport(camera, { duration: duration(near ? 235 : 0) })
      if (!near)
        play(
          document.querySelector('.react-flow__viewport'),
          [{ opacity: 0.35 }, { opacity: 1 }],
          175,
        )
    }
    places.setState({ previous: before })
    if (!nodes.some((n) => n.id === place.anchor)) say('原来的块已移除，已定位到项目起点')
  }
  useEffect(() => {
    if (!solo) return
    places.setState({ solo: undefined })
    if (busy || !ids.includes(solo)) return
    const same = id === solo && visible.length === 1 && visible[0] === solo
    const before = same && previous ? previous : remember()
    leave()
    switchProject(solo)
    showFoldSet(
      ids.filter((k) => k !== solo),
      solo,
    )
    applyTreeFolds(Object.fromEntries(ids.map((k) => [k, k !== solo])))
    places.setState({ previous: before })
    show({ projectPeek: solo })
  }, [solo])
  useEffect(() => {
    if (!opened) {
      edit(undefined)
      confirmRemove('')
    }
  }, [opened])
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        see().modal ||
        see().search ||
        (see().menu && see().menu !== 'places') ||
        e.key.toLowerCase() !== 'b' ||
        (e.target as Element)?.closest?.('textarea,input,select,[contenteditable]')
      )
        return
      e.preventDefault()
      if (window.innerWidth <= 1040) setNav(false, false)
      trigger.current?.click()
      trigger.current?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])
  function submit() {
    if (!editor?.name.trim()) return
    const updated = { ...editor, name: editor.name.trim() }
    const exists = saved.some((p) => p.key === updated.key)
    const next = exists
      ? saved.map((p) => (p.key === updated.key ? updated : p))
      : [updated, ...saved]
    const ok = saveBookmarks(next)
    show({ menu: '' })
    say(
      !ok
        ? '无法写入本机，仅本次可用'
        : exists
          ? '已更新书签名称'
          : '已保存视图「' + updated.name + '」',
    )
    trigger.current?.focus({ preventScroll: true })
  }
  function add() {
    const place = capture()
    if (place) edit({ ...place, key: nanoid(), name: (name || '画布').slice(0, 45) })
  }
  return (
    <>
      {projects.length > 1 && <i />}
      <div className="menu-parent places">
        <button
          className="open-places"
          ref={trigger}
          title="视图书签 (B)"
          aria-expanded={opened}
          aria-label="视图书签"
          onClick={() => show({ menu: opened ? '' : 'places', search: false, toast: '' })}
        >
          <Bookmark size={14} />
          <span>视图书签</span>
          <ChevronDown size={12} />
        </button>
        {opened && (
          <section
            className="dropdown places-panel"
            aria-label="画布视图书签"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                if (editor || remove) {
                  edit(undefined)
                  confirmRemove('')
                } else {
                  show({ menu: '' })
                  trigger.current?.focus()
                }
              }
            }}
          >
            {editor ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submit()
                }}
              >
                <label htmlFor="place-title">
                  {saved.some((p) => p.key === editor.key) ? '重命名视图' : '保存当前视图'}
                </label>
                <div className="place-name">
                  <Preview place={editor} />
                  <input
                    id="place-title"
                    aria-label="视图名称"
                    autoFocus
                    onFocus={(e) => e.currentTarget.select()}
                    maxLength={48}
                    value={editor.name}
                    onChange={(e) => edit({ ...editor, name: e.target.value })}
                  />
                </div>
                <p>保存项目展开状态、画布位置和缩放。仅此设备可用。</p>
                <div className="place-actions">
                  <button type="button" onClick={() => edit(undefined)}>
                    取消
                  </button>
                  <button className="primary" disabled={!editor.name.trim()}>
                    保存
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="places-title">
                  视图书签<kbd>B</kbd>
                </div>
                <button className="place-add" onClick={add}>
                  <BookmarkPlus size={16} />
                  保存当前视图
                </button>
                {projects.length > 1 && (
                  <button className="place-add" disabled={busy} onClick={() => onlyProject(id)}>
                    <FolderOpen size={16} />
                    只展开当前项目
                  </button>
                )}
                {!!saved.length && (
                  <>
                    <hr />
                    <div className="places-list">
                      {saved.map((p) => (
                        <div className="place-item" key={p.key}>
                          {remove === p.key ? (
                            <div className="remove-place">
                              <span>移除书签「{p.name}」？</span>
                              <button aria-label="取消移除" onClick={() => confirmRemove('')}>
                                <X size={15} />
                              </button>
                              <button
                                aria-label="确认移除"
                                onClick={() => {
                                  if (!saveBookmarks(saved.filter((s) => s.key !== p.key)))
                                    say('本机存储不可用，移除仅本次有效')
                                  confirmRemove('')
                                }}
                              >
                                <Check size={15} />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                className="place-target"
                                title={'打开视图「' + p.name + '」'}
                                disabled={busy}
                                onClick={() => restore(p)}
                              >
                                <Preview place={p} />
                                <span>
                                  {p.name}
                                  <small>
                                    {p.expanded.length} 个项目展开 · {Math.round(p.zoom * 100)}%
                                  </small>
                                </span>
                              </button>
                              <button title={'重命名「' + p.name + '」'} onClick={() => edit(p)}>
                                <Pencil size={13} />
                              </button>
                              <button
                                title={'移除书签「' + p.name + '」'}
                                onClick={() => confirmRemove(p.key)}
                              >
                                <Trash2 size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        )}
      </div>
      {previous && (
        <button
          className="previous-place"
          aria-label="返回上个视图"
          title="恢复之前的项目展开状态、位置和缩放"
          disabled={busy}
          onClick={() => restore(previous.place, true)}
        >
          <CornerUpLeft size={14} />
          <span>返回上个视图</span>
        </button>
      )}
    </>
  )
}
