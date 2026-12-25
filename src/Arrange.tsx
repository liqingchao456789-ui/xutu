import { useEffect, useState } from 'react'
import { useReactFlow, type Viewport } from '@xyflow/react'
import { create } from 'zustand'
import { ChevronUp, Folder, LayoutGrid, Undo2, X } from 'lucide-react'
import { dbState } from './storage'
import { flow } from './project'
import { useFlowStore } from './stores/flowStore'
import { applyPositions, planArrangement, type PositionChanges } from './utils/arrangeCanvas'
import { owner } from './utils/projectGraph'
import { mapFolds } from './folds'
import { say, see, show, view } from './view'
import './arrange.css'

type Placement = { changes: PositionChanges; camera: Viewport }
const history = create<{ last?: Placement; request?: { project?: string; undo?: boolean } }>(
  () => ({}),
)

export function organize(project?: string) {
  show({ menu: '', popup: null, toast: '' })
  history.setState({ request: { project } })
}
function undo() {
  show({ menu: '' })
  history.setState({ request: { undo: true } })
}

export function Arrange({ frame }: { frame: (duration?: number, focus?: string[]) => unknown }) {
  const { request, last } = history()
  const rf = useReactFlow()
  const open = view((s) => s.menu === 'arrange')
  const current = dbState((s) => s.id)
  const project = dbState((s) => s.projects.find((p) => p.id === current))
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const [fit, setFit] = useState<{ project?: string } | null>(null)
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
      flow().setNodes(restored)
      rf.setViewport(last.camera)
      say(moved === last.changes.size ? '已撤销整理' : '已恢复未手动调整的块')
      return
    }
    const changes = planArrangement(nodes, flow().edges, request.project)
    if (!changes.size) {
      say('已经整理好了')
      return
    }
    history.setState({ last: { changes, camera: rf.getViewport() } })
    flow().setNodes(applyPositions(nodes, changes))
    const name = request.project
      ? dbState.getState().projects.find((p) => p.id === request.project)?.name
      : ''
    setNotice({ text: name ? '已整理「' + name + '」' : '已整理画布 · ' + nodes.length + ' 个块' })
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
    frame(0, ids)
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
