import { useExcerpt } from './inline'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Folder, RotateCw, Search } from 'lucide-react'
import { extension, widget } from './host'
import { assistantLink, assistantRequest } from './assistantLink'
import { AssistantPanel } from './AssistantPanel'
import { ImportPanel } from './ImportPanel'
import { TabPicker } from './TabPicker'
import { dbState } from './storage'
import { see, focusProject, resetView, revealNode, say } from './view'
import {
  addSources,
  agentItems,
  webItems,
  type SourceItem,
  type AgentThread,
  type AgentTranscript,
} from './sourceBoard'
import './sources.css'

type Page = { threads: AgentThread[]; nextCursor: string | null }
type Source = 'web' | 'codex' | 'file' | 'excerpt'
type Add = (items: SourceItem[]) => void
function CodexPicker({ onAdd }: { onAdd: Add }) {
  const online = assistantLink((s) => s.online)
  const [rows, setRows] = useState<AgentThread[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [term, search] = useState('')
  const [folder, filter] = useState('')
  const [selected, choose] = useState(new Set<string>())
  const [error, report] = useState('')
  const [busy, wait] = useState('')
  const load = useRef<AbortController | null>(null)
  async function fetchRows(after: string | null = null, all = false) {
    load.current?.abort()
    const ac = new AbortController()
    load.current = ac
    wait('正在读取本机会话列表…')
    report('')
    try {
      const result = await assistantRequest<Page>('/api/codex/list', { cursor: after }, ac.signal)
      const visited = new Set<string>()
      while (all && result.nextCursor && !ac.signal.aborted) {
        if (visited.has(result.nextCursor) || visited.size >= 1000)
          throw Error('分页已中止，请稍后再试。')
        visited.add(result.nextCursor)
        wait('正在列出更多会话 · ' + (rows.length + result.threads.length) + ' 段')
        const page = await assistantRequest<Page>(
          '/api/codex/list',
          { cursor: result.nextCursor },
          ac.signal,
        )
        result.threads.push(...page.threads)
        result.nextCursor = page.nextCursor
      }
      if (ac.signal.aborted) return
      if (!after) {
        choose(new Set())
        filter('')
      }
      setRows((previous) => [
        ...new Map([...(after ? previous : []), ...result.threads].map((t) => [t.id, t])).values(),
      ])
      setCursor(result.nextCursor)
    } catch (e) {
      if (!ac.signal.aborted) report((e as Error).message)
    } finally {
      if (!ac.signal.aborted) wait('')
    }
  }
  useEffect(() => {
    if (online) void fetchRows()
    return () => load.current?.abort()
  }, [online])
  const groups = useMemo(() => {
    const m = new Map<string, AgentThread[]>()
    for (const t of rows) {
      if (!m.has(t.projectId)) m.set(t.projectId, [])
      m.get(t.projectId)!.push(t)
    }
    return [...m.values()]
  }, [rows])
  const matches = groups
    .filter((g) => !folder || g[0].projectId === folder)
    .map((g) =>
      g.filter((t) =>
        (t.projectName + ' ' + t.title)
          .toLocaleLowerCase()
          .includes(term.toLocaleLowerCase().trim()),
      ),
    )
    .filter((g) => g.length)
  function toggle(group: AgentThread[], active: boolean) {
    const next = new Set(selected)
    for (const t of group)
      if (active) next.add(t.id)
      else next.delete(t.id)
    choose(next)
  }
  async function add() {
    const ac = new AbortController()
    load.current = ac
    report('')
    try {
      const ids = [...selected]
      const collected: AgentTranscript[] = []
      for (let i = 0; i < ids.length; i += 20) {
        wait('正在读取所选会话 · ' + i + ' / ' + ids.length)
        const part = ids.slice(i, i + 20)
        const result = await assistantRequest<{ threads: AgentTranscript[] }>(
          '/api/codex/read',
          { ids: part },
          ac.signal,
        )
        if (ac.signal.aborted) return
        if (
          result.threads.length !== part.length ||
          !part.every((id) => result.threads.some((t) => t.id === id))
        )
          throw Error('会话标识不匹配，未添加。')
        collected.push(...result.threads)
      }
      if (!ac.signal.aborted) onAdd(agentItems(collected))
    } catch (e) {
      if (!ac.signal.aborted) report((e as Error).message)
    } finally {
      if (!ac.signal.aborted) wait('')
    }
  }
  if (!online) return <AssistantPanel />
  return (
    <div className="stack source-local">
      <div className="source-filter">
        <Search size={15} />
        <input
          type="search"
          placeholder="搜索已列出的项目或会话"
          aria-label="搜索 Codex 会话"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
        <button
          title="刷新 Codex 会话"
          className="icon"
          disabled={!!busy}
          onClick={() => void fetchRows()}
        >
          <RotateCw size={15} />
        </button>
      </div>
      <select aria-label="Codex 项目" value={folder} onChange={(e) => filter(e.target.value)}>
        <option value="">
          全部项目 · {groups.length} 组，{rows.length} 段
        </option>
        {groups.map(([t, ...rest]) => (
          <option key={t.projectId} value={t.projectId}>
            {t.projectName} · {rest.length + 1} 段
          </option>
        ))}
      </select>
      <div className="source-list">
        {matches.map((g) => (
          <section key={g[0].projectId}>
            <label className="source-heading">
              <input
                type="checkbox"
                disabled={!!busy}
                aria-label={'选择本页项目 ' + g[0].projectName}
                checked={g.every((t) => selected.has(t.id))}
                ref={(n) => {
                  if (n)
                    n.indeterminate =
                      g.some((t) => selected.has(t.id)) && !g.every((t) => selected.has(t.id))
                }}
                onChange={(e) => toggle(g, e.target.checked)}
              />
              <Folder size={15} />
              <b>{g[0].projectName}</b>
              <small>{g.length} 段</small>
            </label>
            {g.map((t) => (
              <label key={t.id} className="source-choice">
                <input
                  type="checkbox"
                  disabled={!!busy}
                  aria-label={t.title}
                  checked={selected.has(t.id)}
                  onChange={(e) => toggle([t], e.target.checked)}
                />
                <span title={t.title}>{t.title}</span>
                <small>
                  {t.updatedAt ? new Date(t.updatedAt * 1000).toLocaleDateString() : ''}
                </small>
              </label>
            ))}
          </section>
        ))}
        {!busy && !matches.length && !error && <p>没有匹配的会话。</p>}
      </div>
      {!!cursor && (
        <div className="source-pages">
          <button className="soft" disabled={!!busy} onClick={() => void fetchRows(cursor)}>
            加载更多会话
          </button>
          <button disabled={!!busy} onClick={() => void fetchRows(cursor, true)}>
            列出全部项目与会话
          </button>
        </div>
      )}
      {busy && <small role="status">{busy}</small>}
      {error && (
        <small role="alert" className="error">
          {error}
        </small>
      )}
      <small>
        按工作目录分组。勾选项目会选中已列出的会话。确认后仅读取所选会话中的用户和助手文字，继续提问不会改写原会话。
      </small>
      <div className="actions">
        <small>已选 {selected.size} 段</small>
        <button className="primary" disabled={!!busy || !selected.size} onClick={add}>
          添加到画布
        </button>
      </div>
    </div>
  )
}

export function Sources({ file = false }: { file?: boolean }) {
  const excerpt = useExcerpt((s) => s.value)
  const [page, open] = useState<Source>(
    see().item === 'excerpt' && excerpt
      ? 'excerpt'
      : file || widget
        ? 'file'
        : extension
          ? 'web'
          : 'codex',
  )
  const [text, edit] = useState(excerpt?.text || '')
  useEffect(
    () => () => {
      if (useExcerpt.getState().value === excerpt) useExcerpt.setState({ value: undefined })
    },
    [excerpt],
  )
  const { projects, id } = dbState()
  const [target, setTarget] = useState('')
  const [error, report] = useState('')
  const names: Record<Source, string> = {
    web: 'ChatGPT 网页',
    codex: 'Codex 会话',
    file: '文件与备份',
    excerpt: '摘录文字',
  }
  const pages: Source[] = extension ? ['web', 'codex', 'file'] : ['codex', 'file']
  if (excerpt) pages.unshift('excerpt')
  function finish() {
    resetView()
    say(widget ? '已导入临时画布，关闭前请导出备份' : '已导入，内容保存在当前浏览器')
  }
  function add(items: SourceItem[]) {
    try {
      const { focus, nodeId, projects, added, updated, skipped } = addSources(items, target)
      if (focus) focusProject(focus)
      else resetView()
      if (nodeId && items.length === 1) revealNode(nodeId)
      say(
        [
          projects && '新建 ' + projects + ' 个项目',
          added && '新增 ' + added + ' 段',
          updated && '更新 ' + updated + ' 段',
          skipped && '保留原记录 ' + skipped + ' 段',
        ]
          .filter(Boolean)
          .join(' · ') || '已定位到项目',
      )
    } catch (e) {
      report((e as Error).message)
    }
  }
  return (
    <div className="stack source-panel">
      {!widget && (
        <div className="modes source-tabs" role="tablist" aria-label="选择来源">
          {pages.map((k) => (
            <button
              type="button"
              key={k}
              role="tab"
              aria-selected={page === k}
              className={page === k ? 'on' : ''}
              onClick={() => {
                open(k)
                report('')
              }}
            >
              {names[k]}
            </button>
          ))}
        </div>
      )}
      {page !== 'file' && (
        <label className="source-target">
          添加到
          <select
            aria-label="添加到项目"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">
              按来源项目分组{page === 'web' ? ' · 归属不明放到当前项目' : ''}
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {id === p.id ? ' · 当前' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <small role="alert" className="error">
          {error}
        </small>
      )}
      {page === 'excerpt' ? (
        excerpt ? (
          <div className="stack">
            <strong>{excerpt.title}</strong>
            <label className="field">
              选中的文字
              <textarea value={text} onChange={(e) => edit(e.target.value)} rows={8} />
            </label>
            <small>只加入这段摘录和当前会话链接。已有对应的对话块时，摘录追加到该块。</small>
            <div className="actions">
              <button
                className="primary"
                disabled={!text.trim()}
                onClick={() => add(webItems([{ ...excerpt, text: text.trim() }]))}
              >
                添加到画布
              </button>
            </div>
          </div>
        ) : (
          <small>摘录已清空，请重新选择文字。</small>
        )
      ) : page === 'file' ? (
        <ImportPanel done={finish} />
      ) : page === 'web' ? (
        <TabPicker onAdd={(items) => add(webItems(items))} />
      ) : (
        <CodexPicker onAdd={add} />
      )}
    </div>
  )
}
