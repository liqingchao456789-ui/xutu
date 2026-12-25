import { inline } from './inline'
import { archive, refreshArchive } from './archive'
import { matchProjectArchive } from './utils/projectArchive'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileJson, Upload } from 'lucide-react'
import { setMapFold } from './folds'
import { isRoot, isMemory } from './utils/projectGraph'
import { decodeBackup, decodeCanvas } from './utils/backup'
import { parseChatExports, parseChats, type ImportedChat } from './utils/importChats'
import { addChats, arrange, emptyProject, readBoard, loadBoard } from './project'
import { addProject, addCanvas, switchProject, dbState } from './storage'
import type { WorkspaceData } from './types/workspace'
import { currentProject } from './host'
import {
  sourceGroups,
  groupKey,
  initialSelection,
  matchingTargets,
  ungrouped,
  planImport,
  applyUpdates,
} from './utils/projectImport'
import './projectImport.css'

const row = { display: 'flex', gap: 8, alignItems: 'center' } as const
const ellipsis = {
  flex: 1,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const
const pageSize = 20

export function ImportPanel({ done }: { done: () => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [paste, setPaste] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [canvas, setCanvas] = useState<ReturnType<typeof decodeCanvas>>()
  const [backup, setBackup] = useState<WorkspaceData>()
  const [chats, setChats] = useState<ImportedChat[]>([])
  const [selected, setSelected] = useState(new Set<number>())
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [target, setTarget] = useState('current')
  const [project, setProject] = useState('')
  const [layout, setLayout] = useState(false)
  const [group, setGroup] = useState('')
  const [matched, setMatched] = useState(false)
  const host = currentProject()
  const { saved, match, busy: archiveBusy, error: archiveError } = archive()
  const [fromArchive, setFromArchive] = useState(false)
  const [reason, setReason] = useState('')
  const interacted = useRef(false)
  const { id: currentId, projects } = dbState()
  const current = projects.find((p) => p.id === currentId)
  const create = target === 'new'
  const pid = create ? undefined : target === 'current' ? currentId : target.slice('id/'.length)
  const groups = useMemo(() => sourceGroups(chats), [chats])
  const source = groups.find((g) => g.key === group)
  const visible = useMemo(
    () => chats.flatMap((c, i) => (!group || groupKey(c) === group ? [i] : [])),
    [chats, group],
  )
  const matches = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    return visible.filter((i) => chats[i].title.toLocaleLowerCase().includes(term))
  }, [query, visible, chats])
  const pages = Math.ceil(matches.length / pageSize)
  const chosen = useMemo(() => chats.filter((_, i) => selected.has(i)), [chats, selected])
  const plan = useMemo(() => planImport(readBoard(), pid, chosen), [pid, chosen])
  const skipCount = chosen.reduce((n, c) => n + c.skipped, 0)
  const changed = plan.added.length + plan.updates.size
  const repeat = !!(plan.updates.size || plan.conflicts || plan.unchanged)
  const currentChat =
    host?.conversationId && chosen.some((c) => c.external?.conversationId === host.conversationId)
  function selectSource(rows: ImportedChat[], key: string, indexes: number[], fromHost = false) {
    const selectedGroup = sourceGroups(rows).find((g) => g.key === key)
    const targets = matchingTargets(
      readBoard(),
      indexes.map((i) => rows[i]),
      selectedGroup,
    )
    const local = targets.length === 1 ? targets[0] : undefined
    const proposed = local
      ? local === currentId
        ? 'current'
        : 'id/' + local
      : targets.length > 1
        ? ''
        : selectedGroup
          ? 'new'
          : 'current'
    setGroup(key)
    setQuery('')
    setPage(0)
    setMatched(fromHost)
    setSelected(new Set(indexes.filter((i) => !rows[i].sourceConflict)))
    setTarget(proposed)
    setProject(selectedGroup?.title || '')
    setLayout(false)
  }
  function loadSaved() {
    if (!saved) return
    setFromArchive(true)
    setFile('本地会话副本')
    setReason(match?.reason || '')
    setChats(saved.rows)
    selectSource(saved.rows, match?.group?.key || '', match?.indexes || [], match?.matched)
  }
  useEffect(() => {
    if (inline && saved && match && !interacted.current && !paste && !file) loadSaved()
  }, [saved, match])
  async function readFiles(files: File[]) {
    if (loading || !files.length) return
    interacted.current = true
    setFromArchive(false)
    setReason('')
    setLoading(true)
    setError('')
    setChats([])
    setSelected(new Set())
    setCanvas(undefined)
    setBackup(undefined)
    setQuery('')
    setPage(0)
    setFile(files.length === 1 ? files[0].name : files.length + ' 个文件')
    setProject('')
    setTarget('current')
    setGroup('')
    setMatched(false)
    try {
      const inputs: unknown[] = []
      for (const f of files) {
        if (/\.zip$/i.test(f.name))
          throw new Error('请先解压 ZIP 文件，再选择其中的 conversations.json。')
        const data = JSON.parse((await f.text()).replace(/^\uFEFF/, ''))
        if (data?.type === 'xutu-canvas' || data?.type === 'xutu-project') {
          if (files.length !== 1) throw new Error('叙图备份请单独导入。')
          if (data.type === 'xutu-canvas') setCanvas(decodeCanvas(data))
          else {
            const saved = decodeBackup(data)
            setBackup(saved)
            setProject(saved.nodes.find((n) => n.id === 'root')!.data.topic)
          }
          return
        }
        inputs.push(
          Array.isArray(data) && /^projects\.json$/i.test(f.name) ? { projects: data } : data,
        )
      }
      if (inline) {
        const result = matchProjectArchive(inputs, host)
        const init = host ? result : initialSelection(result.rows)
        setReason(host ? result.reason : '')
        setChats(result.rows)
        selectSource(result.rows, init.group?.key || '', init.indexes, init.matched)
        return
      }
      const rows = parseChatExports(inputs, host)
      const initial = initialSelection(rows, host)
      setChats(rows)
      selectSource(rows, initial.group?.key || '', initial.indexes, initial.matched)
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? '文件不是有效的 JSON，请检查内容是否完整。'
          : e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : '无法读取文件，请检查权限或重新选择文件。',
      )
    } finally {
      setLoading(false)
    }
  }

  const restore = !paste && backup
  const whole = !paste && canvas
  const ready = paste || whole || backup || chats.length > 0
  const count = paste ? Number(!!body.trim()) : changed
  const enabled =
    !loading &&
    (!!whole ||
      ((restore || (!!target && count > 0)) && (!(restore || create) || !!project.trim())))

  function submit() {
    if (!enabled) return
    try {
      if (whole) addCanvas(whole.data, whole.folded)
      else if (restore) {
        addProject({
          ...restore,
          nodes: restore.nodes.map((n) =>
            n.id === 'root' ? { ...n, data: { ...n.data, topic: project.trim() } } : n,
          ),
        })
      } else {
        const rows = paste
          ? parseChats({ title: title.trim(), messages: [{ role: 'user', content: body }] })
          : chosen
        const currentPlan = planImport(readBoard(), pid, rows)
        if (!currentPlan.added.length && !currentPlan.updates.size) return
        let destination = pid!
        if (create) {
          const next = emptyProject(project.trim())
          if (!paste && source && !source.candidate) {
            next.nodes[0].data.external = { provider: source.provider, projectId: source.id }
          }
          destination = addProject(next)
        } else switchProject(destination)
        setMapFold(destination, false)
        if (currentPlan.updates.size) loadBoard(applyUpdates(readBoard(), currentPlan))
        if (currentPlan.added.length) addChats(currentPlan.added, destination)
        if (create || (layout && (paste || !repeat))) arrange(destination)
      }
      done()
    } catch (e) {
      setError(e instanceof Error ? e.message : '导入失败，请检查文件内容。')
    }
  }

  return (
    <div className="stack import-panel">
      {paste ? (
        <>
          <label className="field">
            会话标题
            <input
              type="text"
              placeholder="留空时取正文开头"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="field">
            粘贴文字
            <textarea
              rows={6}
              value={body}
              placeholder="粘贴的内容会作为一条用户消息保存"
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          <input
            hidden
            multiple
            type="file"
            ref={picker}
            accept=".json,application/json"
            onChange={(e) => {
              const files = Array.from(e.target.files || [])
              e.target.value = ''
              void readFiles(files)
            }}
          />
          <button
            type="button"
            className="soft"
            disabled={loading}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              void readFiles(Array.from(e.dataTransfer.files))
            }}
            onClick={() => picker.current?.click()}
            style={{
              ...row,
              justifyContent: 'center',
              width: '100%',
              border: '1px dashed #b8c3c6',
              padding: file ? '10px 14px' : '23px 14px',
              height: 'auto',
            }}
          >
            {file ? <FileJson size={18} /> : <Upload size={18} />}
            <span style={file ? ellipsis : undefined}>
              {loading ? '正在读取…' : file || '选择或拖入 JSON 文件'}
            </span>
            {file && !loading && <span className="muted">重选</span>}
          </button>
          {inline &&
            !loading &&
            !whole &&
            !restore &&
            (saved || chats.length > 0 || archiveError) && (
              <div className="archive-options">
                {saved && (
                  <div>
                    <span>
                      本地副本 · {saved.rows.length} 段 ·{' '}
                      {new Date(saved.updated).toLocaleDateString()}
                    </span>
                    {!fromArchive && !file && (
                      <button type="button" onClick={loadSaved}>
                        使用副本
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={archiveBusy}
                      onClick={async () => {
                        await refreshArchive(null)
                        if (archive.getState().error) return
                        if (fromArchive) {
                          setChats([])
                          setSelected(new Set())
                          setFile('')
                          setReason('')
                          setFromArchive(false)
                        }
                      }}
                    >
                      清除副本
                    </button>
                  </div>
                )}
                {chats.length > 0 && saved?.rows !== chats && !fromArchive && (
                  <>
                    <p>
                      可选 · 将文件中全部 {chats.length}{' '}
                      段对话的文字（含未勾选项）保存在本机扩展，之后打开画布时自动匹配当前项目。共用浏览器时请勿保存。
                    </p>
                    <button
                      type="button"
                      disabled={archiveBusy}
                      onClick={async () => {
                        await refreshArchive(chats)
                        if (archive.getState().saved?.rows === chats) setFromArchive(true)
                      }}
                    >
                      {saved ? '替换本地会话副本' : '保存副本并自动匹配'}
                    </button>
                  </>
                )}
                {fromArchive && (
                  <p>
                    来自上次保存的导出文件。清除副本会保留已导入画布的对话。需要更新时请重选新文件。
                  </p>
                )}
                {archiveError && <span role="alert">{archiveError}</span>}
              </div>
            )}
          {!ready && !loading && (
            <div className="muted">
              {host?.projectId ? (
                <p>当前项目 · ChatGPT / {host.projectId}</p>
              ) : host?.conversationId ? (
                <p>可按当前 ChatGPT 会话匹配所属项目。</p>
              ) : null}
              请先解压 ChatGPT 导出包。可多选 conversations.json 或分卷文件。有 projects.json
              时可一起选择。叙图备份请单独导入。文件在本地读取。
            </div>
          )}
          {whole && (
            <div className="muted">
              将添加 {whole.data.nodes.filter(isRoot).length} 个项目和 {whole.data.edges.length}{' '}
              条连线，保留它们之间的上下文关系。已有项目不会被覆盖。
            </div>
          )}
          {restore && (
            <div className="muted">
              备份中有 {restore.nodes.filter((n) => !isRoot(n) && !isMemory(n)).length} 段会话、
              {restore.nodes.some(isMemory) && restore.nodes.filter(isMemory).length + ' 条记忆、'}
              {restore.edges.length} 条连线。将恢复为独立项目，保留原有布局。
            </div>
          )}
          {chats.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              {groups.length > 0 && (
                <label className="field">
                  来源项目
                  <select
                    aria-label="来源项目"
                    value={group}
                    onChange={(e) => {
                      const key = e.target.value
                      const g = groups.find((g) => g.key === key)
                      setReason('')
                      selectSource(chats, key, g?.indexes ?? [])
                    }}
                  >
                    <option value="">全部会话 · {chats.length} 段</option>
                    {groups.map((g) => (
                      <option key={g.key} value={g.key}>
                        ChatGPT · {g.candidate ? '待核对 · ' : ''}
                        {g.title} · {g.indexes.length} 段{g.title !== g.id ? ' · ' + g.id : ''}
                      </option>
                    ))}
                    {chats.some((c) => groupKey(c) === ungrouped) && (
                      <option value={ungrouped}>归属未知</option>
                    )}
                  </select>
                </label>
              )}
              {reason && <small>{reason}</small>}
              <div className="muted import-source-note">
                {source?.candidate
                  ? '仅有 gizmo_id，也可能是自定义 GPT。请核对勾选的会话。'
                  : matched
                    ? '已按当前页面匹配项目并勾选会话。可取消不需要的条目。'
                    : source
                      ? '已勾选该组会话。可取消不需要的条目。'
                      : currentChat
                        ? '已勾选当前会话。未确认项目归属，可手动选择更多会话。'
                        : group === ungrouped || !groups.length
                          ? '缺少明确项目归属，请核对会话后手动选择。'
                          : host?.projectId || host?.conversationId
                            ? '未匹配到当前项目。可从文件中选择项目或勾选会话。'
                            : '选择来源项目即可勾选整组会话，也可逐条选择。'}
              </div>
              {chats.length > 1 && (
                <input
                  type="text"
                  aria-label="搜索会话标题"
                  placeholder="搜索会话标题"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value)
                    setPage(0)
                  }}
                />
              )}
              <div style={row}>
                <span className="muted" style={{ flex: 1 }} aria-live="polite">
                  已选 {selected.size} / {visible.length} 段
                </span>
                {chats.length > 1 && (
                  <>
                    <button
                      className="soft"
                      disabled={!matches.length}
                      onClick={() =>
                        setSelected(
                          (s) =>
                            new Set([...s, ...matches.filter((i) => !chats[i].sourceConflict)]),
                        )
                      }
                    >
                      {query.trim() ? '全选匹配项（' + matches.length + '）' : '全选'}
                    </button>
                    <button
                      className="soft"
                      disabled={!selected.size}
                      onClick={() => setSelected(new Set())}
                    >
                      清空选择
                    </button>
                  </>
                )}
              </div>
              <div
                key={group + page + '-' + query}
                style={{
                  maxHeight: 'clamp(92px,18dvh,170px)',
                  overflowY: 'auto',
                  border: '1px solid #dce2e5',
                  borderRadius: 10,
                  padding: 6,
                }}
              >
                {!matches.length && (
                  <div className="muted" style={{ padding: 8 }}>
                    未找到匹配的会话
                  </div>
                )}
                {matches.slice(page * pageSize, (page + 1) * pageSize).map((i) => {
                  const c = chats[i]
                  return (
                    <label
                      key={i}
                      style={{ ...row, padding: '7px 5px', fontSize: 13, cursor: 'pointer' }}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(i)}
                        disabled={c.sourceConflict}
                        onChange={(e) => {
                          const next = new Set(selected)
                          if (e.target.checked) next.add(i)
                          else next.delete(i)
                          setSelected(next)
                        }}
                      />
                      <span style={ellipsis} title={c.title}>
                        {c.title}
                      </span>
                      <span className="muted import-row-status">
                        {c.sourceConflict
                          ? '版本冲突'
                          : plan.states.get(c) === 'append'
                            ? '追加'
                            : plan.states.get(c) === 'unchanged'
                              ? '已导入'
                              : plan.states.get(c) === 'conflict'
                                ? '保留本地'
                                : c.messages.length + ' 条'}
                      </span>
                    </label>
                  )
                })}
              </div>
              {pages > 1 && (
                <div style={{ ...row, justifyContent: 'center' }}>
                  <button className="soft" disabled={!page} onClick={() => setPage(page - 1)}>
                    上一页
                  </button>
                  <span className="muted">
                    {page + 1} / {pages}
                  </span>
                  <button
                    className="soft"
                    disabled={page + 1 >= pages}
                    onClick={() => setPage(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              )}
              <div className="muted">
                仅导入当前分支文字，跳过附件。
                {chats.some((c) => c.sourceConflict) && (
                  <span className="import-note">
                    文件含同一会话的不同版本，已跳过冲突项。请分开导入。
                  </span>
                )}
                {skipCount > 0 && <>已选会话中有 {skipCount} 项将跳过。</>}
              </div>
            </div>
          )}
        </>
      )}
      {ready && !whole && (
        <div className="import-target">
          {!restore && (
            <label className="field">
              导入到
              <select
                aria-label="导入到"
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value)
                  setLayout(false)
                }}
              >
                {!target && (
                  <option value="" disabled>
                    找到多份记录，请指定目标项目
                  </option>
                )}
                <option value="current">当前项目 · {current?.name}</option>
                <option value="new">新建项目</option>
                {projects.map(
                  (p, i) =>
                    p.id !== currentId && (
                      <option key={p.id} value={'id/' + p.id}>
                        {i + 1} · {p.name}
                      </option>
                    ),
                )}
              </select>
            </label>
          )}
          {(restore || create) && (
            <label className="field">
              新项目名称
              <input
                type="text"
                value={project}
                placeholder="输入项目名称"
                onChange={(e) => setProject(e.target.value)}
              />
            </label>
          )}
        </div>
      )}
      {!paste && chats.length > 0 && selected.size > 0 && target && (
        <div className="import-plan" aria-live="polite">
          <strong>
            新增 {plan.added.length} 段 · 追加 {plan.updates.size} 段 · 跳过{' '}
            {plan.unchanged + plan.conflicts} 段
          </strong>
          {plan.conflicts > 0 && (
            <span>{plan.conflicts} 段与本地历史不符或有多份记录，将保留本地版本。</span>
          )}
          {plan.unidentified > 0 && (
            <span>{plan.unidentified} 段缺少有效会话 ID，再次导入可能重复。</span>
          )}
          {repeat && <span>只在目标项目内按来源和会话 ID 匹配，保留原有连线和位置。</span>}
        </div>
      )}
      {ready && !whole && !restore && !create && target && (paste || !repeat) && (
        <label style={row} className="muted">
          <input type="checkbox" checked={layout} onChange={(e) => setLayout(e.target.checked)} />
          导入后自动排列目标项目
        </label>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      <div className="actions">
        <button
          className="soft"
          disabled={loading}
          onClick={() => {
            setPaste(!paste)
            if (!paste) {
              setTarget('current')
              setProject('')
              setLayout(false)
            } else if (chats.length) {
              selectSource(chats, group, [...selected], matched)
            } else if (backup) setProject(backup.nodes.find((n) => n.id === 'root')!.data.topic)
            setError('')
          }}
        >
          {paste ? '改用文件' : '粘贴文字'}
        </button>
        {ready && (
          <button className="primary" disabled={!enabled} onClick={submit}>
            {whole
              ? '添加到画布'
              : restore
                ? '恢复为新项目'
                : count
                  ? '导入 ' + count + ' 段会话'
                  : !paste && selected.size && target
                    ? '没有可更新的会话'
                    : '导入会话'}
          </button>
        )}
      </div>
    </div>
  )
}
