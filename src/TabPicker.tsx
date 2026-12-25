import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, Folder, Link2, MessageSquare, Pencil, RotateCw } from 'lucide-react'
import { currentProject } from './host'
import {
  groupWebItems,
  openWebItems,
  preselected,
  queryWebTabs,
  webKey,
  webLink,
  type WebItem,
} from './utils/openTabs'
import './tabPicker.css'

type Edit = { title?: string; text?: string }

function edited(item: WebItem, change?: Edit): WebItem {
  const text = change?.text?.trim()
  return {
    ...item,
    title: change?.title?.trim() || item.title,
    ...(item.conversationId && text ? { text } : {}),
  }
}

function ItemFields({
  item,
  change,
  set,
}: {
  item: WebItem
  change?: Edit
  set: (edit: Edit) => void
}) {
  return (
    <div className="web-fields">
      <label>
        {item.conversationId ? '会话标题' : '项目名称'}
        <input
          type="text"
          maxLength={150}
          value={change?.title ?? item.title}
          onChange={(e) => set({ ...change, title: e.target.value })}
        />
      </label>
      {item.conversationId && (
        <label>
          补充正文（可选）
          <textarea
            rows={3}
            placeholder="粘贴希望此块记住的对话片段"
            value={change?.text || ''}
            onChange={(e) => set({ ...change, text: e.target.value })}
          />
        </label>
      )}
    </div>
  )
}

export function TabPicker({
  onAdd,
  single = false,
}: {
  onAdd: (items: WebItem[]) => void
  single?: boolean
}) {
  const [host] = useState(currentProject)
  const [items, setItems] = useState<WebItem[]>([])
  const [chosen, choose] = useState(new Set<string>())
  const [query, search] = useState('')
  const [editing, edit] = useState('')
  const [changes, update] = useState<Record<string, Edit>>({})
  const [revision, refresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [notice, notify] = useState('')
  const [manual, switchManual] = useState(false)
  const [link, setLink] = useState('')
  const [linkFields, setLinkFields] = useState<Edit>({})
  const parsed = webLink(link)
  const groups = useMemo(
    () => groupWebItems(single ? items.filter((i) => i.conversationId) : items, query),
    [items, query, single],
  )
  const selected = manual
    ? parsed
      ? [edited(parsed, linkFields)]
      : []
    : items.filter((i) => chosen.has(webKey(i))).map((i) => edited(i, changes[webKey(i)]))

  useEffect(() => {
    let active = true
    setLoading(true)
    notify('')
    const browser = (
      globalThis as typeof globalThis & { chrome?: Parameters<typeof queryWebTabs>[0] }
    ).chrome
    async function load() {
      let next: WebItem[]
      try {
        next = openWebItems(await queryWebTabs(browser), host)
      } catch {
        next = openWebItems([], host)
        if (active) notify('无法列出标签页。请检查扩展对 chatgpt.com 的访问权限，或粘贴链接。')
      }
      if (!active) return
      setItems(next)
      choose((prev) =>
        revision
          ? new Set(next.map(webKey).filter((k) => prev.has(k)))
          : single
            ? new Set(
                next
                  .filter((i) => i.conversationId && i.conversationId === host?.conversationId)
                  .map(webKey),
              )
            : preselected(next, host),
      )
      setLoading(false)
    }
    void load()
    return () => {
      active = false
    }
  }, [revision, host, single])

  function toggle(rows: WebItem[], check: boolean) {
    choose((previous) => {
      const next = single ? new Set<string>() : new Set(previous)
      for (const row of rows) {
        const key = webKey(row)
        if (check) next.add(key)
        else next.delete(key)
      }
      return next
    })
    if (!check && rows.some((i) => webKey(i) === editing)) edit('')
  }
  return (
    <div className="stack web-picker">
      <div className="web-toolbar">
        {manual ? (
          <button type="button" onClick={() => switchManual(false)}>
            <ChevronLeft size={15} />
            已打开的标签页
          </button>
        ) : (
          <>
            <b>已打开的标签页</b>
            <button
              type="button"
              className="icon"
              disabled={loading}
              title="刷新标签页"
              aria-label="刷新标签页"
              onClick={() => refresh((n) => n + 1)}
            >
              <RotateCw size={14} />
            </button>
            <button type="button" className="web-link" onClick={() => switchManual(true)}>
              <Link2 size={15} />
              粘贴链接
            </button>
          </>
        )}
      </div>
      {manual ? (
        <>
          <label className="field">
            ChatGPT 项目或会话链接
            <input
              type="url"
              value={link}
              placeholder="https://chatgpt.com/c/…"
              autoComplete="off"
              onChange={(e) => {
                setLink(e.target.value)
                setLinkFields({})
              }}
            />
          </label>
          {link.trim() && !parsed && (
            <small role="alert">
              请粘贴 chatgpt.com 上的项目页或会话原网址。分享链接暂不支持。
            </small>
          )}
          {parsed && <ItemFields item={parsed} change={linkFields} set={setLinkFields} />}
        </>
      ) : (
        <>
          {notice && <small role="status">{notice}</small>}
          {loading ? (
            <small role="status">正在查找 ChatGPT 标签页…</small>
          ) : items.length ? (
            <>
              <input
                type="text"
                placeholder="搜索项目或会话标题"
                aria-label="搜索项目或会话标题"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="web-scroll" role="group" aria-label="打开的 ChatGPT 项目和会话">
                {!groups.length && <small>没有匹配的标题。</small>}
                {groups.map((group) => {
                  const all = group.items.every((i) => chosen.has(webKey(i)))
                  return (
                    <section key={group.id} className="web-group">
                      <div className="web-label">
                        <span title={group.title}>
                          {group.items.some((item) => !item.conversationId)
                            ? '项目与已打开的会话'
                            : group.title}
                        </span>
                        {!single && group.items.length > 1 && (
                          <button type="button" onClick={() => toggle(group.items, !all)}>
                            {all ? '取消全选' : query.trim() ? '全选匹配项' : '全选此组'}
                          </button>
                        )}
                      </div>
                      {group.items.map((item) => {
                        const key = webKey(item)
                        const current = host && webKey(host) === key
                        const label = changes[key]?.title?.trim() || item.title
                        const Icon = item.conversationId ? MessageSquare : Folder
                        return (
                          <div key={key}>
                            <div className="web-row">
                              <label>
                                <input
                                  type="checkbox"
                                  checked={chosen.has(key)}
                                  aria-label={label}
                                  onChange={(e) => toggle([item], e.target.checked)}
                                />
                                <Icon size={14} />
                                <span title={label}>{label}</span>
                                {!item.conversationId && <small>项目</small>}
                                {current && <small className="web-current">当前页</small>}
                                {changes[key]?.text?.trim() && <small>含正文</small>}
                              </label>
                              <button
                                type="button"
                                className="icon"
                                aria-expanded={editing === key}
                                aria-label={'编辑「' + label + '」'}
                                title={item.conversationId ? '编辑标题或粘贴正文' : '编辑项目名称'}
                                onClick={() => {
                                  if (editing === key) edit('')
                                  else {
                                    toggle([item], true)
                                    edit(key)
                                  }
                                }}
                              >
                                <Pencil size={13} />
                              </button>
                            </div>
                            {editing === key && (
                              <ItemFields
                                item={item}
                                change={changes[key]}
                                set={(change) => update({ ...changes, [key]: change })}
                              />
                            )}
                          </div>
                        )
                      })}
                    </section>
                  )
                })}
              </div>
            </>
          ) : (
            !notice && (
              <small>还没有打开的 ChatGPT 项目或会话。打开后点刷新，或直接粘贴链接。</small>
            )
          )}
        </>
      )}
      <small>
        仅添加标题和链接，不会读取网页正文。
        {manual ? '可手动粘贴对话片段。' : '点铅笔可粘贴对话片段。'}
      </small>
      <div className="actions">
        {!manual && (
          <div className="web-toolbar left">
            <small>已选 {selected.length} 项</small>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  choose(new Set())
                  edit('')
                }}
              >
                清空选择
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className="primary"
          disabled={
            (!manual && loading) || !selected.length || (single && !selected[0]?.conversationId)
          }
          onClick={() => onAdd(selected)}
        >
          {single ? '绑定到此块' : '添加到画布'}
        </button>
      </div>
    </div>
  )
}
