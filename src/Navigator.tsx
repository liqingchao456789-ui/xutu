import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { isTreeFolded, toggleTreeProject, useTreeFolds, setTreeFolded } from './projectTree'
import { codexView, isWindows, widget } from './host'
import { selectDesktopCard } from './desktopJump'
import { duration, motion, play, setReduceMotion } from './codexMotion'
import './projectTree.css'
import { RelationButtons, SourceList } from './Inspect'
import {
  Bookmark,
  PanelLeft,
  Folder,
  FolderTree,
  ChevronRight,
  FileUp,
  Settings2,
  Plus,
  GitMerge,
  Check,
  ChevronDown,
  Layout as LayoutIcon,
  MessageSquare,
  Search,
  ArrowUpRight,
  CircleHelp,
} from 'lucide-react'
import { useFlowStore } from './stores/flowStore'
import { useModel } from './model'
import { skin, setNav, changeLayout, layouts, type Layout } from './layout'
import {
  dialog,
  view,
  openChat,
  show,
  branch,
  toggle,
  names,
  toggleProjectDisplay,
  see,
} from './view'
import { owner, isRoot, isMemory } from './utils/projectGraph'
import type { ChatNode } from './types/flow'
import { dbState, activeRoot, switchProject } from './storage'
import { resolveContext } from './utils/inheritance'

export const number = (index: number) => String(index).padStart(2, '0')
export function LayoutSwitch() {
  const style = skin((s) => s.style)
  const menu = view((s) => s.menu)
  const { reduce, system } = motion()
  return (
    <div className="menu-parent layout-switch">
      <button title="切换界面" onClick={() => show({ menu: menu === 'layout' ? '' : 'layout' })}>
        <LayoutIcon size={15} />
        <span>{layouts[style]}</span>
        <ChevronDown size={13} />
      </button>
      {menu === 'layout' && (
        <div className="dropdown">
          {(Object.keys(layouts) as Layout[]).map((k) => (
            <button
              key={k}
              onClick={() => {
                changeLayout(k)
                show({ menu: '' })
              }}
            >
              <span>{layouts[k]}</span>
              {style === k && <Check size={15} />}
            </button>
          ))}
          {codexView && (
            <>
              <hr />
              <button
                aria-label="减少动效"
                aria-pressed={reduce || system}
                disabled={system}
                title={system ? '已跟随 macOS 的减少动态效果设置' : '关闭画布移动和界面过渡'}
                onClick={() => setReduceMotion(!reduce)}
              >
                <span>{system ? '减少动效 · 跟随系统' : '减少动效'}</span>
                {(reduce || system) && <Check size={15} />}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function visitProject(id: string) {
  if (id !== dbState.getState().id) {
    if (useModel.getState().busy) return false
    switchProject(id)
    if (id !== dbState.getState().id) return false
    show({ menu: '' })
  }
  if (isTreeFolded(id)) setTreeFolded(id, false)
  return true
}

function TreeBranch({ folded, children }: { folded: boolean; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const previous = useRef(folded)
  const [present, setPresent] = useState(!folded)
  useLayoutEffect(() => {
    const element = ref.current
    if (folded === previous.current) return
    previous.current = folded
    if (!codexView) return
    if (!element || !duration(1)) return setPresent(!folded)
    // Cap travel at the viewport for very long session lists.
    const limit = element.closest('.project-tree')?.clientHeight ?? element.scrollHeight
    const height = Math.min(element.scrollHeight, limit + 40) + 'px'
    const full = { maxHeight: height, opacity: 1 }
    const empty = { maxHeight: '0px', opacity: 0 }
    const a = play(element, folded ? [full, empty] : [empty, full], folded ? 158 : 198)
    if (!a) return setPresent(!folded)
    if (!folded) setPresent(true)
    let current = true
    const finish = () => {
      if (current && folded) setPresent(false)
    }
    void a.finished.then(finish, finish)
    return () => {
      current = false
      a.cancel()
    }
  }, [folded])
  if (!codexView) return folded ? null : <div className="tree">{children()}</div>
  if (folded && !present) return null
  return (
    <div ref={ref} className="tree" inert={folded} aria-hidden={folded}>
      {children()}
    </div>
  )
}

function ProjectTree() {
  const { active, choosing, multi, selected, codexHere } = view()
  const current = dbState((s) => s.id)
  const projects = dbState((s) => s.projects)
  const busy = useModel((s) => s.busy)
  const folds = useTreeFolds()
  const nodes = useFlowStore((s) => s.nodes)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const group = scroll.current?.querySelector('.current-project')
    const row = group?.querySelector('.tree .current') ?? group?.querySelector('.project-row')
    row?.scrollIntoView({ block: 'nearest' })
  }, [current, active, selected, codexHere])

  return (
    <>
      <div className="nav-label">
        <span>项目目录</span>
        <button className="icon" title="新建项目" disabled={!!busy} onClick={() => dialog('new')}>
          <Plus size={15} />
        </button>
      </div>
      <div className="project-tree" ref={scroll}>
        {projects.map((project) => {
          const { id, name } = project
          const here = id === current
          const folded = folds[id] ?? !here
          const disabled = !!busy && !here
          const items = nodes.filter((n) => !isRoot(n) && owner(n) === id)
          const sessions = items.filter((n) => !isMemory(n))
          const ordinal = new Map(sessions.map((n, i) => [n.id, i + 1]))
          if (sessions.some((n) => n.data.catalog))
            sessions.sort(
              (a, b) =>
                (b.data.catalog?.updatedAt ?? (b.data.created ?? 0) / 1000) -
                (a.data.catalog?.updatedAt ?? (a.data.created ?? 0) / 1000),
            )
          const memories = items.filter(isMemory)
          function row(n: ChatNode, i: number) {
            const memory = isMemory(n)
            const label = active ? names(n.id) : n.data.topic
            return (
              <button
                key={n.id}
                data-tree-node={n.id}
                data-tree-memory={memory || undefined}
                className={
                  (active || selected || (!choosing && codexHere)) === n.id || multi.includes(n.id)
                    ? 'current'
                    : ''
                }
                title={memory ? '记忆 · ' + n.data.topic : undefined}
                disabled={disabled}
                onClick={(event) => {
                  if (!active && (choosing || event.shiftKey)) toggle(n.id)
                  else if (memory && active) openChat(n.id)
                  else if (visitProject(id) && !selectDesktopCard(n.id)) openChat(n.id)
                }}
              >
                {memory ? (
                  <Bookmark size={15} />
                ) : active ? (
                  <MessageSquare size={15} />
                ) : (
                  <code>{number(ordinal.get(n.id) ?? i + 1)}</code>
                )}
                <span>{label}</span>
              </button>
            )
          }
          return (
            <section
              className={'project-group' + (here ? ' current-project' : '')}
              key={id}
              data-project-id={id}
            >
              <div className="project-row" data-tree-project={id}>
                <button
                  className="fold-arrow"
                  title={folded ? '只展开目录' : '只折叠目录'}
                  aria-expanded={!folded}
                  aria-label={(folded ? '展开项目' : '折叠项目') + '「' + name + '」'}
                  onClick={(event) => {
                    event.stopPropagation()
                    toggleTreeProject(id)
                  }}
                >
                  <ChevronRight size={14} />
                </button>
                <button
                  className="nav-folder"
                  title={(folded ? '展开' : '折叠') + '「' + name + '」'}
                  aria-expanded={!folded}
                  aria-label={name}
                  aria-current={here ? 'true' : undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    toggleProjectDisplay(id, 'tree')
                  }}
                >
                  <Folder size={15} />
                  <b>{name}</b>
                  {folded ? (
                    <small className="tree-count">
                      {sessions.length}
                      {memories.length > 0 && (
                        <>
                          <Bookmark size={11} />
                          {memories.length}
                        </>
                      )}
                    </small>
                  ) : (
                    project.example && <small>示例</small>
                  )}
                </button>
                <button
                  className="project-add"
                  title={'在「' + name + '」新建会话'}
                  disabled={disabled}
                  onClick={() => {
                    if (visitProject(id)) branch()
                  }}
                >
                  <Plus size={15} />
                </button>
              </div>
              <TreeBranch folded={folded}>
                {() => (
                  <>
                    {!items.length && <div className="tree-empty">暂无会话</div>}
                    {sessions.map(row)}
                    {memories.length > 0 && (
                      <>
                        <div className="tree-memory-heading">记忆 · {memories.length}</div>
                        {memories.map(row)}
                      </>
                    )}
                  </>
                )}
              </TreeBranch>
            </section>
          )
        })}
      </div>
    </>
  )
}

export function Nav() {
  const { style: theme, nav: mapNav, chatNav } = skin()
  const { active, choosing, menu, popup } = view()
  const treeOpen = menu === 'tree' || (menu === 'context' && popup?.tree)
  const nav = active ? chatNav : mapNav
  const style = active ? 'chat' : theme
  const busy = useModel((s) => s.busy)
  if (style === 'graph')
    return (
      <div className="rail">
        <button title="搜索" onClick={() => show({ search: true })}>
          <Search />
        </button>
        <div className="menu-parent">
          <button
            title="项目目录"
            aria-expanded={treeOpen}
            onClick={() => show({ menu: menu === 'tree' ? '' : 'tree', search: false })}
          >
            <FolderTree />
          </button>
          {treeOpen && (
            <div className="rail-projects">
              <ProjectTree />
            </div>
          )}
        </div>
        <button title="项目设置" onClick={() => dialog('edit', activeRoot())}>
          <Folder />
        </button>
        <button disabled={!!busy} title="导入对话" onClick={() => dialog('import')}>
          <FileUp />
        </button>
        <button
          title="多选合并"
          onClick={() => show({ choosing: !choosing, multi: [], active: '' })}
        >
          <GitMerge />
        </button>
        <div className="space" />
        <button title="使用帮助" onClick={() => dialog('help')}>
          <CircleHelp />
        </button>
        {!widget && (
          <button title="模型设置" disabled={!!busy} onClick={() => dialog('model')}>
            <Settings2 />
          </button>
        )}
      </div>
    )
  if (!nav) return null
  return (
    <div
      className="navigator"
      onClick={(e) => {
        if (window.innerWidth <= 1040 && (e.target as Element).closest('button')) {
          setNav(!!active, false)
          if (!!active !== !!see().active) setNav(!!see().active, false)
        }
      }}
    >
      <div className="nav-head">
        <div className="brand">
          <img width="23" src="/mark.svg" />
          <strong>叙图</strong>
        </div>
        <button className="icon" title="收起侧栏" onClick={() => setNav(!!active, false)}>
          <PanelLeft size={17} />
        </button>
      </div>
      <div className="nav-menu">
        {style === 'chat' && (
          <button onClick={() => branch()}>
            <Plus size={17} />
            新会话
          </button>
        )}
        <button className="nav-search" onClick={() => show({ search: true, menu: '' })}>
          <Search size={16} />
          搜索会话<kbd>{isWindows ? 'Ctrl K' : '⌘ K'}</kbd>
        </button>
        <button disabled={!!busy} onClick={() => dialog('import')}>
          <FileUp size={16} />
          {widget ? '导入对话' : '添加已有会话'}
        </button>
      </div>
      <ProjectTree />
      <div className="space" />
      <div className="nav-end">
        <button onClick={() => dialog('help')}>
          <CircleHelp size={15} />
          使用帮助
        </button>
        {widget ? (
          <small className="host-local">临时画布 · 关闭前请导出</small>
        ) : (
          <button onClick={() => dialog('model')} disabled={!!busy}>
            <Settings2 size={15} />
            模型设置
          </button>
        )}
      </div>
    </div>
  )
}
export function ContextPanel({ id }: { id: string }) {
  const { nodes, edges } = useFlowStore()
  const node = nodes.find((n) => n.id === id)!
  const { sources, edgeIds } = resolveContext({ nodes, edges, conversations: {} }, id)
  const parents = edges
    .filter((e) => e.target === id && edgeIds.includes(e.id))
    .map((e) => e.source)
  const indirect = sources.map((s) => s.id).filter((s) => !parents.includes(s))
  // A compact two-level layout can only show a common parent if each branch has it.
  const shared =
    indirect.length === 1 &&
    parents.every((p) =>
      edges.some((e) => edgeIds.includes(e.id) && e.source === indirect[0] && e.target === p),
    )
  const simple =
    parents.length <= 2 &&
    (indirect.length === 0 || shared) &&
    edgeIds.length === parents.length * (shared ? 2 : 1)
  const rest = shared ? [indirect[0]] : []
  function entry(key: string) {
    const n = nodes.find((n) => n.id === key)!
    return (
      <button
        onClick={() => openChat(n.id)}
        key={key}
        className={key === id ? 'selected' : ''}
        title={(isMemory(n) ? '记忆 · ' : '') + n.data.topic}
      >
        {isRoot(n) ? (
          <Folder size={15} />
        ) : isMemory(n) ? (
          <Bookmark size={15} />
        ) : (
          <MessageSquare size={14} />
        )}
        <span>{names(n.id)}</span>
      </button>
    )
  }
  const divisor = (
    <svg className="bifurcation" viewBox="0 0 304 32" preserveAspectRatio="none">
      <path
        d={
          parents.length === 2
            ? 'M152 0V10Q152 16 146 16H79Q73 16 73 22V32M152 0V10Q152 16 158 16H225Q231 16 231 22V32'
            : 'M152 0V32'
        }
      />
    </svg>
  )
  return (
    <aside className="context-panel">
      <div className="context-head">
        会话来源
        <button onClick={() => dialog('sources', id)} className="icon" title="管理来源">
          <Settings2 size={16} />
        </button>
      </div>
      {simple && parents.length > 0 ? (
        <div className="local-map">
          {!!rest.length && (
            <>
              {rest.map(entry)}
              {divisor}
            </>
          )}
          {!!parents.length && (
            <>
              <div className={'b-nodes' + (parents.length === 2 ? ' pair' : '')}>
                {parents.map(entry)}
              </div>
              <div className="upside">{divisor}</div>
            </>
          )}
          {entry(node.id)}
        </div>
      ) : (
        <div className="edge-list">
          {edges
            .filter((e) => edgeIds.includes(e.id))
            .map((e) => (
              <button key={e.id} onClick={() => dialog('edge', e.id)}>
                <span>
                  {isMemory(nodes.find((n) => n.id === e.source)) && (
                    <Bookmark size={13} aria-label="记忆" />
                  )}
                  {names(e.source)}
                </span>
                →<span>{names(e.target)}</span>
              </button>
            ))}
        </div>
      )}
      <RelationButtons id={id} />
      <SourceList id={id} />
      <button
        className="preview-link"
        title="预览实际发送的上下文"
        onClick={() => dialog('preview', id)}
      >
        预览上下文
        <ArrowUpRight size={15} />
      </button>
    </aside>
  )
}
