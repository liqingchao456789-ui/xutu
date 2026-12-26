import { Fragment, useEffect, useRef, useState } from 'react'
import { Scissors, Undo2, X, Network } from 'lucide-react'
import { useChatStore } from './stores/chatStore'
import { useFlowStore } from './stores/flowStore'
import { useModel } from './model'
import { dbState } from './storage'
import { setMapFold } from './folds'
import { loadBoard, readBoard } from './project'
import { backToMap, dialog, names, openChat, say, see, show, view } from './view'
import { splitSession } from './utils/splitSession'
import './split.css'

function moveDraft(from: string, to: string) {
  const drafts = { ...see().drafts }
  if (drafts[from]) drafts[to] = drafts[from]
  delete drafts[from]
  return drafts
}

// This is an undo of the latest split only. Never overwrite a later edit, draft,
// or change to the connections. Viewport and measured card sizes are independent.
export function SplitNotice({ id }: { id: string }) {
  const split = view((s) => s.lastSplit)
  const drafts = view((s) => s.drafts)
  const nodes = useFlowStore((s) => s.nodes)
  const edges = useFlowStore((s) => s.edges)
  const conversations = useChatStore((s) => s.conversations)
  const busy = useModel((s) => s.busy)
  const fault = dbState((s) => s.error)
  if (!split || !split.ids.includes(id)) return null
  const { ids, after, before } = split
  if (
    after.edges !== edges ||
    after.conversations !== conversations ||
    after.nodes.length !== nodes.length ||
    nodes.some((n, i) => after.nodes[i].id !== n.id || after.nodes[i].data !== n.data)
  )
    return null
  const hasOtherDraft = ids.slice(0, -1).some((key) => drafts[key])
  function undo() {
    const current = readBoard()
    if (
      busy ||
      fault ||
      hasOtherDraft ||
      current.conversations !== conversations ||
      current.edges !== edges ||
      current.nodes !== nodes
    )
      return
    const generated = new Set(ids.slice(1))
    loadBoard({
      ...before,
      nodes: nodes
        .filter((n) => !generated.has(n.id))
        .map((n, i) => ({ ...n, data: before.nodes[i].data })),
    })
    if (generated.has(see().focusId)) show({ focusId: ids[0] })
    show({ lastSplit: null, drafts: moveDraft(ids.at(-1)!, ids[0]) })
    openChat(ids[0])
    say('已撤销切分，恢复了原对话和连线')
  }
  function locate() {
    if (!see().focusId) setMapFold(dbState.getState().id, false)
    show({ splitFocus: ids, selected: '' })
    backToMap()
  }
  return (
    <div className="split-notice" role="status">
      <span>已切为 {ids.length} 块</span>
      <button onClick={locate}>
        <Network size={14} />
        在画布查看
      </button>
      <button
        onClick={undo}
        disabled={!!busy || !!fault || hasOtherDraft}
        title={hasOtherDraft ? '前面的块有未发送草稿，请先处理草稿' : '撤销切分'}
      >
        <Undo2 size={14} />
        撤销切分
      </button>
      <button className="icon" title="关闭切分提示" onClick={() => show({ lastSplit: null })}>
        <X size={14} />
      </button>
    </div>
  )
}

export function SplitDialog({ initialMessage }: { initialMessage: string }) {
  const id = view((s) => s.active)
  const messages = useChatStore((s) => s.conversations[id].messages)
  const busy = useModel((s) => s.busy)
  const fault = dbState((s) => s.error)
  const draft = view((s) => s.drafts[id])
  const hasDownstream = useFlowStore((s) => s.edges.some((e) => e.source === id))
  const shared = useFlowStore((s) => s.edges.some((e) => e.data?.projectItems?.includes(id)))
  const native = useFlowStore((s) =>
    s.nodes.some((n) => n.id === id && n.data.external?.provider === 'codex'),
  )
  const initial = messages.findIndex((m) => m.id === initialMessage)
  const [cuts, setCuts] = useState<number[]>(() => (initial > 0 ? [initial] : []))
  const [edits, setEdits] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const numberFor = new Map(cuts.map((cut, i) => [cut, i + 2]))
  function titleFor(i: number) {
    const first = messages[i]
    const fallback = names(id).slice(0, 125) + ' · 第 ' + numberFor.get(i) + ' 块'
    const topic =
      first.role === 'user' ? first.content.trim().split('\n')[0].trim().slice(0, 28) : ''
    return edits[i] ?? (topic || fallback)
  }
  useEffect(() => {
    if (initial > 0)
      list.current
        ?.querySelector<HTMLElement>('[data-index="' + initial + '"]')
        ?.scrollIntoView({ block: 'center' })
  }, [initial])
  function toggle(index: number) {
    setError('')
    setCuts((prev) =>
      prev.includes(index)
        ? prev.filter((i) => i !== index)
        : [...prev, index].sort((a, b) => a - b),
    )
  }
  const incomplete = cuts.some((i) => !titleFor(i).trim())
  function confirm() {
    if (!cuts.length || incomplete || fault || busy) return
    try {
      const before = readBoard()
      const { data, ids } = splitSession(
        before,
        id,
        cuts,
        cuts.map((i) => titleFor(i).trim()),
      )
      const tail = ids.at(-1)!
      loadBoard(data)
      show({ lastSplit: { ids, before, after: data }, drafts: moveDraft(id, tail) })
      openChat(tail)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <div className="split-body">
      <div className="split-instruction">
        点两条消息之间的剪刀，选择一个或多个切分位置。
        {native && '切分后各块将停止同步，Codex 保留完整的原会话。'}
        {shared && '这段会话已通过项目共享。切分后只保留第一块的共享，新块需要单独勾选。'}
      </div>
      <div className="cut-list" ref={list} aria-label="选择切分位置">
        <div className="piece-heading original-piece">
          <span>第 1 块</span>
          <b>{names(id)}</b>
          <small>{cuts[0] ?? messages.length} 条</small>
        </div>
        {messages.map((message, i) => {
          const part = numberFor.get(i)
          const end = part ? (cuts[part - 1] ?? messages.length) : 0
          const author =
            message.role === 'assistant' ? 'AI' : message.role === 'user' ? '我' : '系统'
          return (
            <Fragment key={message.id}>
              {i > 0 && (
                <button
                  type="button"
                  className="cut-point"
                  data-index={i}
                  aria-pressed={!!part}
                  aria-label={'在第 ' + (i + 1) + ' 条消息前切分'}
                  onClick={() => toggle(i)}
                >
                  <span>
                    {part ? <X size={13} /> : <Scissors size={13} />}{' '}
                    {part ? '取消切点' : '在此切分'}
                  </span>
                </button>
              )}
              {part && (
                <div className="piece-heading new-piece">
                  <span>第 {part} 块</span>
                  <input
                    type="text"
                    aria-label={'第 ' + part + ' 块标题'}
                    placeholder="新块标题"
                    maxLength={180}
                    value={titleFor(i)}
                    onChange={(event) => setEdits({ ...edits, [i]: event.target.value })}
                  />
                  <small>{end - i} 条</small>
                </div>
              )}
              <div className="cut-message">
                <span>{author}</span>
                <div>{message.content}</div>
              </div>
            </Fragment>
          )
        })}
      </div>
      <div className="split-notes">
        <p>
          每条消息只保留一份。新块按原顺序连接，后面的块自动继承前文。
          {draft ? '草稿将移到最后一块。' : ''}
        </p>
        {hasDownstream && (
          <p>下游的全文连线接到末块，指定消息跟随所在块。摘要、快照和仅关联的连线留在首块。</p>
        )}
      </div>
      {(error || fault) && <p className="error">{error || fault}</p>}
      <div className="actions">
        <div className="cut-result" aria-live="polite">
          {cuts.length ? '将分为 ' + (cuts.length + 1) + ' 块' : messages.length + ' 条消息'}
        </div>
        <button onClick={() => dialog('')}>取消</button>
        <button
          className="primary"
          onClick={confirm}
          disabled={!cuts.length || !!busy || !!fault || incomplete}
        >
          确认切分
        </button>
      </div>
    </div>
  )
}
