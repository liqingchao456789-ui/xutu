import { cardIndex } from '../../utils/cardIndex'
import { skin } from '../../layout'
import { appearance, activeTheme } from '../../appearance/store'
import { Backdrop } from '../../appearance/Backdrop'
import { codexView } from '../../host'
import { jumpToCodex } from '../../desktopJump'
import { overlay } from '../../catalog'
import { CodexViews } from '../../CodexViews'
import { duration as motionTime, pulseCard } from '../../codexMotion'
import { useCanvasEffects } from './useCanvasEffects'
import { mapFolds, noShifts, setMapFold, setMapFolds } from '../../folds'
import { shiftNodes, unproject } from '../../utils/foldLayout'
import { useFoldMotion } from './useFoldMotion'
import { setTreeFolds } from '../../projectTree'
import { useInsertion } from './useInsertion'
import './connections.css'
import { dbState, activeRoot } from '../../storage'
import {
  isMemory,
  isRoot,
  owner,
  projectPair,
  visibleGraph,
  focusedGraph,
} from '../../utils/projectGraph'
import './shared.css'
import { Inspect } from '../../Inspect'
import { number } from '../../Navigator'
import { useMemo, useEffect, useLayoutEffect, useState, memo, useRef } from 'react'
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  type Viewport,
  type NodeProps,
  type EdgeProps,
  type OnConnectEnd,
  BaseEdge,
  getBezierPath,
  getSmoothStepPath,
  MiniMap,
  useReactFlow,
  useConnection,
  useStore,
  useNodesInitialized,
  EdgeLabelRenderer,
} from '@xyflow/react'
import {
  Map,
  Bookmark,
  X,
  ChevronRight,
  ChevronDown,
  MessagesSquare,
  Waypoints,
  Plus,
  Folder,
  FolderOpen,
  Scan,
  Minus,
  MessageSquareText,
  Layers2,
  ArrowRightLeft,
  Ellipsis,
  Combine,
  Focus,
  MousePointer2,
  Check,
  GitBranch,
  SquareMousePointer,
} from 'lucide-react'
import type { ChatNode, TopicEdge } from '../../types/flow'
import { useChatStore } from '../../stores/chatStore'
import { useFlowStore } from '../../stores/flowStore'
import { connect, flow, size } from '../../project'
import { Arrange } from '../../Arrange'
import { ProjectLabels } from './ProjectLabels'
import { colStep, gridWire } from '../../utils/arrangeCanvas'
import { canWire, isTransmitting, resolveContext } from '../../utils/inheritance'
import {
  branch,
  home,
  nodeById,
  closePanel,
  dialog,
  modes,
  names,
  popup,
  openChat,
  inspect,
  reframe,
  say,
  see,
  show,
  toggle,
  toggleProjectDisplay,
  toggleFocus,
  focusCamera,
  view,
} from '../../view'

export function Glyph({ icon }: { icon?: string }) {
  return (
    <span className="glyph" data-type={icon}>
      {icon === 'memory' ? <Bookmark size={16} /> : <MessageSquareText size={16} />}
    </span>
  )
}
function FoldButton({ project }: { project: string }) {
  const folded = mapFolds((s) => s.ids.includes(project))
  const focusId = view((s) => s.focusId)
  if (focusId) return null
  return (
    <button
      type="button"
      className="fold-project nodrag nopan"
      aria-expanded={!folded}
      title={folded ? '只在画布展开' : '只在画布折叠'}
      aria-label={folded ? '展开项目' : '折叠项目'}
      onClick={(event) => {
        event.stopPropagation()
        closePanel()
        setMapFold(project, !folded, true)
      }}
    >
      {codexView || folded ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
    </button>
  )
}
const labelZoom = 0.26
const summary = cardIndex()
// React Flow passes absolute coordinates on every layout change. Only the
// wrapper needs them. The face reads other live values from its stores.
const Card = memo(CardFace, (a, b) => a.id === b.id && a.data === b.data)
function CardFace({ id, data }: NodeProps<ChatNode>) {
  const distant = useStore((s) => codexView && s.transform[2] < labelZoom)
  const msgs = useChatStore((s) => s.conversations[id]?.messages)
  const { inputs, idx, count, noteCount, outgoing } = useFlowStore((s) => summary(s, id))
  const pid = data.projectId!
  const root = id === 'root' || !!data.projectRoot
  const mapFolded = mapFolds((s) => root && s.ids.includes(pid))
  const inFocus = view((s) => root && !!s.focusId)
  const foldHint = mapFolded ? '展开项目' : '折叠项目'
  const memory = data.memory
  const focused = view((s) => s.focusId === id)
  const here = view((s) => s.codexHere === id)
  const unopened = !!data.catalog?.pending && !data.catalog.missing && !data.brief && !msgs?.length
  const projects = dbState((s) => s.projects)
  const index = projects.findIndex((p) => p.id === pid)
  const chosen = view((s) => s.multi.includes(id))
  const many = projects.length > 1
  const title = projects[index]?.name
  const color = ['#5276b6', '#278574', '#b1773b', '#9c6094', '#7274c4', '#b35b5b'][index % 6]
  return (
    <article
      className={
        'card' +
        (root ? ' project' : memory ? ' memory-card' : '') +
        (unopened ? ' unopened' : '') +
        (many ? ' grouped' : '') +
        (focused ? ' focus-centre' : '')
      }
      data-card={id}
      data-codex-current={here || undefined}
      data-memory={!!memory}
      data-project-root={root}
      data-project-collapsed={root && !inFocus ? mapFolded : undefined}
      data-owner={pid}
      style={{ '--group': color } as React.CSSProperties}
    >
      {root ? (
        <>
          <div className="project-top">
            {mapFolded && !inFocus ? <Folder size={16} /> : <FolderOpen size={16} />}
            {mapFolded && !inFocus ? '已折叠' : '项目起点'}
            <span>{noteCount ? count + ' 对话 · ' + noteCount + ' 记忆' : count + ' 段会话'}</span>
            <FoldButton project={pid} />
          </div>
          <Handle
            type="target"
            position={Position.Left}
            id="folded"
            className="proxy-port"
            isConnectable={false}
          />
          <Handle
            type="target"
            position={Position.Left}
            id="left"
            title="从这里拖到上游项目，或点击选择项目"
            aria-label="接入上游项目"
            onClick={(e) => {
              e.stopPropagation()
              dialog('sources', id)
            }}
          >
            <ChevronRight size={11} />
          </Handle>
          <h2 title={data.topic}>
            {inFocus ? (
              data.topic
            ) : (
              <button
                className="project-toggle"
                aria-expanded={!mapFolded}
                title={foldHint + '「' + data.topic + '」'}
              >
                {data.topic}
              </button>
            )}
          </h2>
          <p>{data.brief || (inFocus ? '右键编辑项目说明' : '点击' + foldHint)}</p>
          {many && !inFocus && (
            <button
              type="button"
              className="project-links nodrag nopan"
              title="连接项目 · 选择前后顺序和共享内容"
              aria-label="连接项目"
              onClick={(event) => {
                event.stopPropagation()
                dialog('sources', id)
              }}
            >
              <ArrowRightLeft size={15} />
            </button>
          )}
        </>
      ) : memory ? (
        <>
          <div className="card-title">
            <Bookmark className="memory-mark" size={16} />
            <h3 title={data.topic}>{data.topic}</h3>
            <button
              className="icon nodrag"
              title="编辑记忆"
              onClick={(e) => {
                e.stopPropagation()
                dialog('memory', id)
              }}
            >
              <Ellipsis size={17} />
            </button>
          </div>
          <p className="memory-text">{memory.text}</p>
          <div className="card-foot">
            {many && (
              <em className="owner-label" title={title}>
                {title}
              </em>
            )}
            <span>记忆</span>
            <span>
              <GitBranch size={13} />
              {outgoing} 条连线
            </span>
          </div>
        </>
      ) : (
        <>
          <div className="card-title">
            {!distant && <code>{number(idx)}</code>}
            <h3 title={data.topic}>{data.topic}</h3>
            {!distant &&
              data.external?.conversationId &&
              ['chatgpt', 'codex'].includes(data.external.provider) && (
                <small
                  className="origin-mark"
                  title={
                    data.external.provider === 'codex'
                      ? data.codexSync === 'live'
                        ? '双向同步 Codex 原会话'
                        : 'Codex 本地副本'
                      : '已关联原会话'
                  }
                >
                  {here
                    ? '当前会话'
                    : data.external.provider === 'codex'
                      ? data.codexSync === 'live'
                        ? '⇄ Codex'
                        : 'Codex'
                      : 'ChatGPT'}
                </small>
              )}
            <button
              className="icon nodrag"
              title="编辑会话"
              onClick={(e) => {
                e.stopPropagation()
                dialog('edit', id)
              }}
            >
              <Ellipsis size={17} />
            </button>
          </div>
          {!distant && (
            <>
              <p>
                {data.brief ||
                  msgs
                    ?.at(-1)
                    ?.content.replace(/[\n#*>`]/g, ' ')
                    .trim()
                    .slice(0, 120) ||
                  (data.catalog?.missing
                    ? '未在当前 Codex 列表中找到'
                    : data.catalog?.pending
                      ? overlay
                        ? '双击在 Codex 打开'
                        : '双击查看 Codex 原会话'
                      : data.external?.provider === 'chatgpt' && data.external.conversationId
                        ? 'ChatGPT 会话链接 · 未载入原文'
                        : '双击进入对话，或先查看继承的内容。')}
              </p>
              <div className="card-foot">
                {many && (
                  <em className="owner-label" title={title}>
                    {title}
                  </em>
                )}
                <span>
                  <MessagesSquare size={13} />
                  {data.catalog?.pending
                    ? data.catalog.updatedAt
                      ? new Date(data.catalog.updatedAt * 1000).toLocaleDateString('zh-CN')
                      : '未打开'
                    : (msgs?.length || 0) + ' 条消息'}
                </span>
                <span>
                  <Layers2 size={13} />
                  {data.localOnly ? (
                    '仅本会话'
                  ) : (
                    <>
                      {inputs}
                      <span className="source-count-label">个直接来源</span>
                    </>
                  )}
                </span>
              </div>
            </>
          )}
          <Handle
            type="target"
            position={Position.Left}
            id="left"
            title="接入上游会话"
            aria-label="拖到另一张卡片，将它接到当前会话前面"
          >
            <ChevronRight size={11} />
          </Handle>
        </>
      )}
      {codexView && <span className="locate-ring" aria-hidden="true" />}
      {chosen && (
        <b className="chosen">
          <Check size={14} />
        </b>
      )}
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        title={root ? '点按创建会话，拖动连接项目或会话' : '点按创建分支，拖动连接会话'}
        onClick={(e) => {
          e.stopPropagation()
          branch([id])
        }}
      >
        <Plus size={13} strokeWidth={2.6} />
      </Handle>
    </article>
  )
}
function Wire(props: EdgeProps<TopicEdge>) {
  const style = skin((s) => s.style)
  // Across project rows use the gap between rows, leaving the ordinary
  // left/right ports and their local wires legible even after folding.
  const dy = props.targetY - props.sourceY
  const vertical = !!props.data?.cross && Math.abs(dy) > size.height + 52
  const endpoints = vertical
    ? {
        sourceX: props.sourceX - size.width / 2 - 6,
        sourceY: props.sourceY + (Math.sign(dy) * size.height) / 2,
        targetX: props.targetX + size.width / 2 + 6,
        targetY: props.targetY - (Math.sign(dy) * size.height) / 2,
        sourcePosition: dy > 0 ? Position.Bottom : Position.Top,
        targetPosition: dy > 0 ? Position.Top : Position.Bottom,
      }
    : props
  const themed = appearance((s) => !!activeTheme(s))
  const [path, x, y] = props.data?.wrapped
    ? gridWire(props.sourceX, props.sourceY, props.targetX, props.targetY)
    : style === 'studio' && !themed
      ? getSmoothStepPath({ ...endpoints, borderRadius: 10 })
      : getBezierPath({ ...endpoints, curvature: 0.54 })
  const bundled = Number(props.data?.bundled || 0)
  const mode = props.data?.mode || 'full'
  const muted = !!props.data?.muted
  const active = !!props.data?.lit
  const cross = !!props.data?.cross
  const projects = !!props.data?.projectLink
  const mark = active ? 'hot' : muted ? 'quiet' : cross ? 'cross' : 'regular'
  return (
    <>
      {themed && (
        <path
          d={path}
          className="wire-underlay"
          fill="none"
          strokeWidth={active || cross ? 5.1 : 4.3}
          strokeDasharray={muted ? '5 5' : undefined}
          pointerEvents="none"
          aria-hidden="true"
        />
      )}
      <BaseEdge
        path={path}
        id={props.id}
        data-from={codexView ? props.source : undefined}
        data-to={codexView ? props.target : undefined}
        interactionWidth={22}
        markerEnd={'url(#arrow-' + mark + ')'}
        style={{
          stroke: active ? 'var(--accent)' : cross && !muted ? 'var(--cross)' : 'var(--edge)',
          strokeWidth: active || cross ? 2.3 : 1.5,
          strokeDasharray: muted ? '5 5' : undefined,
        }}
      />
      {codexView && active && !muted && bundled !== -1 && (
        <path
          d={path}
          className="wire-trace"
          pathLength={1}
          fill="none"
          pointerEvents="none"
          aria-hidden="true"
        />
      )}
      {bundled !== -1 && (cross || muted || mode !== 'full') && (
        <EdgeLabelRenderer>
          <button
            className={'edge-caption nodrag nopan' + (cross ? ' shared-wire' : '')}
            data-edge-key={codexView ? props.id : undefined}
            title={
              bundled > 1
                ? '查看跨项目连线'
                : projects
                  ? '项目共享设置'
                  : cross
                    ? '跨项目继承设置'
                    : '上下文继承'
            }
            style={{ transform: `translate(-50%,-50%) translate(${x}px,${y}px)` }}
            onClick={() => (bundled > 1 ? dialog('bridges') : dialog('edge', props.id))}
          >
            {bundled > 1 ? (
              '跨项目 × ' + bundled
            ) : projects ? (
              muted ? (
                '项目共享 · 已暂停'
              ) : props.data?.projectItems?.length ? (
                '项目共享 · ' + props.data.projectItems.length
              ) : (
                '项目说明'
              )
            ) : (
              <>
                {cross && '跨项目'}
                {cross && (muted || mode !== 'full') ? ' · ' : ''}
                {muted && mode !== 'reference'
                  ? '已暂停'
                  : cross && mode === 'full'
                    ? ''
                    : modes[mode]}
              </>
            )}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
const nodeTypes = { chat: Card }
const edgeTypes = { topic: Wire }

// A handle and its card are a single drop target. Never treat a toolbar,
// a floating panel or a point outside the canvas as blank space.
function dropAt(x: number, y: number) {
  const el = document.elementFromPoint(x, y)
  if (el?.classList.contains('react-flow__pane')) return ''
  return el?.closest<HTMLElement>('[data-card]')?.dataset.card ?? null
}
function pointOf(event: MouseEvent | TouchEvent) {
  const p = 'changedTouches' in event ? event.changedTouches[0] : event
  return p && { x: p.clientX, y: p.clientY }
}
function destination(start: string, backward: boolean, over: string) {
  const source = backward ? over : start
  const target = backward ? start : over
  const projects = projectPair(nodeById(source), nodeById(target))
  const { nodes, edges } = flow()
  let issue = ''
  if (source === target) issue = '不能连接到自身'
  else if (isRoot(nodeById(target)) && !projects) issue = '项目起点只能接收其他项目的连线'
  else if (isMemory(nodeById(target))) issue = '记忆块只能作为来源，请从右侧 ＋ 拖向会话'
  else if (edges.some((e) => e.source === source && e.target === target))
    issue = '已有相同方向的连线'
  else if (!canWire({ nodes, edges, conversations: {} }, source, target))
    issue = '连接后会形成循环引用'
  const paused = nodes.find((n) => n.id === target)?.data.localOnly
  return { source, target, issue, paused, projects, cross: home(source) !== home(target) }
}

type StoredCamera = Viewport & { width?: number; height?: number }
const cameras = new globalThis.Map<string, StoredCamera>()
function resizeCamera(v: StoredCamera, box: HTMLElement | null): Viewport {
  if (
    !codexView ||
    !box ||
    !v.width ||
    !v.height ||
    !Number.isFinite(v.width) ||
    !Number.isFinite(v.height)
  )
    return v
  return {
    zoom: v.zoom,
    x: v.x + (box.clientWidth - v.width) / 2,
    y: v.y + (box.clientHeight - v.height) / 2,
  }
}
function getCamera(key: string) {
  const stored = cameras.get(key)
  if (stored) return stored
  try {
    const v = JSON.parse(sessionStorage.getItem(key) || 'null')
    if (v && [v.x, v.y, v.zoom].every(Number.isFinite) && v.zoom >= 0.06 && v.zoom <= 2.4)
      return v as StoredCamera
  } catch {
    /* memory only */
  }
}

// Keep the live percentage in a small leaf. Panning shouldn't re-render the
// graph, and changing an inherited variable on every pinch invalidates the
// styles of every port, even on cards thousands of pixels away.
function ZoomLevel({ box }: { box: React.RefObject<HTMLDivElement | null> }) {
  const zoom = useStore((s) => s.transform[2])
  const rf = useReactFlow()
  const hit = Math.min(80, Math.max(24, 30 / zoom))
  const previous = useRef(0)
  useLayoutEffect(() => {
    const write = () => {
      previous.current = hit
      box.current?.style.setProperty('--hit', hit.toFixed(2) + 'px')
    }
    if (!box.current) {
      const frame = requestAnimationFrame(write)
      return () => cancelAnimationFrame(frame)
    }
    if (Math.abs(previous.current - hit) > hit * 0.16) return write()
    const timer = window.setTimeout(write, 95)
    return () => window.clearTimeout(timer)
  }, [box, hit])
  return (
    <button
      className="percent"
      title="还原到 100%"
      onClick={() => rf.zoomTo(1, { duration: motionTime(140) })}
    >
      {Math.round(zoom * 100)}%
    </button>
  )
}
function MapSurface() {
  const savedNodes = useFlowStore((s) => s.nodes)
  const allEdges = useFlowStore((s) => s.edges)
  const { ids: folds, shifts: mapShifts, animate } = mapFolds()
  const projects = dbState((s) => s.projects)
  const focusId = view((s) => s.focusId)
  const shifts = focusId ? noShifts : mapShifts
  const allNodes = useMemo(() => shiftNodes(savedNodes, shifts), [savedNodes, shifts])
  const direction = view((s) => s.direction)
  const reveal = view((s) => s.reveal)
  const folded = !focusId && projects.every((p) => folds.includes(p.id))
  const { nodes, edges } = useMemo(
    () =>
      focusId
        ? focusedGraph(allNodes, allEdges, focusId, direction)
        : visibleGraph(allNodes, allEdges, folds),
    [allNodes, allEdges, folds, focusId, direction],
  )
  // Limit mounted nodes on large boards, retaining the complete graph
  // for layout, context and navigation to an off-screen conversation.
  const dense = codexView && nodes.length > 90
  const crossCount = edges.filter((e) => e.data?.cross).length
  const edgeFocus = view((s) => s.edgeFocus)
  const originals = useMemo(() => new globalThis.Map(allEdges.map((e) => [e.id, e])), [allEdges])
  const byId = useMemo(() => new globalThis.Map(allNodes.map((n) => [n.id, n])), [allNodes])
  const box = useRef<HTMLDivElement>(null)
  const delta = useFoldMotion(shifts, animate && !focusId, box, nodes, edges, folds.length)
  useCanvasEffects(box, allEdges, !!focusId)
  const insertion = useInsertion(box, allEdges, shifts)
  const moving = insertion.preview
  const spliceEdge = moving?.edge
  const spliceInvalid = !!moving?.issue
  const justInserted = insertion.chain
  const selected = view((s) => s.selected)
  const center = view((s) => s.center)
  const projectPeek = view((s) => s.projectPeek)
  const opened = nodes.some((n) => n.id === selected) ? selected : ''
  const project = dbState((s) => s.id)
  const cameraKey = 'xutu.camera.all.v2'
  const dirtyCamera = useRef(false)
  useEffect(() => {
    window.addEventListener('pagehide', saveCamera)
    return () => {
      window.removeEventListener('pagehide', saveCamera)
      saveCamera()
    }
  }, [])
  function saveCamera() {
    if (!dirtyCamera.current) return
    dirtyCamera.current = false
    try {
      sessionStorage.setItem(cameraKey, JSON.stringify(cameras.get(cameraKey)))
    } catch {
      /* memory only */
    }
  }
  const [initial] = useState(() => (focusId ? focusCamera.current : getCamera(cameraKey)))
  const [splitGroup, markSplit] = useState(() => see().splitFocus)
  const initialized = useRef(false)
  const measure = useRef(false)
  const style = skin((s) => s.style)
  const [hover, hoverNode] = useState('')
  const theme = appearance(activeTheme)
  const multi = view((s) => s.multi)
  const choosing = view((s) => s.choosing)
  const drag = useConnection((s) =>
    s.inProgress ? { from: s.fromNode.id, backward: s.fromHandle.type === 'target' } : null,
  )
  // Subscribe only to target changes, not every pixel of pointer movement.
  const over = useStore((s) => {
    if (!s.connection.inProgress || !s.domNode) return null
    const { left, top } = s.domNode.getBoundingClientRect()
    const { x, y } = s.connection.pointer
    return dropAt(left + x, top + y)
  })
  const origin = useRef<{ x: number; y: number } | null>(null)
  const drop = drag && over ? destination(drag.from, drag.backward, over) : null
  const active =
    drag || moving || folded
      ? ''
      : opened || (choosing || !nodes.some((n) => n.id === hover) ? '' : hover)
  const recentGroup = justInserted ?? splitGroup
  const highlighting = !active && !moving && !choosing && !drag && recentGroup.length > 0
  const splitIds = useMemo(() => new Set(recentGroup), [recentGroup])
  const snapped = drop && drop.source !== drop.target ? nodes.find((n) => n.id === over) : null
  const fit = view((s) => s.fit)
  const priorFit = useRef(fit)
  const [mini, setMini] = useState(false)
  const detail = useStore((s) => (s.transform[2] < labelZoom ? 0 : s.transform[2] < 0.78 ? 1 : 2))
  const rf = useReactFlow<ChatNode, TopicEdge>()
  const ready = useNodesInitialized()
  // Codex can resize while showing the canvas, or while the user is
  // reading a conversation. Keep the point under the centre stationary.
  const area = useRef({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const b = box.current
    if (!codexView || !b) return
    area.current = { width: b.clientWidth, height: b.clientHeight }
    const observer = new ResizeObserver(() => {
      if (!b.clientWidth || !b.clientHeight) return
      const old = area.current
      if (old.width === b.clientWidth && old.height === b.clientHeight) return
      area.current = { width: b.clientWidth, height: b.clientHeight }
      if (!measure.current || see().active || see().center) return
      const camera = resizeCamera({ ...rf.getViewport(), ...old }, b)
      rf.setViewport(camera)
      remember(camera)
    })
    observer.observe(b)
    return () => observer.disconnect()
  }, [rf, focusId, direction])
  const context = useMemo(
    () => resolveContext({ nodes: allNodes, edges: allEdges, conversations: {} }, active),
    [active, allNodes, allEdges],
  )
  const hl = new Set(context.sources.map((n) => n.id))
  const illum = new Set(context.edgeIds)
  const lit = new Set(hl)
  const activeMemory = isMemory(byId.get(active))
  if (activeMemory) for (const e of edges) if (e.source === active) illum.add(e.id)
  for (const e of edges)
    if (illum.has(e.id)) {
      lit.add(e.source)
      lit.add(e.target)
    }
  const display = useMemo(
    () =>
      shiftNodes(nodes, delta).map((n) => ({
        ...n,
        draggable: focusId && isRoot(n) ? false : n.draggable,
        className:
          moving && (spliceEdge || spliceInvalid)
            ? n.id === moving.id
              ? 'on-wire' + (spliceInvalid ? ' rejected' : '')
              : n.id === spliceEdge?.target || n.id === spliceEdge?.source
                ? 'wire-end' + (spliceInvalid ? ' rejected' : '')
                : 'dimmed'
            : drag
              ? n.id === drag.from
                ? 'link-from'
                : n.id === over
                  ? drop?.issue
                    ? 'link-invalid'
                    : 'link-ready'
                  : ''
              : highlighting
                ? splitIds.has(n.id)
                  ? 'current'
                  : 'dimmed'
                : active
                  ? n.id === active
                    ? 'current'
                    : lit.has(n.id)
                      ? 'parent-lit'
                      : 'dimmed'
                  : multi.includes(n.id)
                    ? 'current'
                    : '',
      })),
    [
      nodes,
      delta,
      active,
      edges,
      context,
      multi,
      drag,
      over,
      drop?.issue,
      highlighting,
      splitIds,
      moving,
      spliceEdge,
      spliceInvalid,
    ],
  )
  const arcs = useMemo(
    () =>
      edges.map((e) => ({
        ...e,
        data: {
          label: '',
          ...e.data,
          wrapped:
            !e.data?.cross &&
            isRoot(byId.get(e.source)) &&
            byId.get(e.target)!.position.x - byId.get(e.source)!.position.x >= 2 * colStep &&
            (byId.get(e.target)!.position.x - byId.get(e.source)!.position.x) % colStep === 0,
          lit:
            illum.has(e.id) || (highlighting && splitIds.has(e.source) && splitIds.has(e.target)),
          projectLink: projectPair(
            byId.get(originals.get(e.id)!.source),
            byId.get(originals.get(e.id)!.target),
          ),
          muted: !isTransmitting(
            originals.get(e.id)!,
            byId.get(originals.get(e.id)!.target),
            byId.get(originals.get(e.id)!.source),
          ),
        },
        className:
          (e.data?.proxy ? 'proxy-wire ' : '') +
          (spliceEdge
            ? e.id === spliceEdge.id
              ? 'insert-target' + (spliceInvalid ? ' rejected' : '')
              : 'wire-off'
            : active
              ? illum.has(e.id)
                ? 'wire-on'
                : 'wire-off'
              : ''),
      })),
    [edges, originals, byId, active, context, highlighting, splitIds, spliceEdge, spliceInvalid],
  )
  function frame(duration = 230, focus?: string[]) {
    const b = box.current
    if (!b || !b.clientWidth || !b.clientHeight) return
    const ids = focus && new Set(focus)
    const all = ids ? nodes.filter((n) => ids.has(n.id)) : nodes
    if (!all.length) return
    const left = Math.min(...all.map((n) => n.position.x)),
      right = Math.max(...all.map((n) => n.position.x)) + size.width
    const top = Math.min(...all.map((n) => n.position.y)),
      bottom = Math.max(...all.map((n) => n.position.y)) + size.height
    const z = Math.max(
      0.075,
      Math.min(
        ids ? 1.15 : 1.19,
        (b.clientWidth - 86) / (right - left),
        (b.clientHeight - 165) / (bottom - top),
      ),
    )
    const camera = {
      x: (b.clientWidth - z * (right + left)) / 2,
      y: (b.clientHeight - z * (top + bottom)) / 2 - 4,
      zoom: z,
    }
    if (codexView) area.current = { width: b.clientWidth, height: b.clientHeight }
    rf.setViewport(camera, { duration: motionTime(duration) })
    if (ids) remember(camera)
    return true
  }
  useEffect(() => {
    if (!ready) return
    if (center) {
      const target = nodes.find((n) => n.id === center)
      const b = box.current
      if (target && b && b.clientWidth > 0 && b.clientHeight > 0) {
        initialized.current = measure.current = true
        priorFit.current = fit
        hoverNode('')
        markSplit([])
        const z = Math.min(1.1, Math.max(0.9, rf.getZoom()), (b.clientWidth - 42) / size.width)
        const camera = {
          zoom: z,
          x: b.clientWidth / 2 - (target.position.x + size.width / 2) * z,
          y: b.clientHeight / 2 - (target.position.y + size.height / 2) * z,
        }
        // A new native visit can arrive between WebKit layout and the
        // ResizeObserver notification. This camera already uses the new
        // dimensions. Don't compensate it for the same resize twice.
        if (codexView) area.current = { width: b.clientWidth, height: b.clientHeight }
        rf.setViewport(camera)
        remember(camera)
        pulseCard(center)
        show({ center: '' })
        return
      }
      if (!byId.has(center)) show({ center: '' })
    }
    if (reveal) {
      const target = nodes.find((n) => n.id === reveal)
      const b = box.current
      if (target && b) {
        initialized.current = measure.current = true
        priorFit.current = fit
        hoverNode('')
        markSplit([reveal])
        const v = rf.getViewport()
        const x = target.position.x * v.zoom + v.x,
          y = target.position.y * v.zoom + v.y
        const inFrame =
          x > 24 &&
          x + size.width * v.zoom < b.clientWidth - 24 &&
          y > 65 &&
          y + size.height * v.zoom < b.clientHeight - 75
        if (!inFrame || v.zoom < 0.44) {
          const source =
            target.data.memory?.sourceId ??
            (target.data.catalog
              ? nodes.find(
                  (n) =>
                    isRoot(n) &&
                    owner(n) === owner(target) &&
                    Math.abs(n.position.y - target.position.y) < 720,
                )?.id
              : undefined)
          frame(0, source ? [source, reveal] : [reveal])
        }
        show({ reveal: '' })
        return
      }
    }
    if (edgeFocus) {
      const e = originals.get(edgeFocus)
      show({ edgeFocus: '' })
      if (e) {
        hoverNode('')
        markSplit([e.source, e.target])
        frame(240, [e.source, e.target])
        return
      }
    }
    // A directory click should not interrupt a readable view. Move only
    // when the selected group is offscreen, obscured or too small to see.
    if (projectPeek) {
      show({ projectPeek: '' })
      const b = box.current
      const group = nodes.filter((n) => owner(n) === projectPeek)
      const root = group.find(isRoot)
      if (b && root) {
        const v = rf.getViewport()
        const visible = (n: ChatNode) => {
          const x = n.position.x * v.zoom + v.x
          const y = n.position.y * v.zoom + v.y
          return (
            x >= 5 &&
            x + size.width * v.zoom <= b.clientWidth - 5 &&
            y >= 12 &&
            y + size.height * v.zoom <= b.clientHeight - 8
          )
        }
        if (
          v.zoom < 0.36 ||
          !visible(root) ||
          (group.length > 1 && !group.some((n) => !isRoot(n) && visible(n)))
        ) {
          const nearby = projectPreview(group)
          if (nearby.length === 1) {
            rf.setCenter(root.position.x + size.width / 2, root.position.y + size.height / 2, {
              duration: motionTime(180),
              zoom: Math.min(1.15, Math.max(0.68, v.zoom), (b.clientWidth - 56) / size.width),
            })
          } else frame(180, nearby)
        }
      }
      return
    }
    const focusProject = see().projectFocus
    if (focusProject) {
      initialized.current = true
      measure.current = true
      priorFit.current = fit
      show({ projectFocus: '' })
      const group = nodes.filter((n) => owner(n) === focusProject)
      frame(
        240,
        group.some((n) => isRoot(n) && n.data.catalog)
          ? projectPreview(group)
          : group.map((n) => n.id),
      )
      return
    }
    if (!initialized.current) {
      initialized.current = true
      measure.current = true
      const focus = see().splitFocus
      if (focus.length) {
        show({ splitFocus: [] })
        if (frame(0, focus)) return
      }
      if (initial) {
        const b = box.current
        if (codexView && b) area.current = { width: b.clientWidth, height: b.clientHeight }
        rf.setViewport(resizeCamera(initial, b))
      } else if (
        !focusId &&
        nodes.length > 15 &&
        nodes.some((n) => n.data.catalog && owner(n) === project)
      ) {
        frame(0, projectPreview(nodes.filter((n) => owner(n) === project)))
      } else frame(0)
      return
    }
    if (priorFit.current !== fit) {
      priorFit.current = fit
      frame()
    }
  }, [ready, fit, edgeFocus, reveal, center, projectPeek, nodes.length])
  // A user-dragged distant node must not force the actual project down
  // to a collection of unreadably small dots when it is disclosed.
  function projectPreview(group: ChatNode[]) {
    const root = group.find(isRoot)
    if (!root) return group.map((n) => n.id)
    const b = box.current
    const limitX = Math.min(1300, Math.max(370, ((b?.clientWidth || 800) - 86) / 0.52 - size.width))
    const limitY = Math.min(
      740,
      Math.max(210, ((b?.clientHeight || 550) - 165) / 0.52 - size.height),
    )
    const distance = (n: ChatNode) =>
      Math.hypot(n.position.x - root.position.x, n.position.y - root.position.y)
    const nearby = group
      .filter(
        (n) =>
          n !== root &&
          Math.abs(n.position.x - root.position.x) <= limitX &&
          Math.abs(n.position.y - root.position.y) <= limitY,
      )
      .sort((a, b) => distance(a) - distance(b))
    return [root.id, ...nearby.slice(0, 4).map((n) => n.id)]
  }
  function remember(v: Viewport, settled = true) {
    if (
      !measure.current ||
      see().active ||
      see().focusId !== focusId ||
      (focusId && see().direction !== direction)
    )
      return
    if (focusId) {
      focusCamera.current = v
      return
    }
    const saved = codexView ? { ...v, ...area.current } : v
    cameras.set(cameraKey, saved)
    // In-memory coordinates are live even when a conversation opens mid-pan.
    // Write to synchronous session storage only after the gesture settles.
    dirtyCamera.current = true
    if (settled) saveCamera()
  }
  function locate() {
    const n = nodes.find((n) => n.id === active)
    if (n)
      rf.setCenter(n.position.x + 130, n.position.y + 74, {
        zoom: Math.max(rf.getZoom(), 0.85),
        duration: motionTime(200),
      })
  }
  // Commit exactly once, on release. React Flow's handle-only onConnect
  // would miss a drop on the card and can snap to the wrong handle at low zoom.
  const end: OnConnectEnd = (ev, s) => {
    const start = origin.current
    const point = pointOf(ev)
    if (!start || !point || !s.fromNode || !s.fromHandle || !box.current) return
    const to = dropAt(point.x, point.y)
    const backward = s.fromHandle.type === 'target'
    if (to) {
      if (s.fromNode.id === to) return
      const { source, target, issue, paused, cross, projects } = destination(
        s.fromNode.id,
        backward,
        to,
      )
      if (issue) say(issue)
      else if (projects) dialog('projectLink', source, target)
      else if (connect(source, target))
        say(
          paused
            ? '已连接，目标会话仍暂停继承'
            : cross
              ? '已跨项目连接 · 单击接收方查看上下文'
              : '已连接 · 点击连线可设置继承方式',
        )
    } else if (to === '' && !backward && Math.hypot(point.x - start.x, point.y - start.y) >= 18) {
      const xy = unproject(rf.screenToFlowPosition(point), home(s.fromNode.id), shifts)
      branch([s.fromNode.id], { x: xy.x, y: xy.y - size.height / 2 })
    }
  }
  return (
    <div
      className={
        'mapBox' +
        (detail < 2 ? ' overview' : '') +
        (codexView && !detail ? ' distant' : '') +
        (dense ? ' dense' : '') +
        (drag ? ' linking' : '') +
        (moving ? ' splicing' : '') +
        (folded ? ' folded' : '')
      }
      ref={box}
      onPointerDownCapture={() => {
        origin.current = null
        if (splitGroup.length) markSplit([])
      }}
      onClickCapture={(event) => {
        if (origin.current && event.detail) {
          event.stopPropagation()
          event.preventDefault()
        }
      }}
    >
      {theme && <Backdrop theme={theme} />}
      <svg style={{ position: 'absolute', width: 0, height: 0 }} aria-hidden="true">
        <defs>
          {['regular', 'hot', 'quiet', 'cross'].map((id, i) => (
            <marker
              key={id}
              id={'arrow-' + id}
              markerUnits="userSpaceOnUse"
              markerWidth="10"
              markerHeight="12"
              refX="9"
              refY="6"
              orient="auto"
            >
              <path
                d="M2 2 L8 6 L2 10"
                fill="none"
                stroke={['var(--edge)', 'var(--accent)', 'var(--edge)', 'var(--cross)'][i]}
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </marker>
          ))}
        </defs>
      </svg>
      <ReactFlow
        {...insertion.events}
        onNodeDragStart={(event, node, group) => {
          hoverNode('')
          insertion.events.onNodeDragStart?.(event, node, group)
        }}
        nodes={display}
        onlyRenderVisibleElements={dense}
        edges={arcs}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(changes) => {
          const updates = changes
            .filter((c) => c.type === 'dimensions' || c.type === 'position')
            .map((c) =>
              c.type === 'position' && c.position
                ? { ...c, position: unproject(c.position, owner(byId.get(c.id)), shifts) }
                : c,
            )
          for (const c of updates.slice()) {
            if (c.type !== 'position' || !c.position) continue
            const n = nodeById(c.id)
            if (!n || !isRoot(n)) continue
            const dx = c.position.x - n.position.x,
              dy = c.position.y - n.position.y
            for (const child of flow().nodes) {
              if (owner(child) !== owner(n) || child.id === n.id) continue
              updates.push({
                type: 'position',
                id: child.id,
                dragging: c.dragging,
                position: { x: child.position.x + dx, y: child.position.y + dy },
              })
            }
          }
          if (updates.length) flow().onNodesChange(updates)
        }}
        onNodeMouseEnter={(_, n) => {
          if (!drag && !moving && !choosing && !isRoot(n)) hoverNode(n.id)
        }}
        onNodeMouseLeave={() => hoverNode('')}
        onNodeClick={(ev, n) => {
          if (ev.shiftKey || choosing) return toggle(n.id)
          if (isRoot(n)) {
            if (!focusId && ev.detail < 2 && !(ev.target as Element).closest('.react-flow__handle'))
              toggleProjectDisplay(owner(n), 'map')
            return
          }
          inspect(n.id, ev.clientX, ev.clientY)
        }}
        onNodeDoubleClick={(ev, n) => {
          if (
            isRoot(n) ||
            choosing ||
            ev.shiftKey ||
            (ev.target as Element).closest('button,.react-flow__handle')
          )
            return
          if (!jumpToCodex(n.id)) openChat(n.id)
        }}
        onPaneContextMenu={(ev) => {
          ev.preventDefault()
          const x = ev.clientX,
            y = ev.clientY
          const screenPoint = rf.screenToFlowPosition({ x, y })
          popup({
            x,
            y,
            project,
            point: unproject(screenPoint, project, shifts),
            canvasPoint: screenPoint,
          })
        }}
        onNodeContextMenu={(ev, n) => {
          ev.preventDefault()
          popup({ x: ev.clientX, y: ev.clientY, project: owner(n), node: n.id })
        }}
        onEdgeContextMenu={(ev, e) => {
          ev.preventDefault()
          popup({
            x: ev.clientX,
            y: ev.clientY,
            project: home(originals.get(e.id)!.target),
            edge: e.id,
          })
        }}
        onEdgeClick={(_, e) => (e.data?.bundled ? dialog('bridges') : dialog('edge', e.id))}
        onConnectStart={(event) => {
          origin.current = pointOf(event)
          hoverNode('')
        }}
        onConnectEnd={end}
        connectOnClick={false}
        connectionDragThreshold={5}
        connectionRadius={0}
        connectionLineComponent={
          snapped && drag
            ? ({ fromX, fromY, connectionLineStyle }) => {
                // As soon as the pointer reaches a card, preview the actual input port
                // rather than painting the wire over the card's message text.
                const x = snapped.position.x + (drag.backward ? size.width + 6 : -6)
                const y = snapped.position.y + size.height / 2
                const [path] = getBezierPath({
                  sourcePosition: Position.Right,
                  targetPosition: Position.Left,
                  sourceX: drag.backward ? x : fromX,
                  sourceY: drag.backward ? y : fromY,
                  targetX: drag.backward ? fromX : x,
                  targetY: drag.backward ? fromY : y,
                })
                return (
                  <path
                    d={path}
                    style={connectionLineStyle}
                    fill="none"
                    markerEnd={drop?.issue ? undefined : 'url(#arrow-hot)'}
                  />
                )
              }
            : undefined
        }
        connectionLineStyle={{
          stroke: drop?.issue ? 'var(--blocked)' : 'var(--accent)',
          strokeWidth: 2.5,
        }}
        onPaneClick={closePanel}
        onDoubleClick={(ev) => {
          if ((ev.target as Element).classList.contains('react-flow__pane')) {
            const xy = unproject(
              rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }),
              project,
              shifts,
            )
            branch([activeRoot()], { x: xy.x - 130, y: xy.y - 74 })
          }
        }}
        defaultViewport={initial}
        onMove={(_, v) => remember(v, false)}
        onMoveEnd={(_, v) => remember(v)}
        minZoom={0.06}
        maxZoom={2.4}
        nodeDragThreshold={4}
        zoomOnDoubleClick={false}
        panOnScroll
        zoomOnScroll={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
      >
        {!theme && (
          <Background
            variant={BackgroundVariant.Dots}
            color={style === 'graph' ? '#393b41' : '#cdd0d4'}
            gap={20}
            size={1.05}
          />
        )}
        {mini && (
          <MiniMap<ChatNode>
            nodeColor={(n) => (isRoot(n) ? '#74767c' : n.id === active ? '#4374ec' : '#b1b4b8')}
            maskColor="rgba(228,235,230,.54)"
            zoomable
            pannable
          />
        )}
      </ReactFlow>
      {!detail && projects.length > 1 && !focusId && !drag && !moving && !choosing && (
        <ProjectLabels nodes={shiftNodes(allNodes, delta)} folds={folds} current={project} />
      )}
      {focusId && !drag && !moving && (
        <div className="focus-strip" role="group" aria-label="局部聚焦">
          <button className="focus-name" title={'聚焦 · ' + names(focusId)} onClick={() => frame()}>
            <Focus size={16} />
            <span>{names(focusId)}</span>
            <small>{nodes.length} 块</small>
          </button>
          <div className="focus-options">
            {(['both', 'up', 'down'] as const).map((key, i) => (
              <button
                key={key}
                aria-pressed={direction === key}
                onClick={() => {
                  closePanel()
                  focusCamera.current = undefined
                  show({ direction: key })
                }}
              >
                {['上下游', '仅上游', '仅下游'][i]}
              </button>
            ))}
          </div>
          <button
            className="exit-focus"
            aria-label="退出聚焦"
            title="退出聚焦 (Esc)"
            onClick={() => toggleFocus(focusId)}
          >
            <X size={15} />
            <span>退出聚焦</span>
          </button>
        </div>
      )}
      {!focusId && (projects.length > 1 || codexView) && !drag && !moving && !choosing && (
        <div className="map-projects">
          {projects.length > 1 && (
            <>
              <button
                title="查看全部项目"
                onClick={() => {
                  closePanel()
                  frame()
                }}
              >
                <FolderOpen size={15} />
                {projects.length} 个
                {allNodes.some((n) => isRoot(n) && n.data.external?.projectId === 'codex-recent')
                  ? '分组'
                  : '项目'}
              </button>
              {crossCount > 0 && (
                <>
                  <i />
                  <button
                    className="open-bridges"
                    title="查看跨项目连线"
                    onClick={() => dialog('bridges')}
                  >
                    {crossCount} 条跨项目连线
                  </button>
                </>
              )}
              <i />
              <button
                onClick={() => {
                  closePanel()
                  const collapse = projects.every((p) => !folds.includes(p.id))
                  const ids = projects.map((p) => p.id)
                  setMapFolds(ids, collapse, codexView)
                  setTreeFolds(ids, collapse)
                  reframe()
                }}
              >
                {projects.some((p) => folds.includes(p.id)) ? '全部展开' : '全部收起'}
              </button>
            </>
          )}
          {codexView && <CodexViews />}
        </div>
      )}
      <div className="tools glass">
        <button title="缩小" onClick={() => rf.zoomOut({ duration: motionTime(140) })}>
          <Minus />
        </button>
        <ZoomLevel box={box} />
        <button title="放大" onClick={() => rf.zoomIn({ duration: motionTime(140) })}>
          <Plus />
        </button>
        <i />
        <button title="适应画布" onClick={() => frame()}>
          <Scan />
        </button>
        <button title="小地图" className={mini ? 'on' : ''} onClick={() => setMini(!mini)}>
          <Map />
        </button>
        {!focusId && !choosing && (
          <>
            <i />
            <Arrange frame={frame} />
          </>
        )}
      </div>
      {!choosing && !folded && (
        <div className="canvas-actions glass">
          <button
            title="多选合并"
            onClick={() => {
              closePanel()
              show({ choosing: true })
            }}
          >
            <SquareMousePointer />
            多选合并
          </button>
        </div>
      )}
      {choosing && (
        <div className="selection glass">
          <span>
            <Combine size={16} />
            已选 {multi.length} 个
          </span>
          <button onClick={closePanel}>取消</button>
          <button className="primary" disabled={multi.length < 1} onClick={() => branch(multi)}>
            <GitBranch size={16} />
            {multi.length > 1 ? '合并到新会话' : '创建分支'}
          </button>
        </div>
      )}
      {drag && (
        <div className={'link-hint' + (drop?.issue ? ' warning' : '')} role="status">
          {drop ? (
            <>
              <span>{names(drop.source)}</span> → <span>{names(drop.target)}</span>
              <b>
                {drop.issue ||
                  (drop.projects
                    ? '松开选择共享内容'
                    : drop.paused
                      ? '松开连接，暂不继承'
                      : drop.cross
                        ? '松开连接 · 跨项目继承'
                        : '松开连接')}
              </b>
            </>
          ) : isRoot(nodeById(drag.from)) ? (
            drag.backward ? (
              '拖到前一个项目，选择要继承的内容'
            ) : (
              '拖到下一个项目设置共享，或拖到会话传递项目说明'
            )
          ) : drag.backward ? (
            '拖到来源卡片，将它接到当前会话前面'
          ) : (
            '拖到目标卡片传递上下文，拖到空白处创建分支'
          )}
        </div>
      )}
      {insertion.feedback}
      {!drag && !active && !moving && !choosing && (
        <div className="hint">
          <MousePointer2 size={14} />
          {focusId
            ? '聚焦只改变显示范围 · Esc 退出'
            : folded
              ? '点击项目展开会话'
              : overlay
                ? '单击看来源 · 双击打开原会话 · 拖动两端连线 · 右键新建'
                : '双击对话 · 拖动两端连线 · 拖块到线上插入 · 右键新建'}
        </div>
      )}
      {active && (
        <div className="source-key">
          <Waypoints size={15} />
          {activeMemory
            ? allEdges.filter((e) => e.source === active).length + ' 个直连会话'
            : hl.size + ' 个上游节点'}
          <button className="icon" title="回到当前会话" onClick={locate}>
            <Focus size={15} />
          </button>
        </div>
      )}
      {opened && !folded && <Inspect key={opened} id={opened} />}
    </div>
  )
}
export default function Canvas() {
  const focusId = view((s) => s.focusId)
  const direction = view((s) => s.direction)
  return (
    <ReactFlowProvider key={focusId ? 'focus:' + direction + ':' + focusId : 'all'}>
      <MapSurface />
    </ReactFlowProvider>
  )
}
