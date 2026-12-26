import { useExcerpt } from './inline'
import { nativeMode, nativePrompt } from './nativeThreads'
import { CatalogSources, pendingSources } from './CatalogSources'
import { ContextSettings } from './ContextControl'
import { codexContext } from './codexContext'
import { useDesktopJump } from './desktopJump'
import { AssistantPanel } from './AssistantPanel'
import { assistantLink } from './assistantLink'
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { Rewire, WireActions, WirePicker, Switch } from './Inspect'
import { ProjectSharing } from './ProjectSharing'
import { X, Trash2, ArrowRight, GitBranch, ArrowDownToLine } from 'lucide-react'
import type { TopicEdgeData } from './types/flow'
import { desktopSources, isTransmitting, resolveContext, snapshotSource } from './utils/inheritance'
import { chat, flow, emptyProject, readBoard } from './project'
import { useFlowStore } from './stores/flowStore'
import { useChatStore } from './stores/chatStore'
import { setMapFold } from './folds'
import { isMemory, isRoot } from './utils/projectGraph'
import { MemoryEditor } from './Memory'
import { widget, extension, codexView } from './host'
import { overlay } from './catalog'
import { Handoff } from './Handoff'
import { dbState, addProject, deleteProject, switchProject } from './storage'
import { setConfig, useModel, type Config } from './model'
import {
  dialog,
  backupText,
  modes,
  names,
  remove,
  resetView,
  say,
  view,
  saveCanvas,
  branch,
  projectName,
  nodeById,
  home,
  see,
  show,
  closePanel,
} from './view'
import { Sources } from './Sources'
import { SplitDialog } from './Split'

const close = () => dialog('')
const details = {
  full: '每次提问时重新读取这段会话，以及允许传递的所有上游内容。',
  summary: '只传递这段会话的手写摘要。其他连线使用的同一份摘要也会更新。',
  selected: '只传递勾选的消息，不再沿这条线回溯。',
  snapshot: '固定此刻的会话及上游上下文。之后的改动不会更新这份副本。',
  reference: '只在画布上保留关系，不通过这条线传递内容。',
}
function Edit({ id }: { id: string }) {
  const busy = useModel((s) => s.busy)
  const data = flow().nodes.find((n) => n.id === id)?.data
  const [name, setName] = useState(data?.topic || '')
  const [brief, setBrief] = useState(data?.brief || '')
  const root = !id || isRoot(nodeById(id))
  function submit() {
    if (!name.trim()) return
    if (!id) {
      addProject(emptyProject(name.trim(), brief), false, see().newPoint)
      resetView()
    } else flow().updateNodeData(id, { topic: name.trim(), brief: brief.trim() })
    close()
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <label className="field">
        {root ? '项目名称' : '会话标题'}
        <input
          autoFocus
          value={name}
          type="text"
          maxLength={180}
          onChange={(e) => setName(e.target.value)}
          placeholder={root ? '例如，产品研究' : '为这段会话取个名字'}
        />
      </label>
      <label className="field">
        {root ? '项目说明' : '手写摘要'}
        <textarea
          rows={5}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder={
            root
              ? '写下共同目标、背景和限制，后续会话可沿连线继承。'
              : '可选。用于在画布上快速浏览，或通过摘要连线传给其他会话。'
          }
        />
      </label>
      {root && (
        <div className="muted">
          新会话默认从项目起点出发。点击卡片右侧的 + 可以从该卡片创建分支。
        </div>
      )}
      <div className="actions">
        {id && (
          <button
            type="button"
            className="danger left"
            disabled={!!busy}
            onClick={() => dialog(root ? 'delProject' : 'delete', id)}
          >
            <Trash2 size={15} />
            {root ? '删除项目' : '删除会话'}
          </button>
        )}
        <button type="button" onClick={close}>
          取消
        </button>
        <button className="primary" disabled={!name.trim()}>
          {id ? '保存' : '创建项目'}
        </button>
      </div>
    </form>
  )
}
function Bridges() {
  const edges = useFlowStore((s) => s.edges)
  const projects = dbState((s) => s.projects)
  const wires = edges.filter((e) => home(e.source) !== home(e.target))
  const [query, setQuery] = useState('')
  const label = (id: string) => {
    const p = projects.find((p) => p.id === home(id))
    return (p ? names(p.rootId) : '') + ' / ' + (isRoot(nodeById(id)) ? '项目起点' : names(id))
  }
  const terms = query.toLowerCase().trim().split(/\s+/)
  const filtered = wires.filter((e) => {
    const text = (label(e.source) + ' ' + label(e.target)).toLowerCase()
    return terms.every((t) => text.includes(t))
  })
  return (
    <div className="stack">
      <div className="muted">
        箭头指向接收方。点击连线名称可暂停、断开或更改继承方式。「定位」会展开两端的项目。
      </div>
      <input
        type="text"
        aria-label="查找跨项目连线"
        placeholder="搜索项目名或会话名…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="bridge-list">
        {filtered.map((e) => {
          const mode = e.data?.mode ?? 'full'
          const active = isTransmitting(e, nodeById(e.target), nodeById(e.source))
          const status =
            mode === 'reference'
              ? '仅关联'
              : active
                ? isRoot(nodeById(e.target))
                  ? '项目共享'
                  : modes[mode]
                : '已暂停'
          return (
            <div key={e.id} className="bridge-row">
              <button className="bridge-route" onClick={() => dialog('edge', e.id)}>
                <span>{label(e.source)}</span>
                <span>
                  <ArrowRight size={14} />
                  {label(e.target)}
                </span>
                <small className={active ? 'live' : ''}>{status}</small>
              </button>
              <button
                title="定位到这条连线"
                onClick={() => {
                  setMapFold(home(e.source), false)
                  setMapFold(home(e.target), false)
                  switchProject(home(e.target))
                  closePanel()
                  show({ edgeFocus: e.id })
                }}
              >
                定位
              </button>
            </div>
          )
        })}
        {!filtered.length && <div className="muted">没有匹配的跨项目连线。</div>}
      </div>
    </div>
  )
}
function EdgeForm({ id }: { id: string }) {
  const edge = flow().edges.find((e) => e.id === id)!
  const { source, target } = edge
  const memory = isMemory(nodeById(source))
  const cross = home(source) !== home(target)
  const [mode, setMode] = useState<NonNullable<TopicEdgeData['mode']>>(edge.data?.mode || 'full')
  const [brief, setBrief] = useState(flow().nodes.find((n) => n.id === source)?.data.brief || '')
  const [ids, setIds] = useState<string[]>(edge.data?.messageIds || [])
  const [snapshot, setSnapshot] = useState(
    () => edge.data?.snapshot ?? snapshotSource(readBoard(), source),
  )
  const [enabled, enable] = useState(edge.data?.enabled !== false)
  const pending = useFlowStore((s) =>
    s.nodes.some((n) => n.id === source && n.data.catalog?.pending && n.data.codexSync === 'live'),
  )
  const needsSource =
    pending && (mode === 'selected' || (mode === 'snapshot' && !edge.data?.snapshot))
  useEffect(() => {
    if (!pending && mode === 'snapshot' && !edge.data?.snapshot)
      setSnapshot(snapshotSource(readBoard(), source))
  }, [pending, mode, source, edge.data?.snapshot])
  const messages = chat()
    .getMessages(source)
    .filter((m) => m.role !== 'system')
  function save() {
    const data: TopicEdgeData = { mode, label: '', enabled }
    if (mode === 'selected') data.messageIds = ids
    if (mode === 'summary') flow().updateNodeData(source, { brief: brief.trim() })
    if (mode === 'snapshot') data.snapshot = snapshot
    flow().setEdges(flow().edges.map((e) => (e.id === id ? { ...e, data } : e)))
    close()
    say('已更新，下次提问生效')
  }
  return (
    <div className="stack">
      <div className="edge-names">
        <b>
          {cross && <small>{projectName(source)}</small>}
          {names(source)}
        </b>
        <ArrowRight size={17} />
        <b>
          {cross && <small>{projectName(target)}</small>}
          {names(target)}
        </b>
      </div>
      <div className="modes">
        {(Object.keys(modes) as (keyof typeof modes)[])
          .filter(
            (k) => !(memory || isRoot(nodeById(source))) || !['selected', 'summary'].includes(k),
          )
          .map((k) => (
            <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
              {modes[k]}
            </button>
          ))}
      </div>
      <div className="muted">
        {memory && mode === 'full'
          ? '每次提问读取记忆块的最新标题和正文。原会话和出处不会随这条线传递。'
          : memory && mode === 'snapshot'
            ? '固定这条记忆当前的标题和正文。以后编辑记忆时，这份快照保持不变。'
            : details[mode]}
      </div>
      {mode !== 'reference' && (
        <div className="isolate">
          沿这条连线继承
          <Switch label="沿这条连线继承" checked={enabled} toggle={() => enable(!enabled)} />
        </div>
      )}
      {mode === 'summary' && (
        <textarea
          rows={4}
          placeholder="填写需要传递的要点"
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
        />
      )}
      {needsSource && <CatalogSources ids={[source]} />}
      {mode === 'selected' && !needsSource && (
        <div className="picklist">
          {!messages.length && <p>这段会话还没有消息。</p>}
          {messages.map((m) => (
            <label key={m.id}>
              <input
                type="checkbox"
                checked={ids.includes(m.id)}
                onChange={(e) =>
                  setIds(e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id))
                }
              />
              <span>
                <b>{m.role === 'user' ? '我' : 'AI'}</b>　{m.content}
              </span>
            </label>
          ))}
        </div>
      )}
      {mode === 'snapshot' && !needsSource && (
        <>
          <pre className="preview">{snapshot}</pre>
          {snapshot && (
            <button
              className="soft"
              onClick={() => setSnapshot(snapshotSource(readBoard(), source))}
            >
              刷新为当前内容
            </button>
          )}
        </>
      )}
      <p className="muted">
        设置只对这条线生效。其他路径仍可传入同一来源，全文优先。已保存的快照不会随之更新。
      </p>
      <WireActions id={id} />
      <div className="actions">
        <button onClick={close}>取消</button>
        <button
          className="primary"
          onClick={save}
          disabled={
            needsSource ||
            (mode === 'summary' && !brief.trim()) ||
            (mode === 'selected' && !ids.length)
          }
        >
          保存
        </button>
      </div>
    </div>
  )
}
function Preview({ id }: { id: string }) {
  const ready = codexContext((s) => s.supported && s.phase === 'ready')
  const direct = useDesktopJump(id) && ready
  const draft = view((s) => s.drafts[id]?.trim())
  const { nodes, edges } = useFlowStore()
  const conversations = useChatStore((s) => s.conversations)
  const provider = useModel((s) => s.config.provider)
  const result = resolveContext({ nodes, edges, conversations }, id)
  const waiting = pendingSources(nodes, result.sources)
  if (waiting.length)
    return (
      <div className="stack">
        <CatalogSources ids={waiting} />
        <button onClick={() => dialog('sources', id)}>管理来源</button>
      </div>
    )
  const sources = result.sources.filter((s) => s.content.trim())
  const mode = nativeMode(nodes.find((n) => n.id === id))
  if (direct && (!draft || !view.getState().active)) {
    const refs = desktopSources({ nodes, edges, conversations }, id).filter((s) => s.text)
    return (
      <div className="stack">
        <div className="muted">
          {refs.length
            ? '双击后，下一次在 Codex 原会话提问时将附上这些资料。打开前会核对完整共享的会话。'
            : '当前没有需要附加的连线资料。打开原会话后可直接提问。'}
        </div>
        {refs.length > 0 && (
          <div className="prompt">
            <section>
              <b>连线背景 · {refs.length} 个来源</b>
              <pre>{refs.map((s) => s.text).join('\n\n')}</pre>
            </section>
          </div>
        )}
        <div className="actions">
          <button onClick={() => dialog('sources', id)}>管理来源</button>
          <button className="primary" onClick={close}>
            关闭
          </button>
        </div>
      </div>
    )
  }
  if (mode)
    return (
      <div className="stack">
        <div className="muted">
          {mode === 'live'
            ? 'Codex 会沿用原会话的历史。本轮只会追加以下问题和引用。'
            : '将新建 Codex 会话，画布上已有的文字会作为参考附在第一问里。'}
          发送后，调整连线不会撤回已经保存的引用内容。
        </div>
        <div className="prompt">
          <section>
            <b>发送到 Codex · {sources.length} 个上游来源</b>
            <pre>
              {nativePrompt({ nodes, edges, conversations }, id, draft || '（尚未输入问题）')}
            </pre>
          </section>
        </div>
        <div className="actions">
          <button onClick={() => dialog('sources', id)}>管理来源</button>
          <button className="primary" onClick={close}>
            关闭
          </button>
        </div>
      </div>
    )
  const messages = result.messages
  if (draft) messages.push({ role: 'user', content: draft })
  return (
    <div className="stack">
      <div className="muted">
        包含 {sources.length} 个上游来源、本段历史和当前草稿，共{' '}
        {messages.reduce((n, m) => n + m.content.length, 0).toLocaleString()}{' '}
        个字符。断开连线不会抹去已写入本段历史的内容。
      </div>
      {provider === 'notes' && (
        <small>当前使用本地笔记，不会发送给模型。以下是切换到 AI 对话后可用的内容。</small>
      )}
      {provider === 'codex' && <small>Codex 会把这些消息作为一段结构化的对话文本读取。</small>}
      <div className="prompt">
        {messages.map((m, i) => (
          <section key={i}>
            <b>{{ system: '系统', user: '用户', assistant: '助手' }[m.role]}</b>
            <pre>{m.content}</pre>
          </section>
        ))}
      </div>
      <div className="actions">
        <button onClick={() => dialog('sources', id)}>管理来源</button>
        <button className="primary" onClick={close}>
          关闭
        </button>
      </div>
    </div>
  )
}
function Settings() {
  const { config, codex } = useModel()
  const linked = assistantLink((s) => s.online)
  const [p, set] = useState<Config>(config)
  const patch = (c: Partial<Config>) => set({ ...p, ...c })
  const api = p.provider === 'compatible'
  const cli = p.provider === 'codex'
  const notes = p.provider === 'notes'
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (api) {
          try {
            const u = new URL(p.endpoint)
            if (
              u.search ||
              u.hash ||
              u.username ||
              u.password ||
              !(
                u.protocol === 'https:' ||
                (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
              )
            )
              throw Error()
          } catch {
            say('请填入不含密钥的 HTTPS 地址，本机也可用 HTTP')
            return
          }
        }
        setConfig({
          ...p,
          model: p.model.trim(),
          apiKey: api ? p.apiKey.trim() : '',
          endpoint: p.endpoint.trim(),
        })
        close()
        say(notes ? '已切换到本地笔记' : '已保存，下次发送时使用所选模型')
      }}
    >
      <div className="modes">
        {(['notes', 'codex', 'compatible'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={p.provider === k ? 'on' : ''}
            onClick={() =>
              patch({
                provider: k,
                model: config.provider === k ? config.model : '',
                apiKey:
                  k === 'compatible' && p.endpoint.trim() === config.endpoint.trim()
                    ? config.apiKey
                    : '',
              })
            }
          >
            {{ notes: '本地笔记', codex: 'Codex', compatible: '兼容 API' }[k]}
          </button>
        ))}
      </div>
      <AssistantPanel settings />
      {notes && (
        <div className="muted">
          只在浏览器里记录文字，不请求模型。可以先导入对话、整理分支、预览上下文，随后随时切换到 AI
          对话。
        </div>
      )}
      {cli && (!extension || linked) && (
        <div className={codex ? 'muted' : 'error'}>
          {codex
            ? '已检测到兼容的本机 Codex CLI。沿用 CLI 的登录状态，发送时会将问题和上下文交给 Codex，并消耗账号额度。不会读取 ChatGPT 网页历史。'
            : '本机未检测到兼容的 Codex CLI。可切换至兼容 API。'}
        </div>
      )}
      {api && (
        <label className="field">
          OpenAI 兼容接口地址
          <input
            required
            type="url"
            value={p.endpoint}
            onChange={(e) => patch({ endpoint: e.target.value, apiKey: '' })}
          />
        </label>
      )}
      {api && (
        <label className="field">
          API Key
          <input
            type="password"
            autoComplete="off"
            value={p.apiKey}
            placeholder="仅本次打开有效，本地模型可留空"
            onChange={(e) => patch({ apiKey: e.target.value })}
          />
        </label>
      )}
      {!notes && (
        <label className="field">
          模型名称
          <input
            type="text"
            required={api}
            value={p.model}
            placeholder={api ? '请填写服务商提供的模型 ID' : '可选，留空使用默认模型'}
            onChange={(e) => patch({ model: e.target.value })}
          />
        </label>
      )}
      {api && (
        <div className="muted">
          发送时会将所选上下文交给该接口。密钥只保存在本页内存，刷新后需重新填写。支持本机接口，如
          http://127.0.0.1:11434/v1。
        </div>
      )}
      <div className="actions">
        <button type="button" onClick={close}>
          取消
        </button>
        <button
          disabled={(cli && !codex) || (api && !p.model.trim()) || (!notes && !linked)}
          className="primary"
        >
          保存设置
        </button>
      </div>
    </form>
  )
}
function Help() {
  return (
    <div className="stack help">
      {overlay && (
        <>
          <b>在 Codex 和画布之间切换</b>
          <div>
            点「画布」定位正在聊的会话。单击卡片看关联，双击已关联的卡片直接进入对应的 Codex
            原会话。也可以单击后点「返回 Codex」。跳转本身不会发送消息。
          </div>
          <div>
            顶栏「连线继承」默认关闭。安装本机钩子并在 Codex 设置的 Hooks
            页面审核后，双击卡片，在原会话直接提问即可。 连线资料仅为下一问准备一次，30
            分钟有效。重新打开画布会取消待用资料，无法撤回原会话中已有的内容。
          </div>
        </>
      )}
      <b>从项目开始</b>
      {codexView ? (
        <div>
          画布会自动发现本机 Codex 项目和会话。按 ⌘K 搜索标题，或点「定位新会话」找到刚加入的块。
          {overlay &&
            '单击卡片后选「整理消息」可摘录记忆、切分会话。未启用连线继承时仍可用「画布内聊」。'}
        </div>
      ) : (
        <div>
          {extension &&
            '点「添加已有会话」可直接选择已打开的 ChatGPT 标签页。需要正文时，请在原网页选中文字，右键选择「将选中文字加入叙图」。连接本机后，也可以按项目选择 Codex 会话，双击卡片直接提问。'}
          选择「导入对话或项目」，可同时读入多个解压后的 ChatGPT
          会话文件。有可靠的项目归属时可按组导入。再次导入到同一项目时，只追加可核对的新消息，保留现有布局和连线。右键「带回
          ChatGPT」可预览或复制选中的参考内容，不会自动改变账号里的原会话。
        </div>
      )}
      <div>
        在画布上点项目卡或目录里的项目名，展开或折叠这组对话。点小箭头可单独收起一侧。右上角显示当前项目和数量，点开可定位、新建或编辑项目。聊天时点项目名只展开或折叠目录。
      </div>
      <div>
        项目起点记录共同背景。「新会话」会从这里开始。在画布内聊天时，点「返回画布」或按 Esc
        回到原位置。按 ⌘ K 或 Ctrl K 搜索。
      </div>
      {codexView && (
        <>
          <b>自动靠拢和视图书签</b>
          <div>
            收起项目后，周围的项目会靠拢，重新展开时自动让出位置。要保持各项目的位置固定，在右下角「整理选项」里关闭「折叠时自动靠拢」。在顶部「切换界面」里可以开启「减少动效」。
          </div>
          <div>
            按 B
            打开「视图书签」，可将展开的项目、当前位置和缩放保存在本机。右键项目选「只展开此项目」，临时收起其他项目。点「返回上个视图」即可恢复。
          </div>
        </>
      )}
      <b>整理画布</b>
      <div>
        右下角点「整理画布」按项目和上下游排列，旁边的箭头可以只整理当前项目。右键项目也能单独整理。连线和正文保持不变。点「撤销」或用整理菜单恢复上次的位置。
      </div>
      <b>跨项目连线</b>
      <div>
        把项目卡右侧的 ＋
        拖到另一张项目卡，或右键「连接项目」选择前后。默认共享项目名和说明，可额外勾选会话或记忆。只有直接接收的项目能沿这条线取用。点连线可更改共享内容、暂停或调转方向。把第三张项目卡拖到项目连线上就能插入。
      </div>
      <div>
        所有项目都在同一张画布上。把一个会话右侧的 ＋
        拖到另一项目的会话，即可传递允许引用的上游内容。单击接收方查看来源。来源项目的说明仅作为引用。点击左上角的跨项目连线数量可集中查看和定位。收起项目不会停止传递，要暂停请点连线或关闭来源开关。
      </div>
      <b>从对话摘录独立记忆</b>
      <div>
        在一条消息内选中文字，拖到输入框上的「存为记忆」区域，也可以直接点它。或右键画布新建记忆块。拖动记忆右侧的
        ＋
        到任意项目的会话，仅传递这条记忆的标题与正文。双击编辑。单击后可回到出处。原文变化不会改写摘录。
      </div>
      <b>聚焦关联</b>
      <div>
        选中对话或记忆后按
        F，也可右键选「聚焦关联」。沿连线查看上下游，虚线表示暂停或仅关联。聚焦只改变画布显示。退出聚焦可恢复之前的缩放、位置和折叠状态。
      </div>
      <b>右键新建与项目折叠</b>
      <div>
        右键画布空白处或目录里的项目名，可新建项目或对话。右键已有对话，选「从这里创建分支」就能接着聊。目录和画布起点旁的箭头各自控制折叠，收起不影响上下文。
      </div>
      <b>把一段对话切成多块</b>
      <div>
        有两条以上消息时，点对话顶部的「切分」，或移动到消息上点「从这里切分」。可以同时选择多个切点，给每个新块命名。切分后按原顺序连接，草稿随最后一块。未继续编辑时，可在本页撤销最近一次切分。
      </div>
      <b>分支与汇合</b>
      <div>
        点击卡片右侧的 ＋ 新建分支。从 A 右边的 ＋ 拖到 B，或从 B 左边的圆点拖到 A，都能让 B 继承
        A。按住 Shift 逐个点击卡片后，可合并到新会话。
      </div>
      <b>拖到连线上插入</b>
      <div>
        将 B 的卡片主体拖到 A → C 的动态全文连线上，看到「松开插入」后松手。B 继承 A，C 继承 B
        及其上游。其他连线会保留，已有回答不变。点「撤销插入」可恢复连线和位置。按住 Option 或 Alt
        拖动只移动卡片。
      </div>
      <b>控制每次提问的上下文</b>
      <div>
        点击连线更改继承方式。默认动态读取上游，公共来源去重。点「预览」核对消息。太长时可以改用摘要或只选择部分消息。
      </div>
      <b>连接已有对话</b>
      <div>
        选中会话 B，将 A「接到前面」可使 B 读取 A，选择「接到后面」则让 A 读取
        B。点击动态全文连线，还能在中间插入已有会话或调转方向。关掉自动继承后，这段会话只读取自己的历史。重新打开时沿用原来的设置。关闭前收到的回答和已经生成的快照不会被改写。
      </div>
      <b>保存和迁移</b>
      <div>
        {widget
          ? '这是临时画布，退出前请导出备份。'
          : overlay
            ? '画布和视图书签保存在这台 Mac 上。书签单独保存，不随画布备份导出。'
            : '项目保存在当前浏览器的本地数据库。'}
        「导出整个画布」包含所有项目及跨项目连线。「导出项目备份」仅保留当前项目和内部连线。请在换浏览器、清除网站数据前导出备份。
        {!widget && '模型设置里可以选择本地笔记、Codex 或兼容接口。'}
      </div>
      <div className="muted">
        叙图 1.17.0 · 基于{' '}
        <a href="https://github.com/caudal-labs/caudalflow" rel="noreferrer" target="_blank">
          CaudalFlow
        </a>{' '}
        修改，保留 MIT 许可。
      </div>
    </div>
  )
}
export function Dialogs() {
  const { modal, item, linkTarget } = view()
  const edge = useFlowStore((s) =>
    modal === 'edge' || modal === 'insert' ? s.edges.find((e) => e.id === item) : undefined,
  )
  const projects = edge && isRoot(nodeById(edge.target))
  const pickingProjects = (modal === 'sources' || modal === 'after') && isRoot(nodeById(item))
  const excerpt = useExcerpt((s) => s.value)
  useEffect(() => {
    if (excerpt) dialog('import', 'excerpt')
  }, [excerpt])
  const ref = useRef<HTMLDialogElement>(null)
  const busy = useModel((s) => s.busy)
  const storageFault = dbState((s) => s.error)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    element.showModal()
    // Release the browser's modal interaction lock before the overlay exits.
    return () => {
      if (element.open) element.close()
    }
  }, [!!modal])
  if (!modal) return null
  const titles = {
    handoff: '带回 ChatGPT',
    copyBackup: '复制画布备份',
    memory: item ? '编辑记忆' : '新建记忆块',
    bridges: '跨项目连线',
    split: '切分对话',
    insert: projects ? '插入已有项目' : '插入已有会话',
    reverse: '调转连接方向',
    after: pickingProjects ? '连接项目' : '接到后面',
    new: '新建项目',
    edit: isRoot(nodeById(item)) ? '编辑项目' : '编辑会话',
    model: '模型设置',
    projectLink: '设置项目共享',
    edge: projects ? '项目共享' : '上下文继承',
    sources: pickingProjects ? '连接项目' : '接到前面',
    import: item === 'bind' ? '绑定已有会话' : widget ? '导入对话或项目' : '添加已有会话',
    preview: '上下文预览',
    codexContext: '在 Codex 里继承上下文',
    delete: isMemory(nodeById(item)) ? '删除记忆' : '删除会话',
    delProject: '删除项目',
    help: '如何使用叙图',
  }
  const project = modal === 'delProject'
  return (
    <dialog
      className={modal === 'split' ? 'modal split-dialog' : 'modal'}
      ref={ref}
      aria-label={titles[modal]}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet" key={modal + item}>
        <div className="sheet-head">
          <h2>{titles[modal]}</h2>
          <button className="icon" onClick={close} title="关闭">
            <X size={19} />
          </button>
        </div>
        {(modal === 'edit' || modal === 'new') && <Edit id={item} />}
        {modal === 'memory' && <MemoryEditor id={item} />}
        {modal === 'handoff' && <Handoff id={item} />}
        {modal === 'copyBackup' && (
          <label className="field">
            当前窗口不支持直接下载。复制下方 JSON 并保存为 .json
            文件，之后可在叙图导入。备份包含明文消息，请妥善保管。
            <textarea
              readOnly
              rows={10}
              onFocus={(e) => e.currentTarget.select()}
              value={backupText(item === 'all')}
            />
          </label>
        )}
        {modal === 'edit' && (
          <button className="soft full" onClick={() => branch([item])}>
            <GitBranch size={16} />
            从这里新建会话
          </button>
        )}
        {modal === 'import' && <Sources file={item === 'file'} />}
        {modal === 'split' && <SplitDialog initialMessage={item} />}
        {modal === 'bridges' && <Bridges />}
        {modal === 'projectLink' && <ProjectSharing source={item} target={linkTarget} />}
        {modal === 'edge' &&
          (projects ? (
            <ProjectSharing source={edge.source} target={edge.target} edge={edge} />
          ) : (
            <EdgeForm id={item} />
          ))}
        {modal === 'help' && <Help />}
        {modal === 'preview' && <Preview id={item} />}
        {modal === 'codexContext' && <ContextSettings id={item} />}
        {(modal === 'sources' || modal === 'after') && (
          <WirePicker id={item} after={modal === 'after'} />
        )}
        {(modal === 'insert' || modal === 'reverse') && (
          <Rewire id={item} reverse={modal === 'reverse'} />
        )}
        {modal === 'model' && <Settings />}
        {(modal === 'delete' || project) && (
          <div className="stack">
            <div>
              确定删除「{names(item)}」
              {project
                ? '及全部会话和记忆？相关跨项目连线也会断开，其他项目的内容将保留。'
                : isMemory(nodeById(item))
                  ? '和它的连线？原会话和已经生成的回复将保留。'
                  : '和它的连线？其他会话将保留。'}
              此操作无法撤销。
            </div>
            <div className="actions">
              <button className="left" onClick={saveCanvas}>
                <ArrowDownToLine size={16} />
                先备份整个画布
              </button>
              <button onClick={close}>取消</button>
              <button
                className="destructive"
                disabled={!!busy || !!storageFault}
                onClick={() => {
                  if (project) {
                    deleteProject(home(item))
                    resetView()
                  } else remove(item)
                }}
              >
                确认删除
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  )
}
