import { Check, Link2, LoaderCircle, RefreshCw } from 'lucide-react'
import { checkContext, codexContext } from './codexContext'
import { jumpToCodex } from './desktopJump'
import { desktopSources } from './utils/inheritance'
import { recentDesktopText } from './utils/desktopExcerpt'
import { readBoard } from './project'
import { useState } from 'react'
import { flushSync } from 'react-dom'
import { dialog, names } from './view'

const labels = {
  off: '未启用',
  review: '待审核',
  ready: '已启用',
  disabled: '已停用',
  unavailable: '无法核对',
  conflict: '配置需检查',
}

export function ContextControl() {
  const { supported, opening, phase, checking } = codexContext()
  if (!supported) return null
  const loading = !!opening || checking
  return (
    <button
      className="context-control"
      data-state={phase}
      title={opening ? '按 Esc 取消' : '在 Codex 里继承上下文 · ' + labels[phase]}
      aria-label={'连线继承 · ' + labels[phase]}
      onClick={() => dialog('codexContext')}
    >
      {loading ? <LoaderCircle className="spin" size={14} /> : <Link2 size={15} />}
      <span aria-live="polite">
        {opening
          ? '准备资料…'
          : phase === 'review'
            ? '继承待审核'
            : phase === 'ready'
              ? '自动继承'
              : '连线继承'}
      </span>
    </button>
  )
}

export function ContextSettings({ id }: { id: string }) {
  const { checking, phase, problem, tooLarge } = codexContext()
  const [excerpt] = useState(() =>
    id && tooLarge ? recentDesktopText(desktopSources(readBoard(), id)) : '',
  )
  const start = (skip: boolean, preview?: string) => {
    flushSync(() => dialog(''))
    jumpToCodex(id, skip, preview)
  }
  return (
    <div className="context-settings">
      <div className="context-line" role="status" data-state={phase}>
        {phase === 'ready' ? <Check size={16} /> : <Link2 size={16} />}
        <strong>{checking ? '正在核对…' : labels[phase]}</strong>
        <button onClick={() => void checkContext()} disabled={checking}>
          <RefreshCw size={13} className={checking ? 'spin' : ''} />
          重新检查
        </button>
      </div>
      {!!id && (
        <p className="context-issue">
          {names(id)} · {problem}
        </p>
      )}
      {!!excerpt && phase === 'ready' && (
        <>
          <p>也可以只为这次提问截取长对话的末尾。其余资料保持完整，画布连线不变。</p>
          <details>
            <summary>预览最近片段和其他资料</summary>
            <pre className="preview">{excerpt}</pre>
          </details>
        </>
      )}
      {phase === 'review' && (
        <p className="context-issue">
          在 Codex 的「设置 → Hooks」中找到叙图的 xutu-submit
          脚本，检查后选择信任，再回这里重新检查。 若列表还未更新，请重新打开 Codex 后查看。
        </p>
      )}
      {phase === 'disabled' && <p>Codex 没有启用这个提交钩子，请检查 Hooks 设置和客户端版本。</p>}
      {phase === 'unavailable' && <p>暂时无法读取审核状态。请检查本机 Codex 是否可用。</p>}
      {phase === 'conflict' && (
        <p>配置或脚本与预期不符，已停止自动继承。请检查 hooks.json 和叙图脚本。</p>
      )}
      <p>启用后，双击对话块，在 Codex 原会话直接提问。下一问会附上当前连线允许的资料，只附一次。</p>
      <p>
        待用资料保留在叙图内存中，30 分钟内有效。回到画布或退出叙图即清除。
        断线无法撤回已经进入原会话的内容。
      </p>
      <details open={phase === 'off'}>
        <summary>本机权限和资料范围</summary>
        <p>
          在 Codex 用户级 hooks.json 注册 UserPromptSubmit。每次提问时，Codex 会把输入交给本机脚本。
          脚本不保存问题，只按会话 ID 取回对应资料。你仍需在 Codex 里审核脚本。
        </p>
        <p>单击卡片可预览来源。跨项目只取项目说明和你选中的共享项。可在卡片上暂停继承。</p>
      </details>
      <div className="actions">
        {phase === 'off' ? (
          <button
            className="primary"
            disabled={checking}
            onClick={() => void checkContext('install')}
          >
            安装本机钩子
          </button>
        ) : (
          phase !== 'conflict' && (
            <button
              className="left"
              disabled={checking}
              onClick={() => void checkContext('remove')}
            >
              移除钩子
            </button>
          )
        )}
        {id ? (
          <>
            <button onClick={() => start(true)}>仅打开会话</button>
            {phase === 'ready' && (
              <button className="primary" onClick={() => start(false, excerpt || undefined)}>
                {excerpt ? '使用最近片段' : '重试'}
              </button>
            )}
          </>
        ) : (
          phase !== 'off' && (
            <button className="primary" onClick={() => dialog('')}>
              完成
            </button>
          )
        )}
      </div>
    </div>
  )
}
