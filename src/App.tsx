import { useEffect, useRef, useState } from 'react'
import { observeThreads } from './nativeThreads'
import { watchCatalog } from './catalog'
import { CatalogBar, DiscoveryMenuItem } from './CatalogBar'
import { plugin, widget, codexView } from './host'
import { PluginActions } from './PluginActions'
import { skin, setNav } from './layout'
import { LayoutSwitch, Nav, ContextPanel } from './Navigator'
import {
  ArrowLeft,
  PanelLeft,
  AlertTriangle,
  Boxes,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Command,
  Download,
  FolderOpen,
  GitBranch,
  List,
  MoreHorizontal,
  Network,
  NotebookPen,
  PanelTop,
  Plus,
  Search,
  Send,
  Settings2,
  Upload,
  X,
} from 'lucide-react'
import { useChatStore } from './stores/chatStore'
import { useFlowStore } from './stores/flowStore'
import { isMemory, isRoot } from './utils/projectGraph'
import { dbState, activeRoot } from './storage'
import {
  view,
  dialog,
  show,
  openChat,
  popup,
  focusProject,
  projectName,
  saveCanvas,
  closePanel,
  branch,
  saveBackup,
  see,
  names,
  backToMap,
  restorePage,
  toggleFocus,
} from './view'
import { searchNodes } from './utils/canvasSearch'
import { label, useModel } from './model'
import Canvas, { Glyph } from './components/canvas/Canvas'
import { Dialogs } from './Dialogs'
import { Drawer } from './Drawer'
import { ProjectMenu } from './ProjectMenu'

function Header() {
  const { menu, list, active: activeForTab } = view()
  const { projects, id } = dbState()
  const { config, busy } = useModel()
  const current = projects.find((p) => p.id === id)!
  const toggle = (m: string) => show({ menu: m === menu ? '' : m, search: false })
  const { style: theme, nav: mapNav, chatNav } = skin()
  const nav = activeForTab ? chatNav : mapNav
  const style = activeForTab ? 'chat' : theme
  return (
    <header>
      {activeForTab && (
        <button className="back-map" onClick={backToMap}>
          <ArrowLeft size={16} />
          返回画布
        </button>
      )}
      {style === 'graph' ? (
        <div className="brand">
          <img src="/mark.svg" width="22" alt="叙图标志" />
          <strong>叙图</strong>
        </div>
      ) : (
        <button
          className="icon panel-btn"
          title="显示侧栏"
          onClick={() => setNav(!!activeForTab, !nav)}
        >
          <PanelLeft size={16} />
        </button>
      )}
      <i className="divider" />
      <div className="menu-parent project-parent">
        <button className="title-btn" title="切换项目" onClick={() => toggle('project')}>
          <span>{current.name}</span>
          {current.example && <small>示例</small>}
          <ChevronDown size={15} />
        </button>
        {menu === 'project' && (
          <div className="dropdown projects">
            <p>定位到画布上的项目</p>
            <div className="project-list">
              {projects.map((p) => (
                <button
                  key={p.id}
                  className={p.id === id ? 'on' : ''}
                  disabled={!!busy}
                  onClick={() => {
                    focusProject(p.id)
                  }}
                >
                  <FolderOpen size={16} />
                  <span>{p.name}</span>
                  {p.id === id && <Check size={15} />}
                </button>
              ))}
            </div>
            <hr />
            <button disabled={!!busy} onClick={() => dialog('new')}>
              <Plus size={16} />
              新建项目
            </button>
            <button onClick={() => dialog('memory')}>
              <BookmarkPlus size={16} />
              新建记忆块
            </button>
            <button onClick={() => dialog('edit', activeRoot())}>
              <Settings2 size={16} />
              编辑当前项目
            </button>
          </div>
        )}
      </div>
      {!activeForTab && (
        <div className="view-switch">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              className={list === v ? 'active' : ''}
              title={v ? '列表' : '画布'}
              onClick={() => {
                closePanel()
                show({ list: v, query: '', ...(v ? { focusId: '' } : {}) })
              }}
            >
              {v ? <List /> : <Network />}
              <span>{v ? '列表' : '画布'}</span>
            </button>
          ))}
        </div>
      )}
      <div className="right-actions">
        {!activeForTab && <LayoutSwitch />}
        {plugin ? (
          <PluginActions />
        ) : codexView ? null : (
          <button
            className="model-button"
            disabled={!!busy}
            title="模型设置"
            onClick={() => dialog('model')}
          >
            {config.provider === 'notes' ? <NotebookPen /> : <Boxes />}
            <span>{label(config)}</span>
            <ChevronDown size={13} />
          </button>
        )}
        <div className="menu-parent">
          <button className="icon" title="导入、备份与设置" onClick={() => toggle('more')}>
            <MoreHorizontal size={20} />
          </button>
          {menu === 'more' && (
            <div className="dropdown extra">
              {!plugin && <DiscoveryMenuItem />}
              <button disabled={!!busy} onClick={() => dialog('import', plugin ? '' : 'file')}>
                <Upload />
                导入对话或项目
              </button>
              <button
                onClick={() => dialog('handoff', activeForTab || see().selected || activeRoot())}
              >
                <Send />
                带回 ChatGPT
              </button>
              <button onClick={saveCanvas}>
                <Download />
                导出整个画布
              </button>
              <button onClick={saveBackup} title={'仅导出「' + current.name + '」，不含跨项目连线'}>
                <Download />
                导出项目备份
              </button>
              <hr />
              {!widget && (
                <button disabled={!!busy} onClick={() => dialog('model')}>
                  <Settings2 />
                  模型设置
                </button>
              )}
              <button onClick={() => dialog('help')}>
                <CircleHelp />
                使用帮助
              </button>
            </div>
          )}
        </div>
        <button className="primary add" title="从项目起点新建会话" onClick={() => branch()}>
          <Plus size={17} /> <span>新会话</span>
        </button>
      </div>
    </header>
  )
}
function Explorer() {
  const { query, search, list } = view()
  const nodes = useFlowStore((s) => s.nodes)
  const conversations = useChatStore((s) => s.conversations)
  const edges = useFlowStore((s) => s.edges)
  const input = useRef<HTMLInputElement>(null)
  const [index, set] = useState(0)
  const term = query.trim()
  const filtered = nodes.filter((n) => !isRoot(n))
  const memories = filtered.filter(isMemory).length
  const many = dbState((s) => s.projects.length > 1)
  const results = term
    ? searchNodes(
        term,
        filtered.map((n) => ({
          id: n.id,
          topic:
            projectName(n.id) +
            ' ' +
            names(n.id) +
            ' ' +
            (n.data.memory?.text || n.data.brief || ''),
        })),
        conversations,
      )
    : filtered
        .map((n) => ({ nodeId: n.id, messageIds: [] as string[] }))
        .sort((a, b) => {
          const age = (id: string) =>
            conversations[id]?.messages.at(-1)?.timestamp ||
            nodes.find((n) => n.id === id)?.data.created ||
            0
          return age(b.nodeId) - age(a.nodeId)
        })
  useEffect(() => {
    if (search) {
      input.current?.focus()
    } else input.current?.blur()
  }, [search])
  const pick = (i: number) => {
    const r = results[i]
    if (r) openChat(r.nodeId, r.messageIds[0])
  }
  const rows = results.map(({ nodeId, messageIds }, i) => {
    const n = nodes.find((n) => n.id === nodeId)!
    const messages = conversations[n.id]?.messages || []
    const match = messages.find((m) => m.id === messageIds[0])
    const text =
      n.data.memory?.text ||
      match?.content ||
      n.data.brief ||
      messages.at(-1)?.content ||
      '暂无消息'
    const off =
      match || n.data.memory ? Math.max(0, text.toLowerCase().indexOf(term.toLowerCase()) - 16) : 0
    return (
      <button
        key={n.id}
        className={'result' + (search && index === i ? ' hover' : '')}
        onClick={() => pick(i)}
      >
        <Glyph icon={isMemory(n) ? 'memory' : n.data.icon} />
        <div>
          <b>
            {many && <span className="belong">{projectName(n.id)} / </span>}
            {names(n.id)}
          </b>
          <p>
            {off ? '…' : ''}
            {text.slice(off, off + 180)}
          </p>
        </div>
        {list && (
          <>
            <small>{isMemory(n) ? '独立记忆' : messages.length + ' 条消息'}</small>
            <small>
              <GitBranch size={14} />
              {edges.filter((e) => e.source === n.id).length} 条分支
            </small>
          </>
        )}
        <ChevronRight size={15} />
      </button>
    )
  })
  return (
    <div className={list ? 'list-page' : 'finder'}>
      {list && (
        <div className="list-title">
          <h2>{memories ? '会话与记忆' : many ? '全部项目的会话' : '项目会话'}</h2>
          <span>
            {filtered.length - memories} 段会话{memories ? ' · ' + memories + ' 条记忆' : ''}
          </span>
        </div>
      )}
      <div className="searchbox glass">
        <Search size={17} />
        <input
          ref={input}
          aria-label="搜索会话"
          placeholder="搜索会话、消息或记忆"
          value={query}
          onFocus={() => show({ search: true, menu: '' })}
          onChange={(e) => {
            set(0)
            show({ query: e.target.value, search: true })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) pick(index)
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
              e.preventDefault()
              const ix = (index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
              set(ix)
              document.querySelectorAll('.result')[ix]?.scrollIntoView({ block: 'nearest' })
            }
          }}
        />
        {query || search ? (
          <button
            className="icon"
            title="清除搜索"
            onClick={() => {
              show({ query: '', search: false })
              set(0)
            }}
          >
            <X size={15} />
          </button>
        ) : (
          <kbd>
            <Command size={11} /> K
          </kbd>
        )}
      </div>
      {(list || search) && (
        <div className={list ? 'list-rows' : 'results glass'}>
          {!list && <p>{term ? '搜索结果' : '最近会话'}</p>}
          {rows.length ? (
            rows
          ) : (
            <div className="zero">
              <PanelTop size={22} />
              {term ? '没有找到相关会话' : '从新会话开始吧'}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
export default function App() {
  const { list, active, toast, search, menu, popup: target } = view()
  const { style: theme, nav: mapNav, chatNav } = skin()
  const nav = active ? chatNav : mapNav
  const style = active ? 'chat' : theme
  useEffect(() => {
    const pop = (ev: PopStateEvent) => restorePage(ev.state)
    if (history.state?.conversation) restorePage(history.state)
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  const { saving, error } = dbState()
  useEffect(() => observeThreads(() => see().active), [])
  useEffect(watchCatalog, [])
  const busy = useModel((s) => s.busy)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const s = see()
      if (s.modal) return
      if (e.key === 'Escape') {
        if (s.menu || s.search) show({ menu: '', search: false, query: '' })
        else if (s.active) backToMap()
        else if (s.focusId && !s.selected && !s.choosing) toggleFocus(s.focusId)
        else closePanel()
      }
      if (
        !s.active &&
        !s.list &&
        !s.menu &&
        !s.search &&
        !s.choosing &&
        !e.repeat &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'f' &&
        (s.selected || s.focusId)
      ) {
        toggleFocus(s.selected || s.focusId)
      }
      if ((e.metaKey || e.ctrlKey) && ['k', 'f'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        show({ search: true, menu: '' })
        const input = document.querySelector<HTMLInputElement>('.searchbox input')
        input?.focus()
        input?.select()
      }
    }
    function context(e: MouseEvent) {
      const el = e.target as Element
      if (!el.closest('.navigator, .rail-projects') || see().modal) return
      const project = el.closest<HTMLElement>('[data-project-id]')?.dataset.projectId
      const node = el.closest<HTMLElement>('[data-tree-node]')?.dataset.treeNode
      if (!project && el.closest('button, input, textarea, a')) return
      e.preventDefault()
      popup({
        x: e.clientX,
        y: e.clientY,
        project: project || dbState.getState().id,
        tree: true,
        node,
      })
    }
    function outside(e: PointerEvent) {
      const el = e.target as Element
      if (see().menu && !el.closest('.menu-parent')) show({ menu: '' })
      if (see().search && !el.closest('.finder,.list-page')) show({ search: false, query: '' })
      if (window.innerWidth <= 1040 && !el.closest('.panel-btn,.navigator,.project-popup'))
        setNav(!!see().active, false)
    }
    document.addEventListener('contextmenu', context)
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('contextmenu', context)
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', outside)
    }
  }, [])
  return (
    <div
      className={'app ' + style + (nav ? ' with-nav' : '') + (active && !list ? ' reading' : '')}
    >
      <Nav />
      <div className="desk">
        <Header />
        {!plugin && <CatalogBar />}
        <main>
          {active ? (
            <>
              <Drawer key={active} id={active} />
              <ContextPanel id={active} />
              {search && <Explorer />}
            </>
          ) : (
            <div className="workspace">
              {!list && <Canvas />}
              {(list || search) && <Explorer />}
            </div>
          )}
        </main>
      </div>
      {error ? (
        <div className="storage-error">
          <AlertTriangle size={17} />
          {error}
        </div>
      ) : null}
      {busy && busy !== active && (
        <button className="ongoing" onClick={() => openChat(busy)}>
          {names(busy)} · 正在生成
        </button>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      <div className="sr" role="status">
        {widget ? '临时画布' : saving ? '保存中' : '已保存'}
      </div>
      {menu === 'context' && target && <ProjectMenu target={target} />}
      <Dialogs />
    </div>
  )
}
