import { useMemo, useRef, useEffect } from 'react'
import { codexView } from './host'
import { onlyProject } from './codexPlaces'
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  Folder,
  FolderOpen,
  LocateFixed,
  Settings2,
  Plus,
  FoldVertical,
  UnfoldVertical,
} from 'lucide-react'
import { useFlowStore } from './stores/flowStore'
import { mapFolds } from './folds'
import { dbState } from './storage'
import { useModel } from './model'
import { projectStats } from './utils/projectStats'
import { owner } from './utils/projectGraph'
import { dialog, locateProject, show, toggleProjectDisplay, view } from './view'
import './projectStatus.css'

export function ProjectStatus() {
  const { projects, id } = dbState()
  const current = projects.find((p) => p.id === id)
  const nodes = useFlowStore((s) => s.nodes)
  const edges = useFlowStore((s) => s.edges)
  const busy = useModel((s) => s.busy)
  const folds = mapFolds((s) => s.ids)
  const folded = folds.includes(id)
  const { menu, active, focusId, list, choosing } = view()
  const open = menu === 'project'
  const projectList = useRef<HTMLDivElement>(null)
  const totals = useMemo(() => projectStats(nodes, edges), [nodes, edges])
  const stats = totals.get(id)
  useEffect(() => {
    if (!open) return
    const list = projectList.current
    const selected = list?.querySelector<HTMLElement>('[aria-current="true"]')
    if (list && selected)
      list.scrollTop = selected.offsetTop - (list.clientHeight - selected.offsetHeight) / 2
  }, [open, id])
  if (!current || !stats) return null
  const root = nodes.find((n) => n.id === current.rootId)
  const name = current.name
  const answering = busy && owner(nodes.find((n) => n.id === busy)) === id
  const onMap = !active && !list && !choosing && !focusId
  const state = answering
    ? '回复中'
    : active
      ? '对话中'
      : focusId
        ? '聚焦中'
        : folded
          ? '已折叠'
          : '已展开'
  const Icon = folded ? Folder : FolderOpen
  const Fold = folded ? UnfoldVertical : FoldVertical
  const { conversations, memories, connections, linked } = stats
  const numbers = conversations + ' 段对话 · ' + memories + ' 条记忆'
  return (
    <div className="menu-parent project-parent project-status">
      <button
        className="title-btn"
        title="切换项目"
        aria-label={
          '当前项目「' +
          name +
          '」 · ' +
          state +
          ' · ' +
          numbers +
          ' · ' +
          connections +
          ' 条跨项目连线'
        }
        aria-expanded={open}
        onClick={() => show({ menu: open ? '' : 'project', search: false })}
      >
        <Icon size={17} className="status-folder" />
        <span title={name}>{name}</span>
        <em>{state}</em>
        <small>
          {conversations} <b>段</b>对话 · {memories} <b>条</b>记忆
          {connections > 0 && <i> · {connections} 条跨项目连线</i>}
        </small>
        <ChevronDown size={14} className="status-arrow" />
      </button>
      {open && (
        <div className="dropdown projects" aria-label="当前项目详情">
          <div className="project-summary">
            <div>
              <strong>{name}</strong>
              <em>{state}</em>
            </div>
            <div className="project-figures">
              {numbers} · {connections} 条跨项目连线
            </div>
            {(linked > 0 || root?.data.catalog) && (
              <div className="project-sync-status">
                {root?.data.catalog?.missing
                  ? 'Codex 目录中未找到此项目'
                  : linked > 0
                    ? linked + ' 段已启用 Codex 同步'
                    : '已关联 Codex 项目'}
              </div>
            )}
            {root?.data.brief && <p title={root.data.brief}>{root.data.brief}</p>}
          </div>
          <div className="status-actions">
            <button disabled={!!busy} onClick={() => locateProject(id)}>
              <LocateFixed />
              在画布定位
            </button>
            {onMap && (
              <button onClick={() => toggleProjectDisplay(id, 'header')}>
                <Fold />
                {folded ? '展开项目' : '折叠项目'}
              </button>
            )}
          </div>
          {codexView && onMap && projects.length > 1 && (
            <button className="only-project" disabled={!!busy} onClick={() => onlyProject(id)}>
              <FolderOpen size={15} />
              只展开此项目
            </button>
          )}
          <hr />
          <p className="switch-heading">切换项目</p>
          <div className="project-list" ref={projectList}>
            {projects.map((p) => {
              const Glyph = folds.includes(p.id) ? Folder : FolderOpen
              return (
                <button
                  key={p.id}
                  aria-current={p.id === id ? 'true' : undefined}
                  title={'定位项目「' + p.name + '」'}
                  className={p.id === id ? 'on' : ''}
                  disabled={!!busy}
                  onClick={() => locateProject(p.id)}
                >
                  <Glyph size={16} />
                  <span>{p.name}</span>
                  {p.id === id ? (
                    <Check size={15} />
                  ) : (
                    <small aria-hidden="true">{totals.get(p.id)?.conversations || 0}</small>
                  )}
                </button>
              )
            })}
          </div>
          <hr />
          <button disabled={!!busy} onClick={() => dialog('new')}>
            <Plus />
            新建项目
          </button>
          <button onClick={() => dialog('memory')}>
            <BookmarkPlus />
            新建记忆块
          </button>
          <button onClick={() => dialog('edit', current.rootId)}>
            <Settings2 />
            编辑当前项目
          </button>
        </div>
      )}
    </div>
  )
}
