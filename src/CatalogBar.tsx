import { ArrowLeft, Pause, Play, RefreshCw, LocateFixed } from 'lucide-react'
import { catalog, discover, locateNew, recoverCatalog, toggleDiscovery } from './catalog'
import { codexView } from './host'
import { useModel } from './model'
import { view } from './view'
import './catalog.css'

type Overlay = { webkit?: { messageHandlers?: { xutu?: { postMessage: (text: string) => void } } } }
export function CatalogBar() {
  const { enabled, at, busy, error, projects, threads, hidden, recentOnly, latest } = catalog()
  const locked = useModel((s) => !!s.busy)
  const active = view((s) => s.active)
  const host = (window as Overlay).webkit?.messageHandlers?.xutu
  if (!codexView && !enabled && !at) return null
  return (
    <section className="catalog-bar" aria-label="Codex 会话目录">
      {host && (
        <button className="native-back" onClick={() => host.postMessage('close')}>
          <ArrowLeft size={15} />
          返回 Codex
        </button>
      )}
      <span className={'catalog-mark' + (error ? ' fault' : enabled ? ' online' : '')} />
      <b>Codex</b>
      <span
        className="catalog-count"
        title={
          error || (at ? '上次检查 ' + new Date(at).toLocaleTimeString('zh-CN') : '正在读取目录')
        }
      >
        {error ||
          (!at
            ? busy
              ? '正在读取项目和会话…'
              : enabled
                ? '准备中'
                : '已暂停'
            : (recentOnly ? '本机会话' : projects + ' 个项目') + ' · ' + threads + ' 段会话')}
      </span>
      <button title="刷新 Codex 会话" disabled={locked || busy} onClick={() => void discover(true)}>
        <RefreshCw className={busy ? 'spin' : ''} size={13} />
      </button>
      <span className="catalog-fill" />
      {!!latest && !active && (
        <button onClick={locateNew} className="catalog-new">
          <LocateFixed size={14} />
          定位新会话
        </button>
      )}
      {!!hidden && (
        <button
          disabled={locked || busy}
          title="让已在本地删除的原会话和项目重新出现在画布上"
          onClick={recoverCatalog}
        >
          恢复隐藏项
        </button>
      )}
      <button
        title={
          enabled
            ? '每 15 秒检查新项目和对话。暂停后，已绑定会话仍会同步问答。'
            : '继续查找新项目和对话'
        }
        onClick={() => toggleDiscovery(!enabled)}
      >
        {enabled ? <Pause size={12} /> : <Play size={12} />}
        {enabled ? '暂停自动发现' : '继续自动发现'}
      </button>
    </section>
  )
}
export function DiscoveryMenuItem() {
  const enabled = catalog((s) => s.enabled)
  return (
    <button
      onClick={() => {
        view.setState({ menu: '' })
        toggleDiscovery(!enabled)
      }}
    >
      <RefreshCw />
      {enabled ? '暂停自动发现 Codex 会话' : '自动发现 Codex 项目和会话'}
    </button>
  )
}
