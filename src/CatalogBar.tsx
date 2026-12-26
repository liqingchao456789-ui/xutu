import { ArrowLeft, Pause, Play, RefreshCw, LocateFixed } from 'lucide-react'
import {
  catalog,
  discover,
  locateNew,
  recoverCatalog,
  toggleDiscovery,
  locateEntry,
  overlay,
} from './catalog'
import { findDesktopCard, returnThread } from './utils/codexNavigation'
import { useFlowStore } from './stores/flowStore'
import { nativeState } from './nativeThreads'
import { ContextControl } from './ContextControl'
import { codexContext } from './codexContext'
import { jumpToCodex } from './desktopJump'
import { codexView, isWindows } from './host'
import { useModel } from './model'
import { view } from './view'
import './catalog.css'

export function CatalogBar() {
  const {
    enabled,
    at,
    busy,
    error,
    projects,
    threads,
    hidden,
    recentOnly,
    latest,
    visit,
    entry,
    known,
  } = catalog()
  const locked = useModel((s) => !!s.busy)
  const active = view((s) => s.active)
  const selected = view((s) =>
    s.modal || s.choosing || s.multi.length ? '' : s.active || s.selected,
  )
  const chosen = useFlowStore((s) => s.nodes.find((n) => n.id === selected))
  const available = useFlowStore((s) => !!entry && !!findDesktopCard(s.nodes, entry))
  const verified = nativeState((s) => !!s.rows[selected]?.at)
  const destination = returnThread(chosen, known, verified)
  if (!codexView && !enabled && !at) return null
  return (
    <section className="catalog-bar" aria-label="Codex 会话目录">
      {overlay && (
        <button
          className="native-back"
          data-visit={visit}
          data-thread={destination}
          aria-label="返回 Codex"
          title={
            (destination
              ? '回到 Codex 的「' + chosen!.data.topic + '」'
              : '返回原来的 Codex 窗口') + (isWindows ? ' · Ctrl+W' : ' · ⌘W')
          }
          onClick={() => {
            const state = codexContext.getState()
            if (
              destination &&
              state.supported &&
              (state.checking || state.phase !== 'off') &&
              jumpToCodex(selected)
            )
              return
            overlay?.postMessage('close')
          }}
        >
          <ArrowLeft size={15} />
          返回 Codex
          {destination && <span>· {chosen!.data.topic}</span>}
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
      {overlay && <ContextControl />}
      {!!entry && available && !active && (
        <button className="locate-entry" onClick={locateEntry} title="定位切换前的 Codex 会话">
          <LocateFixed size={14} />
          当前会话
        </button>
      )}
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
        className="catalog-toggle"
        aria-label={enabled ? '暂停自动发现' : '继续自动发现'}
        title={
          enabled
            ? '每 15 秒检查新项目和对话。暂停后，已绑定会话仍会同步问答。'
            : '继续查找新项目和对话'
        }
        onClick={() => toggleDiscovery(!enabled)}
      >
        {enabled ? <Pause size={12} /> : <Play size={12} />}
        <span>{enabled ? '暂停自动发现' : '继续自动发现'}</span>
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
