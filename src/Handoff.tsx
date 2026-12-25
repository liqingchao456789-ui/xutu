import { inline, fillInlineDraft } from './inline'
import { useMemo, useRef, useState } from 'react'
import { Bookmark, Copy, Download, MessageSquareText, Paperclip } from 'lucide-react'
import {
  attachContext,
  currentProject,
  useHost,
  saveHostFile,
  widget,
  originalChat,
  returnToChat,
} from './host'
import { readBoard } from './project'
import { dbState } from './storage'
import { handoffText, type HandoffScope } from './utils/handoff'
import { atOriginalChat, originalChatUrl } from './utils/chatTarget'
import { isRoot, owner, projectRoot } from './utils/projectGraph'
import { dialog, names, see } from './view'
import './handoff.css'

type Mode = HandoffScope['mode']

export function Handoff({ id }: { id: string }) {
  const { canAttach, tab, source } = useHost()
  // Keep the user's reviewed text stable if a background reply finishes.
  const [board] = useState(readBoard)
  const node = board.nodes.find((n) => n.id === id)
  const current = node && !isRoot(node) ? node : undefined
  const pid = node ? owner(node) : dbState.getState().id
  const root = projectRoot(board.nodes, pid)
  const originalId =
    !current?.data.memory && current?.data.external?.provider === 'chatgpt'
      ? current.data.external.conversationId
      : undefined
  const originalUrl = originalChatUrl(originalId)
  const atOriginal = inline && !!originalId && atOriginalChat(originalId, source)
  const allowFill = inline && (!originalId || atOriginal)
  const allowAttach = canAttach && !originalId
  const [mode, setMode] = useState<Mode>(() => {
    if (!current) return 'project'
    if (current.data.memory) return 'local'
    return originalId ? 'upstream' : 'context'
  })
  const [ids, setIds] = useState(new Set<string>())
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState('')
  const preview = useRef<HTMLTextAreaElement>(null)
  const candidates = useMemo(
    () => board.nodes.filter((n) => !isRoot(n) && owner(n) === pid),
    [board, pid],
  )
  const matches = candidates.filter((n) =>
    n.data.topic.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  )
  const [question] = useState(() =>
    originalId || (inline && see().active === id) ? see().drafts[id]?.trim() : '',
  )
  const [includeQuestion, setIncludeQuestion] = useState(!!question)
  const context = useMemo(
    () => handoffText(board, mode === 'project' ? { mode, projectId: pid, ids } : { mode, id }),
    [board, mode, pid, ids, id],
  )
  const text =
    includeQuestion && question && mode !== 'project'
      ? [context, question].filter(Boolean).join('\n\n')
      : context
  const disabled = pending || !text
  async function fill() {
    // Recheck immediately before the transfer. The isolated content script
    // also checks the live page path before touching the composer.
    if (!allowFill || (originalId && !atOriginalChat(originalId, currentProject()))) {
      setStatus('当前页已切换，请复制预览并打开原会话。')
      return
    }
    setPending(true)
    setStatus('正在填入草稿…')
    try {
      await fillInlineDraft(text)
      dialog('')
    } catch (e) {
      fallback(e instanceof Error ? e.message : '请手动复制预览文字。')
    } finally {
      setPending(false)
    }
  }

  function fallback(note: string) {
    preview.current?.focus()
    preview.current?.select()
    setStatus(note)
  }
  async function copy() {
    setPending(true)
    try {
      await navigator.clipboard.writeText(text)
      setStatus(originalId ? '已复制。请在原会话中粘贴。' : '已复制。可粘贴到目标项目中的对话。')
    } catch {
      fallback('此处无法写入剪贴板。已选中预览文字，请手动复制。')
    } finally {
      setPending(false)
    }
  }
  async function download() {
    try {
      if (widget) {
        if (!(await saveHostFile('叙图参考资料.md', text, 'text/markdown')))
          fallback('宿主未提供下载，请复制预览文字。')
        else setStatus('已请求保存 Markdown 文件。')
        return
      }
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = '叙图参考资料.md'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      setStatus('可将下载的文件上传至目标项目。如果下载受限，请复制预览文字。')
    } catch {
      fallback('此处无法下载文件。已选中预览文字，请手动复制。')
    }
  }
  async function attach() {
    setPending(true)
    setStatus('正在附加…')
    try {
      await attachContext(text)
      setStatus('已附到当前对话。你可以继续输入问题。')
    } catch {
      fallback('未能确认附加结果。请先检查当前对话，必要时手动复制。')
    } finally {
      setPending(false)
    }
  }
  function reset() {
    setStatus('')
    if (preview.current) preview.current.scrollTop = 0
  }

  return (
    <div className="stack handoff">
      {originalId && (
        <div className="handoff-target">
          <div className="handoff-line">
            <b>
              目标 · ChatGPT 原会话「<bdi>{names(id)}</bdi>」
            </b>
            <small>{atOriginal ? '当前页已匹配' : '当前页未匹配'}</small>
          </div>
          <small dir="ltr">{originalUrl || '原会话链接无效，请在 ChatGPT 中手动确认目标。'}</small>
        </div>
      )}
      {current && (
        <div className="modes" role="group" aria-label="交接范围">
          {(['upstream', 'context', 'local', 'project'] as const).map((key) => {
            if (key === 'upstream' && ((!inline && !originalId) || current.data.memory)) return null
            if (current.data.memory && key === 'context') return null
            return (
              <button
                key={key}
                type="button"
                disabled={pending}
                aria-pressed={mode === key}
                className={mode === key ? 'on' : ''}
                onClick={() => {
                  reset()
                  setMode(key)
                }}
              >
                {key === 'upstream'
                  ? '仅上游'
                  : key === 'context'
                    ? '含上游'
                    : key === 'project'
                      ? '项目多选'
                      : current.data.memory
                        ? '仅此记忆'
                        : '仅本段'}
              </button>
            )
          })}
        </div>
      )}
      {mode === 'project' ? (
        <div className="handoff-selection">
          <div className="handoff-line">
            <b>{root?.data.topic || '当前项目'}</b>
            <small>已选 {ids.size} 块</small>
          </div>
          <small>只带入勾选块各自的正文与标题，不沿连线读取上游。</small>
          {candidates.length > 8 && (
            <input
              type="text"
              aria-label="筛选对话与记忆"
              placeholder="按标题筛选，保留已选项"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <div className="handoff-options" role="group" aria-label="选择对话与记忆">
            {matches.map((n) => {
              const Icon = n.data.memory ? Bookmark : MessageSquareText
              return (
                <label key={n.id}>
                  <input
                    type="checkbox"
                    disabled={pending}
                    checked={ids.has(n.id)}
                    onChange={(e) => {
                      const next = new Set(ids)
                      if (e.target.checked) next.add(n.id)
                      else next.delete(n.id)
                      setIds(next)
                      reset()
                    }}
                  />
                  <Icon size={14} aria-hidden="true" />
                  <span title={n.data.topic}>{names(n.id)}</span>
                  {n.data.memory && <small>记忆</small>}
                </label>
              )
            })}
            {!matches.length && (
              <small>{candidates.length ? '没有匹配的块' : '项目里还没有对话或记忆'}</small>
            )}
          </div>
        </div>
      ) : (
        <small>
          {mode === 'upstream'
            ? '自动合并已启用的上游，省略本段已有对话。可能包含其他项目的内容。'
            : mode === 'context'
              ? '包含本段历史和已启用的上游，可能涉及其他项目。'
              : current?.data.memory
                ? '只包含记忆标题和正文。'
                : '只包含本段标题和历史消息。'}
        </small>
      )}
      {question && mode !== 'project' && (
        <label className="handoff-question">
          <input
            type="checkbox"
            checked={includeQuestion}
            disabled={pending}
            onChange={(e) => {
              setIncludeQuestion(e.target.checked)
              reset()
            }}
          />
          附上画布中尚未发送的问题
        </label>
      )}
      <div className="handoff-preview">
        <div className="handoff-line">
          <b>交接内容预览</b>
          <small>{text.length.toLocaleString()} 字符</small>
        </div>
        <textarea
          readOnly
          ref={preview}
          aria-label="交接内容预览"
          rows={8}
          value={text}
          placeholder={
            mode === 'project' && !ids.size
              ? '请勾选要带走的对话或记忆。'
              : mode === 'upstream'
                ? '暂无上游内容。可在对话块中输入问题，或切换交接范围。'
                : '暂无可交接的文字。'
          }
        />
      </div>
      {!inline && !originalId && (
        <small>请核对预览中的敏感内容。这份文字仅供目标对话参考，不会重建原会话和连线。</small>
      )}
      {allowFill && (
        <small className="handoff-destination">
          {source?.conversationId
            ? atOriginal
              ? '将补充到当前原会话。'
              : '目标为打开画布时的 ChatGPT 对话，请确认目标。'
            : '目标为当前 ChatGPT 网页的输入框。'}
          只填入空白草稿，不会自动发送。
        </small>
      )}
      {tab > 0 && !originalId && (
        <button
          type="button"
          className="soft"
          onClick={() =>
            returnToChat().catch(() => setStatus('原标签已关闭，请手动打开目标对话。'))
          }
        >
          返回 ChatGPT 标签页
        </button>
      )}
      {originalId && !atOriginal && (
        <small className="handoff-destination">
          此处无法确认原会话，不会填入当前页。请先复制文本，再打开原会话粘贴。
        </small>
      )}
      {status && (
        <div className="handoff-status" role="status">
          {status}
        </div>
      )}
      <div className="actions">
        <button type="button" disabled={disabled} onClick={download}>
          <Download size={15} />
          下载 Markdown
        </button>
        <button
          type="button"
          disabled={disabled}
          className={allowAttach || allowFill ? 'soft' : 'primary'}
          onClick={copy}
        >
          <Copy size={15} />
          复制文本
        </button>
        {!atOriginal && originalUrl && (
          <button
            type="button"
            className="soft"
            disabled={pending}
            onClick={() => {
              originalChat(originalId)?.catch(() =>
                setStatus('未能打开原链接，请在 ChatGPT 中搜索这段对话。'),
              )
            }}
          >
            打开原会话
          </button>
        )}
        {allowFill && (
          <button type="button" disabled={disabled} className="primary" onClick={fill}>
            <MessageSquareText size={15} />
            填入 ChatGPT 草稿
          </button>
        )}
        {allowAttach && (
          <button type="button" disabled={disabled} className="primary" onClick={attach}>
            <Paperclip size={15} />
            附到当前对话
          </button>
        )}
      </div>
    </div>
  )
}
