import { useLayoutEffect, useRef } from 'react'
import { organize } from './Arrange'
import { onlyProject } from './codexPlaces'
import { codexView } from './host'
import { jumpToCodex, useDesktopJump } from './desktopJump'
import { codexContext } from './codexContext'
import {
  FolderPlus,
  FolderOpen,
  LayoutGrid,
  LocateFixed,
  BookmarkPlus,
  Send,
  Focus,
  MessageSquarePlus,
  GitBranch,
  Pencil,
  ChevronRight,
  ChevronDown,
  ArrowRight,
  ArrowRightLeft,
  Settings2,
  BetweenHorizontalStart,
} from 'lucide-react'
import { isRoot, isMemory } from './utils/projectGraph'
import { dbState, activeRoot, switchProject } from './storage'
import { flow, newPosition } from './project'
import { placementNodes } from './utils/foldLayout'
import {
  branch,
  closePanel,
  dialog,
  names,
  openChat,
  nodeById,
  show,
  view,
  toggleFocus,
  locateProject,
  type Popup,
} from './view'
import { isTreeFolded, toggleTreeProject, setTreeFolded } from './projectTree'
import { mapFolds, setMapFold } from './folds'
import { useModel } from './model'
import { setNav, skin } from './layout'
import './projectMenu.css'

export function ProjectMenu({ target }: { target: Popup }) {
  const panel = useRef<HTMLDivElement>(null)
  const { x, y, node, point, edge, tree, project: id } = target
  const jump = useDesktopJump(node || '')
  const direct = codexContext((s) => s.supported && s.phase === 'ready')
  const busy = useModel((s) => !!s.busy)
  const project = dbState((s) => s.projects.find((p) => p.id === id))
  const current = dbState((s) => s.id)
  const disabled = busy && current !== id
  const mapFolded = mapFolds((s) => s.ids.includes(id))
  const focusId = view((s) => s.focusId)
  const canArrange = view((s) => !s.active && !s.focusId && !s.list && !s.choosing)
  const folded = tree ? isTreeFolded(id) : mapFolded
  const theme = skin((s) => s.style)
  const fromRail = !view((s) => s.active) && theme === 'graph'
  useLayoutEffect(() => {
    const el = panel.current
    if (!el) return
    const position = () => {
      el.style.left = Math.max(6, Math.min(x, window.innerWidth - el.offsetWidth - 6)) + 'px'
      el.style.top = Math.max(6, Math.min(y, window.innerHeight - el.offsetHeight - 6)) + 'px'
    }
    position()
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [target])
  if (!project) return null
  function choose() {
    if (disabled) return false
    if (id !== current) {
      switchProject(id)
      show({ menu: '' })
    }
    if (window.innerWidth <= 1040) {
      setNav(false, false)
      setNav(true, false)
    }
    return dbState.getState().id === id
  }
  const card = node && !isRoot(nodeById(node))
  const projectEdge =
    edge && isRoot(nodeById(flow().edges.find((e) => e.id === edge)?.target || ''))
  const memory = !!node && isMemory(nodeById(node))
  const title = card ? project.name + ' / ' + names(node) : project.name
  return (
    <div
      className="menu-parent project-popup"
      ref={panel}
      role="menu"
      aria-label="快捷操作"
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if ((e.target as Element).closest('button')) show({ popup: null })
      }}
      onKeyDown={(e) => {
        if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
          e.preventDefault()
          const items = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
          ]
          const i = items.indexOf(document.activeElement as HTMLButtonElement)
          const next =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? items.length - 1
                : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          items[next]?.focus()
        } else if (e.key === 'Tab') show({ menu: '', popup: null })
      }}
    >
      <p>{title}</p>
      {card && (
        <>
          {jump && (
            <button role="menuitem" onClick={() => jumpToCodex(node)}>
              <ArrowRight />在 Codex 打开
            </button>
          )}
          <button
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              if (choose()) openChat(node)
            }}
          >
            <ArrowRight />
            {memory ? '编辑记忆' : jump ? (direct ? '整理消息' : '画布内聊') : '进入对话'}
          </button>
          <button role="menuitem" onClick={() => toggleFocus(node)}>
            <Focus />
            {focusId === node ? '退出聚焦' : '聚焦关联'}
          </button>
          <button
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              if (choose()) branch([node])
            }}
          >
            <GitBranch />
            {memory ? '使用记忆新建会话' : '从这里创建分支'}
          </button>
          {!memory && (
            <button
              role="menuitem"
              disabled={disabled}
              onClick={() => {
                if (choose()) dialog('edit', node)
              }}
            >
              <Pencil />
              编辑会话
            </button>
          )}
          <hr />
        </>
      )}
      {edge && (
        <>
          <button role="menuitem" onClick={() => dialog('insert', edge)}>
            <BetweenHorizontalStart />
            {projectEdge ? '插入已有项目' : '插入已有会话'}
          </button>
          <button role="menuitem" onClick={() => dialog('edge', edge)}>
            <Settings2 />
            {projectEdge ? '项目共享' : '上下文继承'}
          </button>
          <hr />
        </>
      )}
      <button
        role="menuitem"
        disabled={disabled}
        onClick={() => {
          if (!choose()) return
          if (isTreeFolded(id)) setTreeFolded(id, false)
          const { ids, shifts } = mapFolds.getState()
          branch(
            [activeRoot(id)],
            newPosition(point, focusId ? undefined : placementNodes(flow().nodes, id, ids, shifts)),
          )
        }}
      >
        <MessageSquarePlus />
        新建对话
      </button>
      <button role="menuitem" disabled={busy} onClick={() => dialog('new')}>
        <FolderPlus />
        新建项目
      </button>
      <button role="menuitem" onClick={() => dialog('handoff', node || activeRoot(id))}>
        <Send />
        带回 ChatGPT
      </button>
      <button
        role="menuitem"
        disabled={disabled}
        onClick={() => {
          if (!choose()) return
          if (isTreeFolded(id)) setTreeFolded(id, false)
          dialog('memory')
        }}
      >
        <BookmarkPlus />
        新建记忆块
      </button>
      {!card && !edge && (
        <>
          <hr />
          {(node || tree) && (
            <button role="menuitem" onClick={() => dialog('sources', activeRoot(id))}>
              <ArrowRightLeft />
              连接项目
            </button>
          )}
          {(node || tree) && (
            <button
              role="menuitem"
              disabled={disabled}
              onClick={() => {
                if (choose()) locateProject(id)
              }}
            >
              <LocateFixed />
              在画布定位
            </button>
          )}
          {codexView && canArrange && (node || tree) && dbState.getState().projects.length > 1 && (
            <button
              role="menuitem"
              disabled={busy}
              onClick={() => {
                if (window.innerWidth <= 1040) setNav(false, false)
                show({ menu: '' })
                onlyProject(id)
              }}
            >
              <FolderOpen />
              只展开此项目
            </button>
          )}
          {canArrange && (
            <button role="menuitem" onClick={() => organize(tree || node ? id : undefined)}>
              <LayoutGrid />
              {tree || node ? '整理此项目' : '整理画布'}
            </button>
          )}
          {(!focusId || tree) && (
            <button
              role="menuitem"
              onClick={() => {
                if (tree) {
                  toggleTreeProject(id)
                  show({ menu: fromRail ? 'tree' : '' })
                } else {
                  closePanel()
                  setMapFold(id, !folded, true)
                }
              }}
            >
              {folded ? <ChevronRight /> : <ChevronDown />}
              {folded ? '展开项目' : '折叠项目'}
            </button>
          )}
          <button
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              if (choose()) dialog('edit', activeRoot(id))
            }}
          >
            <Pencil />
            编辑项目
          </button>
        </>
      )}
    </div>
  )
}
