import { Laptop, Unplug } from 'lucide-react'
import { assistantLink, connectAssistant, disconnectAssistant } from './assistantLink'
import { extension } from './host'
export function AssistantPanel({ settings = false }: { settings?: boolean }) {
  const { online, busy, error } = assistantLink()
  if (!extension || (!settings && online)) return null
  return (
    <div className="assistant-pair">
      <div>
        <Laptop size={16} />
        <strong>{online ? '已连接本机助手' : '连接本机助手'}</strong>
        {online && (
          <button type="button" disabled={busy} onClick={disconnectAssistant}>
            <Unplug size={14} />
            断开
          </button>
        )}
      </div>
      {!online && (
        <>
          <p>
            在扩展目录双击「启动叙图助手.command」，再点下方按钮授权。助手只在本机运行，可读取你勾选的
            Codex 会话。绑定后可同步问答，发送时会把问题和启用的上下文写入对应的 Codex 会话。
          </p>
          <button type="button" className="primary" disabled={busy} onClick={connectAssistant}>
            {busy ? '请在授权页确认…' : '连接本机'}
          </button>
        </>
      )}
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
    </div>
  )
}
