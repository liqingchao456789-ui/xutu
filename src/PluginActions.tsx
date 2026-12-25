import { archive, refreshArchive } from './archive'
import { inline } from './inline'
import { useEffect } from 'react'
import { ArrowLeft, FileDown, FileUp, Maximize, Minimize, Paperclip, Send } from 'lucide-react'
import { attachContext, returnToChat, toggleFullscreen, useHost, widget } from './host'
import { closePanel, dialog, focusProject, revealNode, saveCanvas, say, see, view } from './view'
import { flow } from './project'
import { activeRoot } from './storage'
import { owner } from './utils/projectGraph'
import './plugin.css'

export function PluginActions() {
  const { canFullscreen, fullscreen, tab, source, attached } = useHost()
  const matchedCount = archive((s) => (s.match?.matched ? s.match.indexes.length : 0))
  const active = view((s) => s.active || s.selected)
  useEffect(() => {
    if (inline) {
      // A preview or an import prepared for the previous page must not follow
      // the user to a different conversation. Keep unsent canvas notes intact.
      if (!see().modal || see().modal === 'handoff' || see().modal === 'import') closePanel()
      void refreshArchive()
    }
    if (!source || see().active || see().modal || see().search) return
    const nodes = flow().nodes.filter((n) => n.data.external?.provider === source.provider)
    const chat =
      source.conversationId &&
      nodes.filter((n) => n.data.external?.conversationId === source.conversationId)
    if (chat && chat.length === 1) {
      if (see().selected !== chat[0].id) revealNode(chat[0].id)
      return
    }
    const matches = new Set(
      nodes
        .filter((n) => source.projectId && n.data.external?.projectId === source.projectId)
        .map(owner),
    )
    if (matches.size === 1) focusProject([...matches][0])
  }, [source])
  function prepare() {
    const current = source?.conversationId
      ? flow().nodes.filter(
          (n) =>
            n.data.external?.provider === 'chatgpt' &&
            n.data.external?.conversationId === source.conversationId,
        )
      : []
    dialog('handoff', active || (current.length === 1 && current[0].id) || activeRoot())
  }
  const modeTitle = fullscreen ? '收起画布' : '全屏画布'
  return (
    <div className="plugin-actions">
      {(inline || tab > 0) && (
        <button
          title={inline ? '返回 ChatGPT' : '返回 ChatGPT 标签页'}
          onClick={() => returnToChat().catch(() => say('请手动打开 ChatGPT 标签页'))}
        >
          <ArrowLeft size={15} />
          <span>ChatGPT</span>
        </button>
      )}
      {widget && (
        <button className="ephemeral" title="临时画布，关闭前请导出" onClick={saveCanvas}>
          <FileDown size={15} />
          <span>临时画布 · 导出</span>
        </button>
      )}
      {canFullscreen && (
        <button
          title={modeTitle}
          onClick={() => toggleFullscreen().catch(() => say('当前窗口未能切换显示模式'))}
        >
          {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
      )}
      {attached && (
        <button
          className="unpin"
          title="清除已附加的参考内容"
          onClick={() =>
            attachContext('')
              .then(() => say('已移除当前附加内容，已经发送的消息不变'))
              .catch(() => say('宿主未确认移除，请在对话中核对。'))
          }
        >
          <Paperclip size={15} />
          <span>移除附加</span>
        </button>
      )}
      <button title="导入项目" onClick={() => dialog('import')}>
        <FileUp size={15} />
        <span>
          {widget ? '导入项目' : '添加会话'}
          {inline && matchedCount ? ' · ' + matchedCount : ''}
        </span>
      </button>
      <button className="prepare" title="带回 ChatGPT" onClick={prepare}>
        <Send size={15} />
        <span>带回 ChatGPT</span>
      </button>
    </div>
  )
}
