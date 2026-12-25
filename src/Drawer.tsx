import { inline } from './inline'
import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowUp,
  Scissors,
  ChevronDown,
  X,
  Square,
  GitBranch,
  Pencil,
  Layers2,
  CirclePlus,
  ChevronRight,
  FileSearch,
  LoaderCircle,
} from 'lucide-react'
import { useChatStore } from './stores/chatStore'
import { useFlowStore } from './stores/flowStore'
import { label, submit, useModel } from './model'
import { resolveContext } from './utils/inheritance'
import { SourceList } from './Inspect'
import { SplitNotice } from './Split'
import { MemoryDrop } from './Memory'
import { plugin } from './host'
import { branch, backToMap, dialog, names, openChat, show, view } from './view'
import { Glyph } from './components/canvas/Canvas'
export function Drawer({ id }: { id: string }) {
  const nodes = useFlowStore((s) => s.nodes)
  const edges = useFlowStore((s) => s.edges)
  const conversations = useChatStore((s) => s.conversations)
  const sources = resolveContext({ nodes, edges, conversations }, id).sources.filter((s) =>
    s.content.trim(),
  )
  const n = nodes.find((n) => n.id === id)!
  const messages = conversations[id].messages
  const { drafts, message, focus } = view()
  const draft = drafts[id] || ''
  const { config, busy, controller } = useModel()
  const notes = config.provider === 'notes'
  const [error, setError] = useState('')
  const [expanded, expand] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const prev = useRef(messages.length)
  useEffect(() => {
    const el = body.current
    if (!el) return
    const found =
      message && prev.current === messages.length
        ? document.getElementById('message-' + message)
        : null
    if (found) found.scrollIntoView({ block: 'center' })
    else el.scrollTop = el.scrollHeight
    prev.current = messages.length
  }, [messages.length, focus, busy])
  useEffect(() => {
    if (!messages.length && window.innerWidth > 740) input.current?.focus()
  }, [id])
  async function send() {
    const text = draft.trim()
    if (!text || busy) return
    setError('')
    try {
      await submit(id, text)
      show((s) => ({ drafts: { ...s.drafts, [id]: '' }, message: '' }))
      input.current?.focus()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <aside className="drawer">
      <div className="drawer-head">
        <Glyph icon={n.data.icon} />
        <b title={n.data.topic}>{names(id)}</b>
        {messages.length > 1 && (
          <button
            className="cut-entry"
            title="切分对话"
            aria-label="切分对话"
            disabled={!!busy}
            onClick={() => dialog('split')}
          >
            <Scissors size={16} />
            <span>切分</span>
          </button>
        )}
        <button className="icon" title="编辑会话" onClick={() => dialog('edit', id)}>
          <Pencil size={16} />
        </button>
        <button className="icon" title="创建分支" onClick={() => branch([id])}>
          <GitBranch size={17} />
        </button>
        <button className="icon" title="关闭会话" onClick={backToMap}>
          <X size={20} />
        </button>
      </div>
      <SplitNotice id={id} />
      <div className="origins">
        <div className="origin-top">
          <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <Layers2 size={15} />
            {n.data.localOnly ? '已暂停继承' : sources.length + ' 个上游来源'}
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          <button className="leftgap" onClick={() => dialog('sources', id)}>
            <CirclePlus size={15} />
            管理
          </button>
          <button onClick={() => dialog('preview', id)} title="预览实际发送的上下文">
            <FileSearch size={15} />
            预览
          </button>
        </div>
        {expanded && (
          <div className="compact-sources">
            <SourceList id={id} />
          </div>
        )}
      </div>
      <div className="history" ref={body}>
        {!messages.length && (
          <div className="empty">
            <Glyph icon={n.data.icon} />
            <h3>开始这段会话</h3>
            <p>
              {sources.length
                ? '已连接 ' +
                  sources
                    .map((s) => names(s.id))
                    .slice(0, 3)
                    .join('、') +
                  (sources.length > 3 ? ' 等来源。' : '。')
                : n.data.localOnly
                  ? '已暂停继承，当前只读取本段历史。'
                  : '可在「接到前面」中选择已有会话。'}
              {plugin
                ? '可以在这里记笔记，选「带回 ChatGPT」后到原对话继续提问。'
                : notes
                  ? '当前为本地笔记，选择模型后即可与 AI 对话。'
                  : '发送前可预览上下文。'}
            </p>
            {notes && !plugin && (
              <button className="soft" onClick={() => dialog('model')}>
                选择模型
              </button>
            )}
          </div>
        )}
        {messages.map((m, index) => (
          <div
            key={m.id}
            id={'message-' + m.id}
            data-message-id={m.id}
            className={'message ' + m.role + (message === m.id ? ' found' : '')}
          >
            {index > 0 && !busy && (
              <button
                type="button"
                className="cut-inline"
                title="从这条消息开始切分"
                aria-label={'从第 ' + (index + 1) + ' 条消息开始切分'}
                onClick={() => dialog('split', m.id)}
              >
                <Scissors size={13} />
                <span>从这里切分</span>
              </button>
            )}
            <div className="byline">
              {m.role === 'user'
                ? '我'
                : m.triggeredBy === '示例'
                  ? 'AI · 示例'
                  : m.triggeredBy || 'AI'}
            </div>
            {m.role === 'user' ? (
              <div className="bubble">{m.content}</div>
            ) : (
              <div className="prose">
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    img: ({ alt }) => <em>{alt || '[图片]'}</em>,
                    a: ({ href, children }) =>
                      /^https?:\/\//.test(href || '') ? (
                        <a href={href} target="_blank" rel="noreferrer">
                          {children}
                        </a>
                      ) : (
                        <>{children}</>
                      ),
                  }}
                >
                  {m.content}
                </Markdown>
              </div>
            )}
          </div>
        ))}
        {busy === id && (
          <div className="generating">
            <LoaderCircle className="spin" size={17} />
            等待 {label(config)} 回复…
          </div>
        )}
      </div>
      <div className="composer-wrap">
        {error && <div className="error">{error}</div>}
        {busy && busy !== id && (
          <button className="soft" onClick={() => openChat(busy)}>
            查看生成中的会话
          </button>
        )}
        <div className="composer">
          <MemoryDrop id={id} history={body} />
          <textarea
            ref={input}
            aria-label="消息内容"
            value={draft}
            rows={3}
            disabled={busy === id}
            onChange={(e) => {
              show({ drafts: { ...drafts, [id]: e.target.value } })
              setError('')
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                void send()
              }
            }}
            placeholder={
              inline
                ? '写下问题，点「带回 ChatGPT」预览继承内容。按 Enter 仅记为笔记。'
                : plugin
                  ? '记一条笔记，内容只留在画布中…'
                  : notes
                    ? '记录一条笔记，或在下方切换模型…'
                    : '继续提问…'
            }
          />
          <div className="composer-bar">
            {plugin ? (
              <button onClick={() => dialog('handoff', id)}>带回 ChatGPT</button>
            ) : (
              <button disabled={!!busy} onClick={() => dialog('model')}>
                {label(config)}
                <ChevronDown size={14} />
              </button>
            )}
            {busy === id ? (
              <button className="primary icon" title="停止生成" onClick={() => controller?.abort()}>
                <Square size={16} />
              </button>
            ) : (
              <button className="primary" disabled={!draft.trim() || !!busy} onClick={send}>
                {notes ? '记录' : '发送'}
                <ArrowUp size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}
