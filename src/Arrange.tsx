import { useEffect, useState } from 'react'
import { useReactFlow, useStoreApi, type Viewport } from '@xyflow/react'
import { create } from 'zustand'
import { ChevronUp, Folder, LayoutGrid, Undo2, X, Check, Shrink } from 'lucide-react'
import { dbState } from './storage'
import { codexView } from './host'
import { animateArrangement } from './codexMotion'
import { flow } from './project'
import { useFlowStore } from './stores/flowStore'
import { applyPositions, planArrangement, type PositionChanges } from './utils/arrangeCanvas'
import { owner } from './utils/projectGraph'
import { mapFolds, refreshFoldLayout, setAutoFoldLayout } from './folds'
import type { Shifts } from './utils/foldLayout'
import type { ChatNode } from './types/flow'
import { say, see, show, view } from './view'
import './arrange.css'

type Placement = {
  changes: PositionChanges
  camera: Viewport
  shifts: Shifts
  folds: string[]
  automatic: boolean
}
type FrameRequest = { project?: string; focus?: string[] }
const history = create<{ last?: Placement; request?: FrameRequest & { undo?: boolean } }>(
  () => ({}),
)

export function organize(project?: string, focus?: string[]) {
  show({ menu: '', popup: null, toast: '' })
  history.setState({ request: { project, focus } })
}
function undo() {
  show({ menu: '' })
  history.setState({ request: { undo: true } })
}

export function Arrange({ frame }: { frame: (duration?: number, focus?: string[]) => unknown }) {
  const { request, last } = history()
  const rf = useReactFlow()
  const surface = useStoreApi<ChatNode>()
  const open = view((s) => s.menu === 'arrange')
  const current = dbState((s) => s.id)
  const { ids, shifts, auto } = mapFolds()
  const project = dbState((s) => s.projects.find((p) => p.id === current))
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const [fit, setFit] = useState<FrameRequest | null>(null)
  const count = useFlowStore((s) => s.nodes.length)
  useEffect(() => {
    if (!request) return
    history.setState({ request: undefined })
    const nodes = flow().nodes
    if (nodes.some((n) => n.dragging)) return
    if (request.undo) {
      if (!last) return
      const restored = applyPositions(nodes, last.changes, true)
      const moved = restored.filter((n, i) => n !== nodes[i]).length
      history.setState({ last: undefined })
      setNotice(null)
      if (!moved) {
        say('位置已被修改，保留当前布局')
        return
      }
      animateArrangement()
      flow().setNodes(restored)
      refreshFoldLayout(
        undefined,
        last.folds === ids && last.automatic === auto ? last.shifts : undefined,
      )
      rf.setViewport(last.camera)
      say(moved === last.changes.size ? '已撤销整理' : '已恢复未手动调整的块')
      return
    }
    const changes = planArrangement(nodes, flow().edges, request.project)
    if (!changes.size) {
      if (request.focus) setFit(request)
      say('已经整理好了')
      return
    }
    history.setState({
      last: { changes, camera: rf.getViewport(), shifts, folds: ids, automatic: auto },
    })
    animateArrangement()
    flow().setNodes(applyPositions(nodes, changes))
    refreshFoldLayout(request.project)
    const name = request.project
      ? dbState.getState().projects.find((p) => p.id === request.project)?.name
      : ''
    setNotice({ text: name ? '已整理「' + name + '」' : '已整理画布 · ' + nodes.length + ' 个块' })
    if (request.focus) {
      setFit(request)
      return
    }
    const focus = see().selected || see().codexHere
    const n = nodes.find((n) => n.id === focus)
    if (
      n &&
      (!request.project || owner(n) === request.project) &&
      !mapFolds.getState().ids.includes(owner(n))
    ) {
      show({ center: n.id })
    } else setFit({ project: request.project })
  }, [request])
  useEffect(() => {
    if (!fit) return
    const ids = fit.project
      ? flow()
          .nodes.filter((n) => owner(n) === fit.project)
          .map((n) => n.id)
      : undefined
    frame(0, fit.focus ?? ids)
    setFit(null)
  }, [fit])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 7500)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!last) return
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.shiftKey ||
        e.altKey ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== 'z'
      )
        return
      if (
        see().modal ||
        see().search ||
        see().active ||
        (e.target as Element)?.closest?.('textarea,input,select,[contenteditable]')
      )
        return
      e.preventDefault()
      undo()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [last])
  return (
    <>
      <div className="menu-parent layout-commands">
        <button
          className="tidy"
          title="整理画布"
          aria-label="整理画布"
          disabled={count < 2}
          onClick={() => organize()}
        >
          <LayoutGrid size={15} />
          <span>整理画布</span>
        </button>
        <button
          className="tidy-options"
          title="整理选项"
          aria-expanded={open}
          onClick={() => show({ menu: open ? '' : 'arrange' })}
        >
          <ChevronUp size={13} />
        </button>
        {open && (
          <div className="dropdown arrange-menu">
            <p title={project?.name}>{project?.name}</p>
            <button onClick={() => organize(current)}>
              <Folder size={15} />
              只整理当前项目
            </button>
            <button onClick={() => organize()}>
              <LayoutGrid size={15} />
              整理整个画布
            </button>
            {codexView && (
              <button
                aria-pressed={auto}
                title="按可见内容调整项目间距，保留组内布局"
                onClick={() => {
                  const camera = rf.getViewport()
                  const { width, height } = surface.getState()
                  const center = {
                    x: (width / 2 - camera.x) / camera.zoom,
                    y: (height / 2 - camera.y) / camera.zoom,
                  }
                  let anchor = current,
                    best = Infinity
                  for (const n of surface.getState().nodes) {
                    const d = Math.hypot(
                      n.position.x + 130 - center.x,
                      n.position.y + 74 - center.y,
                    )
                    if (d < best) {
                      best = d
                      anchor = owner(n)
                    }
                  }
                  const before = shifts.get(anchor)
                  animateArrangement()
                  setAutoFoldLayout(!auto, anchor)
                  const after = mapFolds.getState().shifts.get(anchor)
                  rf.setViewport({
                    zoom: camera.zoom,
                    x: camera.x + ((before?.x ?? 0) - (after?.x ?? 0)) * camera.zoom,
                    y: camera.y + ((before?.y ?? 0) - (after?.y ?? 0)) * camera.zoom,
                  })
                  show({ menu: '' })
                }}
              >
                <Shrink size={15} />
                折叠时自动靠拢
                {auto && <Check size={15} className="auto-check" />}
              </button>
            )}
            <hr />
            <button disabled={!last} onClick={undo}>
              <Undo2 size={15} />
              撤销上次整理
            </button>
          </div>
        )}
      </div>
      {notice && !open && (
        <div className="layout-confirmation" role="status">
          <span>{notice.text}</span>
          <button
            onClick={() => {
              frame()
            }}
          >
            查看全图
          </button>
          <button onClick={undo} aria-label="撤销整理">
            <Undo2 size={14} />
            撤销
          </button>
          <button className="icon" title="关闭整理提示" onClick={() => setNotice(null)}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  )
}
