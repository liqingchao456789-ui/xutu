import { ArrowRight, Bookmark, MessageSquareText, Search } from 'lucide-react'
import { useState } from 'react'
import { Switch, WireActions } from './Inspect'
import { flow, readBoard } from './project'
import { useFlowStore } from './stores/flowStore'
import type { TopicEdge } from './types/flow'
import { canWire } from './utils/inheritance'
import { isRoot, owner, projectPair } from './utils/projectGraph'
import { dialog, names, say } from './view'
import './projectSharing.css'

type SharingProps = { source: string; target: string; edge?: TopicEdge }

// Edits stay local until confirmation. Searching a project only reads the
// catalog already on the canvas, never the body of an unopened Codex thread.
export function ProjectSharing({ source, target, edge }: SharingProps) {
  const nodes = useFlowStore((s) => s.nodes)
  const [query, search] = useState('')
  const [enabled, setEnabled] = useState(edge?.data?.enabled !== false)
  const [picked, setPicked] = useState(() => new Set(edge?.data?.projectItems))
  const [error, fail] = useState('')
  const roots = nodes.filter(isRoot)
  const from = roots.find((n) => n.id === source)
  const to = roots.find((n) => n.id === target)
  if (!from || !to || !projectPair(from, to)) return <p>项目已变更，请重新选择。</p>
  const items = nodes.filter((n) => owner(n) === owner(from) && !isRoot(n))
  const terms = query.trim().toLowerCase().split(/\s+/)
  const visible = items.filter((n) => {
    const text = (
      n.data.topic + (n.data.memory ? ' 记忆 ' + n.data.memory.text : ' 会话')
    ).toLowerCase()
    return terms.every((t) => text.includes(t))
  })
  const selected = items.filter((n) => picked.has(n.id) && !n.data.catalog?.missing)
  const notes = selected.filter((n) => n.data.memory).length
  function save() {
    const current = readBoard()
    const root = current.nodes.find((n) => n.id === source)
    const receiver = current.nodes.find((n) => n.id === target)
    const link = current.edges.find((e) => e.id === edge?.id)
    if (
      !projectPair(root, receiver) ||
      (edge
        ? !link || link.source !== source || link.target !== target
        : !canWire(current, source, target))
    ) {
      fail('项目或连线已变更，不能重复连接或形成循环。请重新选择。')
      return
    }
    const allowed = new Set(
      current.nodes
        .filter((n) => owner(n) === owner(root) && !isRoot(n) && !n.data.catalog?.missing)
        .map((n) => n.id),
    )
    const projectItems = selected.map((n) => n.id).filter((id) => allowed.has(id))
    if (link) {
      flow().setEdges(
        current.edges.map((e) =>
          e === link ? { ...e, data: { label: '', mode: 'full', enabled, projectItems } } : e,
        ),
      )
    } else {
      flow().addEdge(source, target, '', projectItems)
    }
    dialog('')
    say(
      !enabled
        ? '已暂停项目共享'
        : projectItems.length
          ? '已共享项目说明和 ' + projectItems.length + ' 个选中块'
          : '仅共享项目名称和说明',
    )
  }
  return (
    <div className="stack project-sharing">
      <div className="pairing">
        <b title={names(source)}>{names(source)}</b>
        <ArrowRight size={17} aria-label="共享给" />
        <b title={names(target)}>{names(target)}</b>
      </div>
      <div className="share-brief">
        <div>
          <b>项目说明</b>
          {edge && (
            <Switch checked={enabled} toggle={() => setEnabled(!enabled)} label="启用项目共享" />
          )}
        </div>
        <p>{from.data.brief || '此项目暂未填写说明，默认只传递项目名。'}</p>
      </div>
      <div className="share-count">
        <b>额外共享</b>
        <span aria-live="polite">
          {selected.length - notes} 段会话 · {notes} 条记忆
        </span>
        {picked.size > 0 && <button onClick={() => setPicked(new Set())}>清空选择</button>}
      </div>
      {items.length > 0 && (
        <label className="share-search">
          <Search size={15} />
          <input
            value={query}
            type="text"
            onChange={(event) => search(event.target.value)}
            placeholder="搜索会话或记忆…"
            aria-label="搜索要共享的会话或记忆"
          />
        </label>
      )}
      <div className="share-items" role="group" aria-label="共享内容">
        {!visible.length && (
          <p className="muted">
            {items.length ? '没有匹配的会话或记忆。' : '来源项目中还没有会话或记忆。'}
          </p>
        )}
        {visible.map(({ id, data }) => (
          <label key={id} title={names(id)}>
            <input
              type="checkbox"
              aria-label={names(id)}
              checked={picked.has(id) && !data.catalog?.missing}
              disabled={!!data.catalog?.missing}
              onChange={(event) => {
                const next = new Set(picked)
                if (event.target.checked) next.add(id)
                else next.delete(id)
                setPicked(next)
              }}
            />
            {data.memory ? <Bookmark size={15} /> : <MessageSquareText size={15} />}
            <span>{names(id)}</span>
            <small>{data.catalog?.missing ? '不可用' : data.memory ? '记忆' : '会话'}</small>
          </label>
        ))}
      </div>
      <div className="muted">
        {enabled
          ? '接收方在画布提问时会引用项目说明和勾选块的最新正文。'
          : '已暂停这条连线，保存后保留勾选内容。'}
        不追溯上游或记忆出处，也不自动转给下一个项目。打开 Codex 不会发送内容。
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {edge && <WireActions id={edge.id} />}
      <div className="actions">
        <button onClick={() => dialog('')}>取消</button>
        <button className="primary" onClick={save}>
          {edge ? '保存设置' : '连接项目'}
        </button>
      </div>
    </div>
  )
}
