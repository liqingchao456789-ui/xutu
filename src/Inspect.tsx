import { useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  ChevronRight,
  Focus,
  GitBranch,
  Pencil,
  Plus,
  X,
  ArrowRightLeft,
  FileSearch,
  Folder,
  Unlink,
} from 'lucide-react'
import { useChatStore } from './stores/chatStore'
import { useFlowStore } from './stores/flowStore'
import { resolveContext, isTransmitting } from './utils/inheritance'
import { isMemory, isRoot, owner } from './utils/projectGraph'
import { spliceSession, reverseWire } from './utils/wiring'
import {
  dialog,
  closePanel,
  view,
  modes,
  names,
  openChat,
  openSource,
  say,
  show,
  toggleFocus,
} from './view'
import { readBoard, connect, flow } from './project'
import type { ChatNode, TopicEdge } from './types/flow'
import './scope.css'

function sourceOnly(node: ChatNode | undefined) {
  return isRoot(node) || isMemory(node)
}

function edgeStatus(edge: TopicEdge, receiver: ChatNode | undefined) {
  return !isTransmitting(edge, receiver) && edge.data?.mode !== 'reference'
    ? '已暂停'
    : modes[edge.data?.mode ?? 'full']
}

function useScope(nodes: ChatNode[], id: string) {
  return useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const own = owner(byId.get(id))
    const roots = nodes.filter(isRoot)
    const counts = new Map<string, number>()
    for (const n of roots) counts.set(n.data.topic, (counts.get(n.data.topic) ?? 0) + 1)
    const projects = new Map(
      roots.map((n, i) => [
        owner(n),
        counts.get(n.data.topic)! > 1 ? i + 1 + ' · ' + n.data.topic : n.data.topic,
      ]),
    )
    const project = (key: string) => projects.get(owner(byId.get(key))) || '未命名项目'
    const external = (key: string) => owner(byId.get(key)) !== own
    const title = (key: string) =>
      isRoot(byId.get(key)) && external(key) ? '项目起点' : names(key)
    const label = (key: string, qualify = external(key)) =>
      qualify
        ? project(key) + ' / ' + (isRoot(byId.get(key)) ? '项目起点' : names(key))
        : names(key)
    function heading(key: string) {
      const memory = isMemory(byId.get(key))
      return (
        <span className="scope-title" title={label(key)}>
          <b>{title(key)}</b>
          {(memory || external(key)) && (
            <small>
              {memory && (
                <>
                  <Bookmark size={12} />
                  记忆
                </>
              )}
              {external(key) && (
                <>
                  <Folder size={12} />
                  <em>{project(key)}</em>
                </>
              )}
            </small>
          )}
        </span>
      )
    }
    return { byId, multiple: projects.size > 1, project, external, heading, label }
  }, [nodes, id])
}

export function Switch({
  checked,
  toggle,
  label,
  disabled = false,
}: {
  checked: boolean
  toggle: () => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      className="slider"
      role="switch"
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-checked={checked}
      onClick={toggle}
    >
      <i />
    </button>
  )
}
function toggleWire(edge: TopicEdge) {
  flow().setEdges(
    flow().edges.map((e) =>
      e.id === edge.id
        ? { ...e, data: { label: '', ...e.data, enabled: e.data?.enabled === false } }
        : e,
    ),
  )
}
export function Pause({ id }: { id: string }) {
  const local = useFlowStore((s) => s.nodes.find((n) => n.id === id)?.data.localOnly)
  return (
    <div className="isolate">
      <label>自动继承</label>
      <Switch
        checked={!local}
        label="自动继承"
        toggle={() => flow().updateNodeData(id, { localOnly: !local })}
      />
    </div>
  )
}
export function SourceList({ id }: { id: string }) {
  const { edges, nodes } = useFlowStore()
  const conversations = useChatStore((s) => s.conversations)
  const scope = useScope(nodes, id)
  const n = scope.byId.get(id)
  if (!n || sourceOnly(n)) return null
  const { sources, edgeIds } = resolveContext({ nodes, edges, conversations }, id)
  const participating = new Set(edgeIds)
  const viaOther = new Set(
    edges.filter((e) => e.target !== id && participating.has(e.id)).map((e) => e.source),
  )
  const inactiveDirect = new Set(
    edges.filter((e) => e.target === id && !participating.has(e.id)).map((e) => e.source),
  )
  const live = sources.filter((s) => s.content.trim())
  const inbound = edges.filter((e) => e.target === id)
  const direct = new Map(inbound.filter((e) => isTransmitting(e, n)).map((e) => [e.source, e]))
  const off = inbound.filter((e) => !isTransmitting(e, n))
  const paused = n.data.localOnly
  return (
    <>
      <Pause id={id} />
      {paused ? (
        <p className="smallnote">只使用本段历史。恢复后沿用原来的连线和选择。</p>
      ) : (
        <div className="summaryline">
          <span>本次继承 · {live.length} 个来源</span>
          <span>{live.reduce((a, s) => a + s.content.length, 0).toLocaleString()} 字符</span>
        </div>
      )}
      {!paused && !sources.length && (
        <p className="smallnote">没有上游内容。选择「接到前面」来添加会话或记忆。</p>
      )}
      <div className="sources-list">
        {sources.map((s) => {
          const edge = direct.get(s.id)
          const info =
            isRoot(scope.byId.get(s.id)) && s.mode === 'full'
              ? '项目说明'
              : (s.modes ?? [s.mode]).map((k) => modes[k]).join('、')
          return (
            <div key={s.id} className="source-item">
              <details>
                <summary>
                  <ChevronRight size={14} />
                  {scope.heading(s.id)}
                </summary>
                <pre>{s.content || '该来源暂时没有可传递的内容。'}</pre>
                {isMemory(scope.byId.get(s.id)) && (
                  <button className="memory-open" onClick={() => openChat(s.id)}>
                    <Pencil size={12} />
                    编辑记忆
                  </button>
                )}
              </details>
              {edge && (
                <Switch
                  checked
                  toggle={() => toggleWire(edge)}
                  label={'继承「' + scope.label(s.id) + '」'}
                />
              )}
              <div className="source-sub">
                {edge ? (
                  <button title="更改继承方式" onClick={() => dialog('edge', edge.id)}>
                    {viaOther.has(s.id) ? modes[edge.data?.mode ?? 'full'] : info}
                    <ChevronRight size={12} />
                  </button>
                ) : (
                  <span>间接 · {info}</span>
                )}
                <span>
                  {s.content.length ? s.content.length.toLocaleString() + ' 字符' : '未发送'}
                </span>
              </div>
              {viaOther.has(s.id) && edge && (
                <p className="path-note">也有间接连线。合并后按{info}读取。</p>
              )}
              {viaOther.has(s.id) && inactiveDirect.has(s.id) && (
                <p className="path-note">直接连线已停用，仍通过其他会话传入。</p>
              )}
            </div>
          )
        })}
        {off.length > 0 && <div className="paused-title">未启用的连线</div>}
        {off.map((e) => (
          <div className="off-line" key={e.id}>
            <button onClick={() => dialog('edge', e.id)}>
              {scope.heading(e.source)}
              <small>{e.data?.mode === 'reference' ? '仅关联' : '已暂停'}</small>
            </button>
            {e.data?.mode !== 'reference' && (
              <Switch
                label={'继承「' + scope.label(e.source) + '」'}
                checked={false}
                disabled={paused}
                toggle={() => toggleWire(e)}
              />
            )}
          </div>
        ))}
      </div>
    </>
  )
}
export function RelationButtons({ id }: { id: string }) {
  const outgoingOnly = useFlowStore((s) => sourceOnly(s.nodes.find((n) => n.id === id)))
  return (
    <div className="relations">
      {!outgoingOnly && (
        <button onClick={() => dialog('sources', id)}>
          <Plus size={14} />
          接到前面
        </button>
      )}
      <button onClick={() => dialog('after', id)}>
        <Plus size={14} />
        接到后面
      </button>
    </div>
  )
}

function MemoryDetails({ node }: { node: ChatNode }) {
  const { nodes, edges } = useFlowStore()
  const scope = useScope(nodes, node.id)
  const memory = node.data.memory!
  const source = memory.sourceId && scope.byId.get(memory.sourceId)
  const origin = source
    ? scope.label(source.id)
    : [memory.sourceProject, memory.sourceTitle].filter(Boolean).join(' / ')
  const outgoing = edges.filter((e) => e.source === node.id)
  return (
    <div className="memory-details">
      <div className="memory-label">
        <Bookmark size={14} />
        独立记忆
      </div>
      <div className="memory-copy">{memory.text}</div>
      {origin && (
        <div className="memory-origin" title={origin}>
          来自「{origin}」
        </div>
      )}
      <p className="smallnote">只传递记忆的标题和正文，不会附带原会话。</p>
      <RelationButtons id={node.id} />
      <div className="summaryline">下游会话 · {outgoing.length}</div>
      {outgoing.map((e) => (
        <button className="memory-target" key={e.id} onClick={() => dialog('edge', e.id)}>
          {scope.heading(e.target)}
          <small>{edgeStatus(e, scope.byId.get(e.target))}</small>
          <ChevronRight size={13} />
        </button>
      ))}
      {!outgoing.length && <p className="smallnote">尚未连接。选择「接到后面」添加会话。</p>}
    </div>
  )
}

export function Inspect({ id }: { id: string }) {
  const side = view((s) => s.side)
  const focused = view((s) => s.focusId === id)
  const current = useFlowStore((s) => s.nodes.find((n) => n.id === id))
  if (!current) return null
  const memory = current.data.memory
  const focusLabel = focused ? '退出聚焦' : '聚焦关联'
  return (
    <aside
      className={'inherit-panel ' + side}
      aria-label={memory ? '记忆详情' : '继承的上下文'}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="inspect-head">
        <b title={current.data.topic}>{names(id)}</b>
        <button
          className="scope-focus"
          title={focusLabel}
          aria-pressed={focused}
          onClick={() => toggleFocus(id)}
        >
          <Focus size={14} />
          {focusLabel}
        </button>
        <button className="icon" title="取消选择" onClick={closePanel}>
          <X size={15} />
        </button>
      </div>
      <div className="inspection-scroll">
        {memory ? (
          <MemoryDetails node={current} />
        ) : (
          <>
            <RelationButtons id={id} />
            <SourceList id={id} />
          </>
        )}
      </div>
      <div className="inspect-actions">
        {memory ? (
          <>
            {memory.sourceId && (
              <button onClick={() => openSource(id)}>
                <ArrowUpRight size={14} />
                {memory.sourceMessageId ? '查看原消息' : '查看来源'}
              </button>
            )}
            <button className="primary memory-edit" onClick={() => openChat(id)}>
              <Pencil size={14} />
              编辑记忆
            </button>
          </>
        ) : (
          <>
            <button onClick={() => dialog('preview', id)}>
              <FileSearch size={15} />
              预览
            </button>
            <button className="primary" onClick={() => openChat(id)}>
              进入对话
              <ArrowRight size={14} />
            </button>
          </>
        )}
      </div>
    </aside>
  )
}
export function WirePicker({ id, after: requested }: { id: string; after: boolean }) {
  const { edges, nodes } = useFlowStore()
  const [q, setQ] = useState('')
  const [notice, setNotice] = useState('')
  const scope = useScope(nodes, id)
  const selected = scope.byId.get(id)
  const after = requested || sourceOnly(selected)
  const candidates = useMemo(() => {
    if (!selected) return []
    // Check every candidate in one traversal, including paused links.
    // connect() validates the final selection against the latest board.
    const direct = new Map<string, TopicEdge>()
    const opposite = new Map<string, TopicEdge>()
    const next = new Map<string, string[]>()
    for (const e of edges) {
      const [from, to] = after ? [e.target, e.source] : [e.source, e.target]
      if (to === id) direct.set(from, e)
      if (from === id && !sourceOnly(scope.byId.get(e.source))) opposite.set(to, e)
      if (!next.has(from)) next.set(from, [])
      next.get(from)!.push(to)
    }
    const blocked = new Set([id])
    for (const key of blocked) for (const other of next.get(key) ?? []) blocked.add(other)
    return nodes
      .filter((n) => n.id !== id && (!after || !sourceOnly(n)))
      .map((n) => {
        const [source, target] = after ? [id, n.id] : [n.id, id]
        const e = direct.get(n.id)
        const allowed = !!e || !blocked.has(n.id)
        const reverse = opposite.get(n.id)
        const receiver = after ? n : selected
        const memory = n.data.memory
        const searchable = [
          scope.project(n.id),
          names(n.id),
          isRoot(n) ? '项目起点' : '',
          memory && '记忆',
          memory?.text,
          memory?.sourceTitle,
        ]
          .join(' ')
          .toLowerCase()
        return { n, source, target, e, allowed, reverse, receiver, searchable }
      })
      .sort(
        (a, b) =>
          Number(!!b.e) - Number(!!a.e) ||
          Number(b.allowed) - Number(a.allowed) ||
          Number(scope.external(a.n.id)) - Number(scope.external(b.n.id)),
      )
  }, [after, edges, id, nodes, scope, selected])
  if (!selected) return null
  const terms = q.toLowerCase().trim().split(/\s+/)
  const rows = candidates.filter(({ searchable }) =>
    terms.every((term) => searchable.includes(term)),
  )
  return (
    <div className="stack">
      <div className="modes">
        <button
          disabled={sourceOnly(selected)}
          className={!after ? 'on' : ''}
          onClick={() => dialog('sources', id)}
        >
          接到前面
        </button>
        <button className={after ? 'on' : ''} onClick={() => dialog('after', id)}>
          接到后面
        </button>
      </div>
      <div className="pairing">
        <b title={after ? scope.label(id, scope.multiple) : undefined}>
          {after ? names(id) : '选中的来源'}
        </b>
        <ArrowRight size={16} />
        <b title={!after ? scope.label(id, scope.multiple) : undefined}>
          {after ? '选中的会话' : names(id)}
        </b>
      </div>
      <div className="muted">
        {isMemory(selected)
          ? '所选会话下次提问时会读取记忆的标题和正文，不会带入原会话。'
          : after
            ? '所选会话下次提问时读取当前会话和它的上游。'
            : '下次提问时读取所选会话和它的上游。选择记忆只会传递记忆的标题和正文。'}
        {scope.multiple
          ? '跨项目连接也默认继承动态全文，可点已连会话更改。'
          : '默认动态全文，保留已有消息和其他连接。'}
      </div>
      <input
        type="text"
        aria-label="搜索项目或会话"
        placeholder={after ? '搜索项目名或会话名…' : '搜索项目、会话或记忆…'}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="source-menu">
        {rows.map(({ n, source, target, e, allowed, reverse, receiver }) => (
          <button
            key={n.id}
            disabled={!allowed && !reverse}
            onClick={() => {
              if (e) dialog('edge', e.id)
              else if (reverse) dialog('reverse', reverse.id)
              else if (connect(source, target)) {
                setNotice(
                  scope.label(source) +
                    ' → ' +
                    scope.label(target) +
                    (receiver.data.localOnly ? ' 已连接，接收方暂停了继承。' : ' 已连接。'),
                )
              } else setNotice('不能重复连接或形成循环，请重新选择。')
            }}
          >
            {e ? (
              <GitBranch size={15} />
            ) : reverse ? (
              <ArrowRightLeft size={15} />
            ) : (
              <Plus size={15} />
            )}
            {scope.heading(n.id)}
            <span>
              {e ? edgeStatus(e, receiver) : reverse ? '调转方向' : allowed ? '连接' : '会形成循环'}
            </span>
            {e && <ChevronRight size={14} />}
          </button>
        ))}
        {!rows.length && <p className="muted">{after ? '未找到可用会话。' : '未找到可用来源。'}</p>}
      </div>
      {notice && (
        <p role="status" className="muted scope-notice">
          {notice}
        </p>
      )}
      <div className="actions">
        {!after && <button onClick={() => dialog('preview', id)}>预览上下文</button>}
        <button className="primary" onClick={() => dialog('')}>
          完成
        </button>
      </div>
    </div>
  )
}
export function Rewire({ id, reverse }: { id: string; reverse: boolean }) {
  const { edges, nodes } = useFlowStore()
  const edge = edges.find((e) => e.id === id)
  const scope = useScope(nodes, edge?.target ?? '')
  const [middle, select] = useState('')
  if (!edge) return null
  const candidates = nodes.filter(
    (n) => !sourceOnly(n) && n.id !== edge.source && n.id !== edge.target,
  )
  const qualified = (key: string) => scope.label(key, scope.multiple)
  const before = qualified(edge.source),
    after = qualified(edge.target)
  let error = ''
  function update() {
    return reverse ? reverseWire(readBoard(), id) : spliceSession(readBoard(), id, middle)
  }
  if (middle || reverse) {
    try {
      update()
    } catch (e) {
      error = (e as Error).message
    }
  }
  return (
    <div className="stack scope-notice">
      <div className="muted">
        当前连接　{before} → {after}
      </div>
      {!reverse && (
        <label className="field">
          要插入的已有会话
          <select value={middle} onChange={(e) => select(e.target.value)}>
            <option value="">请选择会话</option>
            {candidates.map((n) => (
              <option key={n.id} value={n.id}>
                {qualified(n.id)}
              </option>
            ))}
          </select>
        </label>
      )}
      <b>
        {reverse
          ? after + ' → ' + before
          : before + ' → ' + (middle ? qualified(middle) : '…') + ' → ' + after}
      </b>
      <p className="muted">
        {reverse
          ? '原来的连线将反向传递上下文。'
          : '被插入的会话会读取前一段，后一段也会读到插入会话原有的历史和上游。'}
        保留所有已有消息，仅影响接下来的提问。节点位置不变，可在右下角点「整理画布」重新排列。
      </p>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button onClick={() => dialog('edge', id)}>取消</button>
        <button
          className="primary"
          disabled={!!error || (!middle && !reverse)}
          onClick={() => {
            flow().setEdges(update().edges)
            if (!view.getState().active) show({ selected: reverse ? edge.source : edge.target })
            dialog('')
            say('连线已更新')
          }}
        >
          {reverse ? '确认调转' : '确认插入'}
        </button>
      </div>
    </div>
  )
}
export function WireActions({ id }: { id: string }) {
  const edge = useFlowStore((s) => s.edges.find((e) => e.id === id))
  const fixedDirection = useFlowStore((s) => sourceOnly(s.nodes.find((n) => n.id === edge?.source)))
  if (!edge) return null
  return (
    <div className="actions wiring-actions">
      <button onClick={() => dialog('insert', id)}>
        <Plus size={14} />
        插入已有会话
      </button>
      {!fixedDirection && (
        <button onClick={() => dialog('reverse', id)}>
          <ArrowRightLeft size={14} />
          调转方向
        </button>
      )}
      <button
        className="danger"
        onClick={() => {
          flow().setEdges(flow().edges.filter((e) => e.id !== id))
          dialog('')
          say('连线已断开，原有消息保留')
        }}
      >
        <Unlink size={14} />
        断开连线
      </button>
    </div>
  )
}
