import { useEffect } from 'react'
import { ArrowLeft, FileDown, FileUp, Maximize, Minimize, Paperclip, Send } from 'lucide-react'
import { attachContext, returnToChat, toggleFullscreen, useHost, widget } from './host'
import { dialog, focusProject, revealNode, saveCanvas, say, see, view } from './view'
import { flow } from './project'
import { activeRoot } from './storage'
import { owner } from './utils/projectGraph'
import './plugin.css'

export function PluginActions() {
  const { canFullscreen, fullscreen, tab, source, attached } = useHost()
  const active = view((s) => s.active || s.selected)
  useEffect(() => {
    if (!source || see().active || see().modal || see().search) return
    const nodes = flow().nodes.filter((n) => n.data.external?.provider === source.provider)
    const chat =
      source.conversationId &&
      nodes.filter((n) => n.data.external?.conversationId === source.conversationId)
    if (chat && chat.length === 1) {
      revealNode(chat[0].id)
      return
    }
    const matches = new Set(
      nodes
        .filter((n) => source.projectId && n.data.external?.projectId === source.projectId)
        .map(owner),
    )
    if (matches.size === 1) focusProject([...matches][0])
  }, [source])
  const modeTitle = fullscreen ? '收起画布' : '全屏画布'
  return (
    <div className="plugin-actions">
      {tab > 0 && (
        <button
          title="返回 ChatGPT 标签页"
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
        <span>导入项目</span>
      </button>
      <button
        className="prepare"
        title="带回 ChatGPT"
        onClick={() => dialog('handoff', active || activeRoot())}
      >
        <Send size={15} />
        <span>带回 ChatGPT</span>
      </button>
    </div>
  )
}
