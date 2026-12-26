import { jumpToCodex } from './desktopJump'
import { useEffect, useState } from 'react'
import { ArrowUpRight, Link2, RefreshCw } from 'lucide-react'
import { assistantLink, connectAssistant } from './assistantLink'
import { extension, codexView } from './host'
import { useModel } from './model'
import {
  nativeMode,
  nativeState,
  refreshThread,
  separateNative,
  setNativeMode,
  threadId,
} from './nativeThreads'
import type { ChatNode } from './types/flow'
import { dialog, openChat } from './view'
import './threadBar.css'

export function ThreadBar({ node, empty }: { node: ChatNode; empty: boolean }) {
  const { id } = node
  const ref = threadId(node)
  const { busy, config } = useModel()
  const { online } = assistantLink()
  const row = nativeState((s) => s.rows[id])
  const mode = nativeMode(node)
  const [error, report] = useState('')
  const pending = !!busy || !!row?.pending
  useEffect(() => {
    if (mode === 'live' && online) void refreshThread(id)
  }, [mode, ref, id, online])
  useEffect(() => {
    if (
      (codexView || (extension && config.provider === 'codex')) &&
      !node.data.codexSync &&
      empty &&
      !ref &&
      !busy
    )
      setNativeMode(id, true)
  }, [id, node.data.codexSync, empty, ref, busy, config.provider])
  const text =
    mode === 'live'
      ? !online
        ? '助手未连接'
        : busy === id
          ? '等待回复'
          : row?.pending
            ? '正在同步'
            : row?.conflict
              ? '历史有差异'
              : row?.locked
                ? '原会话正在回复'
                : row?.error
                  ? '同步暂停'
                  : row?.at
                    ? '已同步 · ' +
                      new Date(row.at).toLocaleTimeString('zh-CN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '等待同步'
      : mode === 'start'
        ? '首次发送将新建 Codex 会话'
        : ref
          ? '仅保留本地副本'
          : '本地对话'
  return (
    <div className="thread-strip">
      <div className="thread-tools">
        <span className="thread-title">
          {mode === 'live' && <i className={row?.error || !online ? 'offline' : ''} />}
          {ref && <b>Codex</b>}
          {text}
        </span>
        {ref && (
          <a
            href={'codex://threads/' + encodeURIComponent(ref)}
            title={'在 Codex 中打开原会话 · ' + ref}
            onClick={(e) => {
              if (jumpToCodex(id)) e.preventDefault()
            }}
          >
            打开原会话
            <ArrowUpRight size={13} />
          </a>
        )}
        {mode === 'live' && online && (
          <button
            disabled={pending}
            onClick={() => void refreshThread(id)}
            title="立即同步"
            aria-label="立即同步"
          >
            <RefreshCw size={13} className={row?.pending ? 'spin' : ''} />
            刷新
          </button>
        )}
        {!mode && ref && !online ? (
          <button disabled={pending} onClick={connectAssistant}>
            连接本机
          </button>
        ) : (
          <button disabled={pending} onClick={() => setNativeMode(id, !mode)}>
            {mode === 'live'
              ? '暂停同步'
              : mode === 'start'
                ? '仅在本地继续'
                : ref
                  ? '同步原会话'
                  : '在 Codex 新建并同步'}
          </button>
        )}
        {!ref && empty && (
          <button disabled={pending} onClick={() => dialog('import', 'bind')}>
            <Link2 size={13} />
            绑定已有会话
          </button>
        )}
      </div>
      {(row?.error || error) && (
        <div className="thread-warning" role="status">
          {error || row?.error}
          {row?.conflict && (
            <button
              disabled={pending}
              onClick={async () => {
                try {
                  const created = await separateNative(id)
                  if (created) openChat(created)
                } catch (e) {
                  report((e as Error).message)
                }
              }}
            >
              保留本块，另建同步块
            </button>
          )}
        </div>
      )}
    </div>
  )
}
