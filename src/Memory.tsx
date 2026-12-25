import { useEffect, useRef, useState, type RefObject } from 'react'
import { Bookmark, BookmarkPlus, Locate, Trash2, X } from 'lucide-react'
import type { ChatNodeData } from './types/flow'
import { activeRoot, dbState } from './storage'
import { chat, flow, newPosition, size } from './project'
import {
  dialog,
  home,
  names,
  nodeById,
  openSource,
  projectName,
  revealNode,
  say,
  see,
} from './view'
import { useModel } from './model'
import { mapFolds } from './folds'
import { placementNodes } from './utils/foldLayout'
import './memory.css'

type Memory = NonNullable<ChatNodeData['memory']>
function createMemory(memory: Memory, name = '') {
  const pid = memory.sourceId ? home(memory.sourceId) : dbState.getState().id
  const anchor = nodeById(memory.sourceId || activeRoot(pid))
  if (!anchor || !memory.text.trim()) return
  // Give excerpts neutral, unique titles. Neither the surrounding message
  // nor the original conversation title should become part of a prompt.
  const titles = new Set(
    flow()
      .nodes.filter((n) => n.data.projectId === pid)
      .map((n) => n.data.topic),
  )
  let i = 1
  let topic = name
  if (!topic)
    do {
      topic = '摘录 ' + String(i++).padStart(2, '0')
    } while (titles.has(topic))
  const point = (!memory.sourceId && see().newPoint) || {
    x: anchor.position.x + size.width / 2,
    y: anchor.position.y + size.height / 2 + 202,
  }
  const { ids, shifts } = mapFolds.getState()
  const position = newPosition(
    point,
    see().focusId ? undefined : placementNodes(flow().nodes, pid, ids, shifts),
  )!
  const id = flow().addChatNode(position, { topic, memory, projectId: pid, created: Date.now() })
  chat().initConversation(id)
  revealNode(id)
  say('已存为独立记忆。拖动右侧 ＋，可连接任意项目的会话。')
}

export function MemoryEditor({ id }: { id: string }) {
  const node = nodeById(id)
  const m = node?.data.memory
  const [name, setName] = useState(node?.data.topic || '')
  const [text, setText] = useState(m?.text || '')
  const busy = useModel((s) => s.busy)
  const origin = m?.sourceId && nodeById(m.sourceId)
  const dirty = m && (name !== node?.data.topic || text !== m.text)
  const project = projectName(id || activeRoot())
  return (
    <form
      className="stack memory-editor"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        if (!m) return createMemory({ text: text.trim() }, name.trim())
        if (!name.trim()) return
        flow().updateNodeData(id, { topic: name.trim(), memory: { ...m, text: text.trim() } })
        dialog('')
        say('记忆已更新，使用动态全文的会话下次提问时会读取新版。')
      }}
    >
      <div className="memory-breadcrumb">
        <Bookmark size={15} />
        {project}
      </div>
      <label className="field">
        记忆标题
        <input
          autoFocus
          placeholder="例如，采访引用规则"
          maxLength={180}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="field">
        记忆正文
        <textarea
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="写下希望在多个对话中复用的事实、约定或摘录。"
        />
      </label>
      {m?.sourceTitle &&
        (origin ? (
          <button
            type="button"
            className="memory-origin"
            disabled={!!dirty}
            onClick={() => openSource(id)}
          >
            <Locate size={14} />
            原消息 · {names(origin.id)}
          </button>
        ) : (
          <div className="muted">摘自「{m.sourceTitle}」，原会话已不在画布上。</div>
        ))}
      <div className="muted">连线后只传递标题与正文。动态全文会跟随编辑，固定快照保留旧版。</div>
      <div className="actions">
        {m && (
          <button
            type="button"
            className="danger left"
            onClick={() => dialog('delete', id)}
            disabled={!!busy}
          >
            <Trash2 size={15} />
            删除记忆
          </button>
        )}
        <button type="button" onClick={() => dialog('')}>
          取消
        </button>
        <button className="primary" disabled={!text.trim() || !name.trim()}>
          保存记忆
        </button>
      </div>
      {m && (
        <button type="button" className="soft" disabled={!!dirty} onClick={() => revealNode(id)}>
          <Locate size={15} />
          在画布定位
        </button>
      )}
    </form>
  )
}

type SelectionCopy = { text: string; sourceMessageId: string }
function excerpt(history: HTMLElement | null): SelectionCopy | null {
  const selected = window.getSelection()
  if (!history || !selected || selected.isCollapsed || selected.rangeCount !== 1) return null
  const range = selected.getRangeAt(0)
  const start = range.startContainer
  const el = start instanceof Element ? start : start.parentElement
  const content = el?.closest('.bubble,.prose')
  if (!content || !history.contains(content) || !content.contains(range.endContainer)) return null
  const message = content.closest<HTMLElement>('[data-message-id]')
  const sourceMessageId = message?.dataset.messageId
  const text = selected.toString().trim()
  return sourceMessageId && text ? { text, sourceMessageId } : null
}

export function MemoryDrop({
  id,
  history,
}: {
  id: string
  history: RefObject<HTMLDivElement | null>
}) {
  const [selection, setSelection] = useState<SelectionCopy | null>(null)
  const drag = useRef<SelectionCopy | null>(null)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const el = history.current
    const change = () => {
      if (!drag.current) setSelection(excerpt(el))
    }
    function start(e: DragEvent) {
      const selected = excerpt(el)
      if (!selected || !e.dataTransfer || !(e.target instanceof Node)) return
      const target = e.target instanceof Element ? e.target : e.target.parentElement
      if (
        target?.closest<HTMLElement>('[data-message-id]')?.dataset.messageId !==
        selected.sourceMessageId
      )
        return
      drag.current = selected
      e.dataTransfer.effectAllowed = 'copy'
      e.dataTransfer.setData('text/plain', selected.text)
    }
    function end() {
      drag.current = null
      setOver(false)
      change()
    }
    function cancel(e: KeyboardEvent) {
      if (e.key === 'Escape' && !see().modal && (drag.current || excerpt(el))) {
        e.stopPropagation()
        window.getSelection()?.removeAllRanges()
        end()
      }
    }
    document.addEventListener('selectionchange', change)
    el?.addEventListener('dragstart', start)
    document.addEventListener('dragend', end)
    document.addEventListener('keydown', cancel, true)
    return () => {
      document.removeEventListener('selectionchange', change)
      el?.removeEventListener('dragstart', start)
      document.removeEventListener('dragend', end)
      document.removeEventListener('keydown', cancel, true)
    }
  }, [history])
  if (!selection) return null
  function save(copy: SelectionCopy) {
    const source = nodeById(id)
    if (!source || see().active !== id) return
    drag.current = null
    window.getSelection()?.removeAllRanges()
    createMemory({
      ...copy,
      sourceId: id,
      sourceTitle: source.data.topic,
      sourceProject: projectName(id),
    })
  }
  return (
    <div className={'memory-tray' + (over ? ' over' : '')}>
      <button
        type="button"
        className="memory-drop"
        data-memory-drop=""
        aria-label="存为记忆"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => save(selection)}
        onDragOver={(e) => {
          if (!drag.current) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          setOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (drag.current) save(drag.current)
        }}
      >
        <BookmarkPlus size={20} />
        <span>
          <strong>{over ? '松开，存为独立记忆' : '拖到这里或点击，存为记忆'}</strong>
          <small>
            {projectName(id)} · 已选 {Array.from(selection.text).length} 字
          </small>
        </span>
      </button>
      <button
        type="button"
        className="icon"
        aria-label="取消摘录"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => window.getSelection()?.removeAllRanges()}
      >
        <X size={16} />
      </button>
    </div>
  )
}
